"""Агрегация статистики для панели ментора."""

from __future__ import annotations

from datetime import timedelta

from django.utils import timezone

from content.models import Course
from education.models import Enrollment
from progress.models import (
    CodeSubmission,
    UserAnswerCheckBox,
    UserAnswerRadio,
)
from progress.stats import get_course_progress_detail


def normalize_window_days(raw, default: int = 7) -> int:
    try:
        days = int(raw)
    except (TypeError, ValueError):
        return default
    if days in (7, 30):
        return days
    return default


def build_new_students(user, *, days: int = 7) -> dict:
    """Новые записи на курсы ментора (админ — все курсы)."""
    days = normalize_window_days(days)
    since = timezone.now() - timedelta(days=days)
    qs = (
        Enrollment.objects.filter(started_at__gte=since)
        .select_related("user", "course")
        .order_by("-started_at")
    )
    if user is not None and getattr(user, "role", None) == "mentor":
        qs = qs.filter(course__mentor=user)

    results = []
    for enrollment in qs[:50]:
        person = enrollment.user
        course = enrollment.course
        results.append(
            {
                "user_public_id": str(person.public_id),
                "first_name": person.first_name,
                "last_name": person.last_name,
                "course_public_id": str(course.public_id),
                "course_title": course.title,
                "started_at": enrollment.started_at.isoformat(),
            }
        )
    return {
        "days": days,
        "count": qs.count(),
        "results": results,
    }


def build_courses_overview(user=None) -> list[dict]:
    qs = Course.objects.filter(is_active=True).order_by("title")
    if user is not None and getattr(user, "role", None) == "mentor":
        qs = qs.filter(mentor=user)

    results = []
    for course in qs:
        enrollments = Enrollment.objects.filter(course=course)
        percents = []
        for enrollment in enrollments.select_related("user"):
            detail = get_course_progress_detail(enrollment.user, course)
            percents.append(detail["percent"])

        results.append(
            {
                "course_public_id": str(course.public_id),
                "course_title": course.title,
                "course_slug": course.slug,
                "students_count": enrollments.count(),
                "active_count": enrollments.filter(
                    status=Enrollment.Status.ACTIVE
                ).count(),
                "completed_count": enrollments.filter(
                    status=Enrollment.Status.COMPLETED
                ).count(),
                "avg_percent": (
                    round(sum(percents) / len(percents)) if percents else 0
                ),
            }
        )
    return results


def build_registered_people(actor) -> dict:
    """Все, кто зарегистрировался. Видно, кто уже на курсе."""
    from users.models import User

    people_qs = (
        User.objects.filter(is_active=True, role="student")
        .select_related(
            "student_profile",
            "student_profile__assigned_mentor",
        )
        .order_by("-date_joined", "email")
    )
    total = people_qs.count()
    people = list(people_qs[:200])
    enrollments = (
        Enrollment.objects.filter(user_id__in=[person.pk for person in people])
        .select_related("course")
        .order_by("course__title")
    )
    by_user: dict[int, list] = {}
    for enrollment in enrollments:
        by_user.setdefault(enrollment.user_id, []).append(enrollment)

    is_admin = getattr(actor, "role", None) == "admin"
    pro_until = _pro_until_by_user([person.pk for person in people])
    results = []
    for person in people:
        rows = by_user.get(person.pk, [])
        courses = []
        mine = False
        for enrollment in rows:
            course = enrollment.course
            courses.append(
                {
                    "course_public_id": str(course.public_id),
                    "course_title": course.title,
                }
            )
            if is_admin or course.mentor_id == getattr(actor, "pk", None):
                mine = True
        profile = getattr(person, "student_profile", None)
        assigned = None
        if profile is not None and profile.assigned_mentor_id:
            mentor = profile.assigned_mentor
            assigned = {
                "public_id": str(mentor.public_id),
                "first_name": mentor.first_name,
                "last_name": mentor.last_name,
                "role": mentor.role,
            }
        results.append(
            {
                "user_public_id": str(person.public_id),
                "first_name": person.first_name,
                "last_name": person.last_name,
                "email": person.email,
                "phone": person.phone,
                "joined_at": person.date_joined.isoformat(),
                "on_course": bool(rows),
                "is_my_student": mine,
                "courses": courses,
                "assigned_mentor": assigned,
                "is_assigned_to_me": bool(
                    profile is not None
                    and profile.assigned_mentor_id
                    == getattr(actor, "pk", None)
                ),
                "is_pro": person.pk in pro_until,
                "pro_ends_at": (
                    pro_until[person.pk].isoformat()
                    if person.pk in pro_until
                    else None
                ),
            }
        )
    return {"count": total, "results": results}


class PersonDeleteError(Exception):
    """Удаление человека отклонено. status — код ответа API."""

    def __init__(self, message: str, status: int):
        super().__init__(message)
        self.status = status


def delete_registered_person(*, actor, user_public_id):
    """Удалить человека с сайта. Каскад как у Django User.delete()."""
    from django.db.models.deletion import ProtectedError

    from users.models import User

    try:
        person = User.objects.get(public_id=user_public_id)
    except User.DoesNotExist as exc:
        raise PersonDeleteError("Пользователь не найден.", 404) from exc

    if actor.pk == person.pk:
        raise PersonDeleteError("Нельзя удалить свой аккаунт.", 403)

    actor_role = getattr(actor, "role", None)
    person_role = getattr(person, "role", None)
    is_admin_person = (
        person_role == "admin"
        or getattr(person, "is_superuser", False)
        or getattr(person, "is_staff", False)
    )
    if is_admin_person and actor_role != "admin":
        raise PersonDeleteError(
            "Администратора может удалить только администратор.",
            403,
        )
    if person_role == "mentor" and actor_role != "admin":
        raise PersonDeleteError(
            "Ментора может удалить только администратор.",
            403,
        )

    label = {
        "user_public_id": str(person.public_id),
        "first_name": person.first_name,
        "last_name": person.last_name,
    }
    try:
        person.delete()
    except ProtectedError as exc:
        raise PersonDeleteError(
            "Этого человека нельзя удалить: есть связанные данные.",
            409,
        ) from exc
    return label


def _pro_until_by_user(user_ids: list[int]) -> dict:
    """Активный Про: user_id → дата окончания."""
    from subscriptions.models import Entitlement
    from subscriptions.services import PLAN_CODE_PRO

    if not user_ids:
        return {}
    now = timezone.now()
    rows = (
        Entitlement.objects.filter(
            user_id__in=user_ids,
            revoked_at__isnull=True,
            starts_at__lte=now,
            ends_at__gt=now,
            plan__code=PLAN_CODE_PRO,
            plan__is_active=True,
        )
        .order_by("user_id", "-ends_at")
        .values_list("user_id", "ends_at")
    )
    found: dict[int, object] = {}
    for user_id, ends_at in rows:
        found.setdefault(user_id, ends_at)
    return found


def build_course_students(course: Course) -> list[dict]:
    from mentoring.assignment import mentor_brief, resolve_student_mentor
    from users.models import Student

    rows = []
    enrollments = (
        Enrollment.objects.filter(course=course)
        .select_related(
            "user",
            "user__student_profile",
            "user__student_profile__assigned_mentor",
        )
        .order_by("-last_activity_at")
    )
    for enrollment in enrollments:
        user = enrollment.user
        detail = get_course_progress_detail(user, course)
        assigned = None
        profile = getattr(user, "student_profile", None)
        if isinstance(profile, Student) and profile.assigned_mentor_id:
            assigned = mentor_brief(profile.assigned_mentor)
        resolved, source = resolve_student_mentor(user)
        rows.append(
            {
                "user_public_id": str(user.public_id),
                "first_name": user.first_name,
                "last_name": user.last_name,
                "email": user.email,
                "phone": user.phone,
                "enrollment_status": enrollment.status,
                "percent": detail["percent"],
                "completed_steps": detail["completed_steps"],
                "total_steps": detail["total_steps"],
                "started_at": enrollment.started_at.isoformat(),
                "last_activity_at": enrollment.last_activity_at.isoformat(),
                "assigned_mentor": assigned,
                "resolved_mentor": mentor_brief(resolved),
                "mentor_source": source,
            }
        )
    return rows


def _student_brief(user) -> dict:
    return {
        "public_id": str(user.public_id),
        "first_name": user.first_name,
        "last_name": user.last_name,
        "email": user.email,
        "phone": user.phone,
    }


def build_code_submissions_payload(
    *,
    course_public_id: str | None = None,
    user_public_id: str | None = None,
    challenge_public_id: str | None = None,
    limit: int = 100,
) -> list[dict]:
    qs = CodeSubmission.objects.select_related(
        "user",
        "challenge",
        "challenge__module",
        "challenge__module__course",
    ).order_by("-submitted_at")

    if course_public_id:
        qs = qs.filter(challenge__module__course__public_id=course_public_id)
    if user_public_id:
        qs = qs.filter(user__public_id=user_public_id)
    if challenge_public_id:
        qs = qs.filter(challenge__public_id=challenge_public_id)

    rows = []
    for sub in qs[:limit]:
        course = (
            sub.challenge.module.course if sub.challenge.module_id else None
        )
        module = sub.challenge.module if sub.challenge.module_id else None
        rows.append(
            {
                "public_id": str(sub.public_id),
                "student": _student_brief(sub.user),
                "course_public_id": str(course.public_id) if course else None,
                "course_title": course.title if course else None,
                "module_public_id": str(module.public_id) if module else None,
                "challenge_public_id": str(sub.challenge.public_id),
                "challenge_title": sub.challenge.title,
                "code": sub.code,
                "status": sub.status,
                "tests_passed": sub.tests_passed,
                "total_tests": sub.total_tests,
                "test_results": sub.test_results or {},
                "error_message": sub.error_message,
                "submitted_at": sub.submitted_at.isoformat(),
                "completed_at": (
                    sub.completed_at.isoformat() if sub.completed_at else None
                ),
            }
        )
    return rows


def build_quiz_answers_payload(
    *,
    course_public_id: str | None = None,
    user_public_id: str | None = None,
    limit: int = 100,
) -> list[dict]:
    radio_qs = UserAnswerRadio.objects.select_related(
        "user",
        "question",
        "question__module",
        "question__module__course",
        "selected_answer",
    ).order_by("-created_at")
    checkbox_qs = (
        UserAnswerCheckBox.objects.select_related(
            "user",
            "question",
            "question__module",
            "question__module__course",
        )
        .prefetch_related("selected_answers")
        .order_by("-created_at")
    )

    if course_public_id:
        radio_qs = radio_qs.filter(
            question__module__course__public_id=course_public_id
        )
        checkbox_qs = checkbox_qs.filter(
            question__module__course__public_id=course_public_id
        )
    if user_public_id:
        radio_qs = radio_qs.filter(user__public_id=user_public_id)
        checkbox_qs = checkbox_qs.filter(user__public_id=user_public_id)

    rows = []
    for ans in radio_qs[:limit]:
        course = ans.question.module.course
        module = ans.question.module
        rows.append(
            {
                "kind": "radio",
                "public_id": str(ans.public_id),
                "student": _student_brief(ans.user),
                "course_public_id": str(course.public_id),
                "course_title": course.title,
                "module_public_id": str(module.public_id),
                "question_public_id": str(ans.question.public_id),
                "question_title": ans.question.title,
                "selected_answer": ans.selected_answer.text,
                "is_correct": ans.is_correct,
                "points_earned": ans.points_earned,
                "created_at": ans.created_at.isoformat(),
            }
        )
    for ans in checkbox_qs[:limit]:
        course = ans.question.module.course
        module = ans.question.module
        selected = list(ans.selected_answers.values_list("text", flat=True))
        rows.append(
            {
                "kind": "checkbox",
                "public_id": str(ans.public_id),
                "student": _student_brief(ans.user),
                "course_public_id": str(course.public_id),
                "course_title": course.title,
                "module_public_id": str(module.public_id),
                "question_public_id": str(ans.question.public_id),
                "question_title": ans.question.title,
                "selected_answers": selected,
                "is_correct": ans.is_correct,
                "points_earned": ans.points_earned,
                "created_at": ans.created_at.isoformat(),
            }
        )

    rows.sort(key=lambda r: r["created_at"], reverse=True)
    return rows[:limit]


def build_challenge_detail_for_mentor(challenge) -> dict:
    course = challenge.course
    module = challenge.module
    test_cases = challenge.test_cases.order_by("order_index")
    return {
        "public_id": str(challenge.public_id),
        "title": challenge.title,
        "description": challenge.description,
        "instructions": challenge.instructions,
        "course_public_id": str(course.public_id) if course else None,
        "course_title": course.title if course else None,
        "module_public_id": str(module.public_id) if module else None,
        "module_title": module.title if module else None,
        "difficulty": challenge.difficulty,
        "points": challenge.points,
        "test_cases": [
            {
                "public_id": str(tc.public_id),
                "order_index": tc.order_index,
                "input_data": tc.input_data,
                "expected_output": tc.expected_output,
                "is_hidden": tc.is_hidden,
            }
            for tc in test_cases
        ],
    }
