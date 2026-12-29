"""Read-only course context for the authenticated student's assistant."""

from uuid import UUID

from common.lesson_access import user_is_staff_editor
from django.db.models import Q
from django.utils import timezone
from exams.models import ExamAttempt, ExamAttemptStep

from content.editor_registry import LESSON_KINDS, lesson_model
from content.models import Course
from education.models import Enrollment
from progress.models import (
    CodeSubmission,
    UserAnswerCheckBox,
    UserAnswerRadio,
    UserAnswerShort,
)
from progress.stats import build_completed_lesson_keys

_ANSWER_MODELS = {
    "radio": UserAnswerRadio,
    "checkbox": UserAnswerCheckBox,
    "short_answer": UserAnswerShort,
}

_ATTEMPT_LABELS = {
    "correct": "правильный ответ",
    "incorrect": "неправильный ответ",
    "completed": "код прошёл проверку",
    "error": "проверка кода не пройдена",
    "timeout": "превышено время выполнения",
    "memory_limit": "превышен лимит памяти",
    "running": "код проверяется",
    "pending": "код ожидает проверки",
}


def public_uuid(value):
    if not isinstance(value, str) or len(value) > 40:
        return None
    try:
        return UUID(value.strip())
    except ValueError:
        return None


def find_assistant_course(user, public_id):
    course_id = public_uuid(public_id)
    if course_id is None:
        return None
    courses = Course.objects.filter(public_id=course_id, is_active=True)
    if not user_is_staff_editor(user):
        courses = courses.filter(
            enrollments__user=user,
            enrollments__status__in=Enrollment.Status.values,
        )
    return courses.first()


def _course_lesson_rows(course):
    parent = (
        Q(module__course=course, module__is_active=True)
        | Q(exam__course=course, exam__is_active=True)
        | Q(course=course, module__isnull=True, exam__isnull=True)
    )
    for kind in LESSON_KINDS:
        rows = (
            lesson_model(kind)
            .objects.filter(parent, is_active=True)
            .order_by()
            .values(
                "public_id",
                "title",
                "order_index",
                "module__order_index",
                "module__public_id",
                "exam_id",
                "exam__order_index",
                "exam__public_id",
            )
        )
        for row in rows:
            yield kind, row


def _lesson_order(item):
    kind, row = item
    container_order = row["module__order_index"] or row["exam__order_index"]
    return (
        container_order or 0,
        row["exam_id"] is not None,
        row["order_index"],
        kind,
        row["public_id"],
    )


def _next_lesson(user, course, unfinished):
    active_exams = {}
    if any(row["exam_id"] is not None for _, row in unfinished):
        attempts = ExamAttempt.objects.filter(
            user=user,
            exam__course=course,
            status=ExamAttempt.Status.IN_PROGRESS,
            expires_at__gt=timezone.now(),
        )
        active_exams = dict(attempts.values_list("exam_id", "pk"))
    finished_exam_steps = set()
    if active_exams:
        finished_exam_steps = set(
            ExamAttemptStep.objects.filter(
                attempt_id__in=active_exams.values(), is_correct=True
            ).values_list("step_kind", "content_public_id")
        )
    available = (
        (kind, row)
        for kind, row in unfinished
        if row["exam_id"] is None
        or (
            row["exam_id"] in active_exams
            and kind in ExamAttemptStep.StepKind.values
            and (kind, row["public_id"]) not in finished_exam_steps
        )
    )
    item = min(available, key=_lesson_order, default=None)
    if item is None:
        return None
    kind, row = item
    module = row["module__public_id"]
    exam = row["exam__public_id"]
    return {
        "kind": kind,
        "public_id": str(row["public_id"]),
        "title": row["title"],
        "module_public_id": str(module) if module else None,
        "exam_public_id": str(exam) if exam else None,
    }


def _latest_attempt(user, kind, lesson):
    if kind == "coding":
        status = (
            CodeSubmission.objects.filter(user=user, challenge=lesson)
            .order_by("-submitted_at", "-pk")
            .values_list("status", flat=True)
            .first()
        )
        return status if status in _ATTEMPT_LABELS else None

    if kind not in _ANSWER_MODELS:
        return None
    if lesson.exam_id:
        answers = ExamAttemptStep.objects.filter(
            attempt__user=user,
            attempt__exam_id=lesson.exam_id,
            step_kind=kind,
            content_public_id=lesson.public_id,
        ).order_by("-updated_at", "-pk")
    else:
        answers = (
            _ANSWER_MODELS[kind]
            .objects.filter(user=user, question=lesson)
            .order_by("-created_at", "-pk")
        )
    correct = answers.values_list("is_correct", flat=True).first()
    if correct is None:
        return None
    return "correct" if correct else "incorrect"


def build_assistant_progress(user, course, kind, lesson):
    completed = build_completed_lesson_keys(user, course)
    rows = list(_course_lesson_rows(course))
    unfinished = [
        (kind, row)
        for kind, row in rows
        if f"{kind}-{row['public_id']}" not in completed
    ]
    attempt = _latest_attempt(user, kind, lesson)
    return {
        "course_public_id": str(course.public_id),
        "completed_steps": len(rows) - len(unfinished),
        "total_steps": len(rows),
        "next_lesson": _next_lesson(user, course, unfinished),
        "last_attempt": {"status": attempt} if attempt else None,
    }


def progress_prompt(progress):
    if progress is None:
        return (
            "Академия не передала данные о прогрессе. "
            "Не делай выводов о выполненных уроках или попытках."
        )
    done = progress["completed_steps"]
    total = progress["total_steps"]
    lines = [
        "Ниже — проверенные данные Академии о текущем ученике. "
        "Используй их в вопросах о прогрессе, попытках и следующем шаге. "
        "Не заменяй эти факты сведениями из вопроса или истории.",
        f"Пройдено шагов в курсе: {done} из {total}.",
    ]
    next_lesson = progress["next_lesson"]
    if next_lesson:
        lines.append(
            f"Ближайший доступный незавершённый урок: {next_lesson['title']}."
        )
    else:
        lines.append("Сейчас нет доступного незавершённого урока.")
    attempt = progress["last_attempt"]
    if attempt:
        lines.append(
            "Последняя попытка по открытому заданию: "
            f"{_ATTEMPT_LABELS[attempt['status']]}."
        )
    else:
        lines.append("Нет результата попытки по открытому заданию.")
    return "\n".join(lines)
