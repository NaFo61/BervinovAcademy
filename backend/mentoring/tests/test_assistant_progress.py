from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone
from exams.models import ExamAttempt, ExamAttemptStep
import pytest
from rest_framework.test import APIClient

from content.models import (
    CodingChallenge,
    Course,
    Exam,
    LessonTheory,
)
from content.models import TestCase as ChallengeTestCase
from education.models import Enrollment
from progress.models import (
    CodeSubmission,
    UserAnswerRadio,
    UserLessonTheoryRead,
)
from users.models import User

_URL = "/api/mentoring/assistant/chat/"


@pytest.fixture
def assistant_model(settings):
    settings.ASSISTANT_LLM_ENABLED = True
    settings.OPENAI_API_KEY = "local-test-key"
    with patch(
        "mentoring.assistant._call_openai_compatible",
        return_value={"mode": "llm", "reply": "Разберём", "model": "test"},
    ) as model:
        yield model


def _ask(user, **context):
    client = APIClient()
    client.force_authenticate(user=user)
    return client.post(
        _URL,
        {"message": "Что я уже сделал?", "context": context},
        format="json",
    )


def _coding_lesson(module):
    return CodingChallenge.objects.create(
        module=module, title="Проверка суммы", description="Текст задачи"
    )


@pytest.mark.django_db
def test_progress_is_scoped_to_authenticated_student(
    student_user,
    course,
    module,
    theory_lesson,
    assistant_model,
    django_assert_max_num_queries,
):
    another = User.objects.create_user(
        email="another-student@example.test", password="test-password"
    )
    for user in (student_user, another):
        Enrollment.objects.create(user=user, course=course)
        UserLessonTheoryRead.objects.create(user=user, lesson=theory_lesson)
    challenge = _coding_lesson(module)
    ChallengeTestCase.objects.create(
        challenge=challenge, input_data="public example", expected_output="2"
    )
    ChallengeTestCase.objects.create(
        challenge=challenge, input_data="hidden example", is_hidden=True
    )
    CodeSubmission.objects.create(
        user=student_user, challenge=challenge, code="older", status="pending"
    )
    CodeSubmission.objects.create(
        user=student_user,
        challenge=challenge,
        code="my source code",
        status="error",
        error_message="private grader detail",
    )
    CodeSubmission.objects.create(
        user=another,
        challenge=challenge,
        code="other student's code",
        status=CodeSubmission.STATUS_COMPLETED,
    )
    other_course = Course.objects.create(title="Другой курс")
    context = {
        "course_public_id": str(other_course.public_id),
        "lesson_public_id": str(challenge.public_id),
        "lesson_kind": "coding",
        "lesson_title": "Forged lesson title",
        "user_public_id": str(another.public_id),
        "progress": {"completed_steps": 99},
    }

    with django_assert_max_num_queries(20):
        first = _ask(student_user, **context)
    assert first.status_code == 200
    assert first["Cache-Control"] == "private, no-store"
    own = first.data["progress"]
    assert own["course_public_id"] == str(course.public_id)
    assert (own["completed_steps"], own["total_steps"]) == (1, 2)
    assert own["last_attempt"] == {"status": "error"}
    assert own["next_lesson"] == {
        "kind": "coding",
        "public_id": str(challenge.public_id),
        "title": challenge.title,
        "module_public_id": str(module.public_id),
        "exam_public_id": None,
    }
    prompt = assistant_model.call_args.kwargs["system"]
    assert "Пройдено шагов в курсе: 1 из 2." in prompt
    assert "проверка кода не пройдена" in prompt
    assert "public example" in prompt
    for private_value in (
        "hidden example",
        "private grader detail",
        "my source code",
        "other student's code",
        "Forged lesson title",
        "Другой курс",
        another.email,
        str(another.public_id),
        str(student_user.public_id),
        str(challenge.public_id),
    ):
        assert private_value not in prompt

    second = _ask(another, **context)
    assert second.status_code == 200
    theirs = second.data["progress"]
    assert (theirs["completed_steps"], theirs["total_steps"]) == (2, 2)
    assert theirs["next_lesson"] is None
    assert theirs["last_attempt"] == {"status": "completed"}


@pytest.mark.django_db
def test_inaccessible_course_and_lesson_are_omitted(
    student_user, course, module, theory_lesson, assistant_model
):
    theory_lesson.assistant_prompt = "private lesson instructions"
    theory_lesson.save(update_fields=["assistant_prompt"])
    course.assistant_prompt = "private course instructions"
    course.save(update_fields=["assistant_prompt"])

    for context in (
        {"course_public_id": str(course.public_id)},
        {
            "lesson_public_id": str(theory_lesson.public_id),
            "lesson_kind": "theory",
        },
        {"lesson_public_id": ["invalid"], "lesson_kind": {"invalid": 1}},
    ):
        response = _ask(student_user, **context)
        assert response.status_code == 200
        assert "progress" not in response.data
        prompt = assistant_model.call_args.kwargs["system"]
        assert theory_lesson.content not in prompt
        assert "private lesson instructions" not in prompt
        assert "private course instructions" not in prompt
    assert not Enrollment.objects.filter(user=student_user).exists()

    Enrollment.objects.create(user=student_user, course=course)
    module.is_active = False
    module.save(update_fields=["is_active"])
    response = _ask(
        student_user,
        lesson_kind="theory",
        lesson_public_id=str(theory_lesson.public_id),
        course_public_id=str(course.public_id),
    )
    assert response.status_code == 200
    assert "progress" not in response.data
    assert (
        theory_lesson.content not in assistant_model.call_args.kwargs["system"]
    )


@pytest.mark.django_db
def test_fresh_progress_is_available_when_the_model_fails(
    student_user, course, theory_lesson, assistant_model
):
    Enrollment.objects.create(user=student_user, course=course)
    assistant_model.side_effect = TimeoutError

    context = {"course_public_id": str(course.public_id)}
    response = _ask(student_user, **context)
    assert response.status_code == 200
    assert response.data["mode"] == "mock_fallback"
    progress = response.data["progress"]
    assert progress["completed_steps"] == 0
    assert progress["total_steps"] == 1
    assert progress["last_attempt"] is None
    assert progress["next_lesson"]["public_id"] == str(theory_lesson.public_id)

    UserLessonTheoryRead.objects.create(
        user=student_user, lesson=theory_lesson
    )
    progress = _ask(student_user, **context).data["progress"]
    assert progress["completed_steps"] == 1
    assert progress["next_lesson"] is None


@pytest.mark.django_db
def test_latest_quiz_answer_is_separate_from_course_completion(
    student_user, course, radio_question, radio_answers, assistant_model
):
    Enrollment.objects.create(user=student_user, course=course)
    context = {
        "lesson_kind": "radio",
        "lesson_public_id": str(radio_question.public_id),
    }
    first = _ask(student_user, **context)
    assert first.data["progress"]["last_attempt"] is None
    for answer in (radio_answers[1], radio_answers[0]):
        UserAnswerRadio.objects.create(
            user=student_user, question=radio_question, selected_answer=answer
        )

    progress = _ask(student_user, **context).data["progress"]
    assert (progress["completed_steps"], progress["total_steps"]) == (1, 1)
    assert progress["last_attempt"] == {"status": "incorrect"}


@pytest.mark.django_db
def test_next_lesson_respects_course_order_and_exam_access(
    student_user, course, theory_lesson, assistant_model
):
    Enrollment.objects.create(user=student_user, course=course)
    exam = Exam.objects.create(
        course=course,
        title="Контрольная",
        order_index=1,
        mentor_unlock_required=True,
    )
    step = LessonTheory.objects.create(
        exam=exam, title="Шаг контрольной", content="Материал контрольной"
    )
    context = {"course_public_id": str(course.public_id)}
    result = _ask(student_user, **context).data["progress"]
    assert result["total_steps"] == 2
    assert result["next_lesson"]["public_id"] == str(theory_lesson.public_id)
    response = _ask(
        student_user,
        lesson_kind="theory",
        lesson_public_id=str(step.public_id),
    )
    assert "progress" not in response.data
    assert step.content not in assistant_model.call_args.kwargs["system"]

    UserLessonTheoryRead.objects.create(
        user=student_user, lesson=theory_lesson
    )
    assert (
        _ask(student_user, **context).data["progress"]["next_lesson"] is None
    )
    attempt = ExamAttempt.objects.create(
        user=student_user,
        exam=exam,
        expires_at=timezone.now() + timedelta(hours=1),
    )
    next_lesson = _ask(student_user, **context).data["progress"]["next_lesson"]
    assert next_lesson["exam_public_id"] == str(exam.public_id)
    assert next_lesson["public_id"] == str(step.public_id)
    response = _ask(
        student_user,
        lesson_kind="theory",
        lesson_public_id=str(step.public_id),
    )
    assert response.data["progress"]["course_public_id"] == str(
        course.public_id
    )
    assert step.content in assistant_model.call_args.kwargs["system"]
    ExamAttemptStep.objects.create(
        attempt=attempt,
        step_kind="theory",
        content_public_id=step.public_id,
        is_correct=True,
    )
    assert (
        _ask(student_user, **context).data["progress"]["next_lesson"] is None
    )


def test_progress_requires_authentication():
    response = APIClient().post(
        _URL, {"message": "Что дальше?"}, format="json"
    )
    assert response.status_code == 401
