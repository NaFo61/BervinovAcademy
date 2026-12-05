"""Назначение ментора студенту и разрешение «своего» ментора."""

from __future__ import annotations

from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework.exceptions import PermissionDenied, ValidationError

from users.models import Student

User = get_user_model()


def mentor_brief(user) -> dict | None:
    if user is None:
        return None
    avatar_url = None
    try:
        if user.avatar:
            avatar_url = user.avatar.url
    except (ValueError, AttributeError):
        avatar_url = None
    return {
        "public_id": str(user.public_id),
        "first_name": user.first_name,
        "last_name": user.last_name,
        "email": user.email,
        "phone": user.phone,
        "avatar": avatar_url,
        "role": user.role,
    }


def ensure_student_profile(user) -> Student:
    if getattr(user, "role", None) != "student":
        raise ValidationError(
            {"detail": "Назначать ментора можно только студенту."}
        )
    profile, _ = Student.objects.get_or_create(user=user)
    return profile


def resolve_student_mentor(student) -> tuple[User | None, str]:
    """Личный ментор только если его явно взяли. Иначе ученик без ментора."""
    if getattr(student, "role", None) != "student":
        return None, "none"

    profile = getattr(student, "student_profile", None)
    if profile is None:
        try:
            profile = Student.objects.select_related("assigned_mentor").get(
                user=student
            )
        except Student.DoesNotExist:
            profile = None

    if profile and profile.assigned_mentor_id:
        mentor = profile.assigned_mentor
        if mentor and mentor.is_active and mentor.role in ("mentor", "admin"):
            return mentor, "assigned"

    return None, "none"


def list_assignable_mentors():
    return User.objects.filter(
        role__in=("mentor", "admin"), is_active=True
    ).order_by("role", "first_name", "last_name", "email")


@transaction.atomic
def assign_mentor_to_student(*, student, mentor, actor) -> Student:
    if getattr(actor, "role", None) not in ("mentor", "admin"):
        raise PermissionDenied("Назначать ментора могут ментор или админ.")
    if getattr(student, "role", None) != "student":
        raise ValidationError({"detail": "Пользователь не студент."})

    if mentor is None:
        if getattr(actor, "role", None) != "admin":
            raise ValidationError(
                {"mentor_public_id": "Можно взять ученика только к себе."}
            )
    elif mentor.role not in ("mentor", "admin") or not mentor.is_active:
        raise ValidationError(
            {"mentor_public_id": "Нужен активный ментор или админ."}
        )
    elif actor.role != "admin" and mentor.pk != actor.pk:
        raise ValidationError(
            {"mentor_public_id": "Можно взять ученика только к себе."}
        )

    profile = ensure_student_profile(student)
    profile.assigned_mentor = mentor
    profile.save(update_fields=["assigned_mentor"])
    return profile
