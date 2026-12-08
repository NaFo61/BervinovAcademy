"""Удаление явных проверочных учеников. Настоящих людей не трогает."""

from django.db.models.deletion import ProtectedError

# Этих людей владелец просил оставить, даже если почта когда-нибудь
# совпадёт с проверочным шаблоном.
PROTECTED_EMAILS = frozenset(
    {
        "levaspal@yandex.ru",
        "arinabueva6@gmail.com",
    }
)
# Ровно эти почты посева. Другие адреса, в том числе student11, не входят.
SEED_STUDENT_EMAILS = frozenset(
    {
        "student1@academy.com",
        "student2@academy.com",
        "student3@academy.com",
        "student4@academy.com",
        "student5@academy.com",
        "student6@academy.com",
        "student7@academy.com",
        "student8@academy.com",
        "student9@academy.com",
        "student10@academy.com",
    }
)
# Эти четверо остаются, даже если почта вдруг совпадёт со списком выше.
# Кирилл Павлов (student9) и Вика Зайцева (student10) сюда не входят.
KEEP_REAL_NAMES = frozenset(
    {
        "лев макаров",
        "арина буева",
        "захар галас",
        "егор старцев",
    }
)
PROTECTED_NAMES = frozenset(
    {
        "лев макаров",
        "арина буева",
        "зоя зайцева",
        "кирилл павлов",
    }
)
CHECK_NAME_PHRASES = (
    "picture check",
    "photo check",
    "board check",
    "layer check",
)


def person_name(user) -> str:
    parts = (user.first_name or "", user.last_name or "")
    return " ".join(part.strip() for part in parts if part and part.strip())


def person_email(user) -> str:
    return (user.email or "").strip().casefold()


def is_check_name(name: str) -> bool:
    folded = " ".join(name.split()).casefold()
    if not folded:
        return False
    if folded.startswith("проверка"):
        return True
    return any(phrase in folded for phrase in CHECK_NAME_PHRASES)


def is_example_email(email: str) -> bool:
    return email.endswith("@example.com")


def is_protected_person(user) -> bool:
    if getattr(user, "role", None) != "student":
        return True
    if getattr(user, "is_staff", False) or getattr(
        user, "is_superuser", False
    ):
        return True
    email = person_email(user)
    if email in PROTECTED_EMAILS:
        return True
    name = " ".join(person_name(user).split()).casefold()
    return name in PROTECTED_NAMES


def is_obvious_check_student(user) -> bool:
    """Явный тестовый ученик: почта @example.com или проверочное имя без почты."""
    if is_protected_person(user):
        return False
    email = person_email(user)
    if is_example_email(email):
        return True
    return is_check_name(person_name(user)) and not email


def account_label(user) -> str:
    name = person_name(user) or "без имени"
    email = person_email(user) or "без почты"
    phone = (getattr(user, "phone", None) or "").strip() or "без телефона"
    return f"{name} <{email}> tel={phone}"


def delete_obvious_check_students() -> dict:
    """Удаляет явных проверочных учеников. Повторный запуск ничего не стирает."""
    from django.contrib.auth import get_user_model

    user_model = get_user_model()
    deleted = []
    blocked = []
    kept_no_contact = []
    student_ids = list(
        user_model.objects.filter(role="student").values_list("pk", flat=True)
    )
    for pk in student_ids:
        user = user_model.objects.filter(pk=pk).first()
        if user is None:
            continue
        if is_obvious_check_student(user):
            label = account_label(user)
            try:
                user.delete()
            except ProtectedError:
                blocked.append(label)
                print(f"[check-students] kept protected {label}")
                continue
            deleted.append(label)
            print(f"[check-students] deleted {label}")
            continue
        email = person_email(user)
        phone = (user.phone or "").strip()
        if not email and not phone:
            label = account_label(user)
            kept_no_contact.append(label)
            print(f"[check-students] kept no-contact {label}")
    return {
        "deleted": deleted,
        "blocked": blocked,
        "kept_no_contact": kept_no_contact,
    }


def folded_name(user) -> str:
    return " ".join(person_name(user).split()).casefold()


def is_seed_academy_student(user) -> bool:
    """Ученик посева: почта ровно student1…student10@academy.com."""
    if getattr(user, "role", None) != "student":
        return False
    if getattr(user, "is_staff", False) or getattr(
        user, "is_superuser", False
    ):
        return False
    email = person_email(user)
    if not email or email in PROTECTED_EMAILS:
        return False
    if folded_name(user) in KEEP_REAL_NAMES:
        return False
    return email in SEED_STUDENT_EMAILS


def delete_seed_academy_students() -> dict:
    """Удаляет учеников student1…10@academy.com. Повторный запуск пустой."""
    from django.contrib.auth import get_user_model
    from django.db.models import Q

    user_model = get_user_model()
    deleted = []
    blocked = []
    skipped = []
    emails = sorted(SEED_STUDENT_EMAILS)
    query = Q(email__iexact=emails[0])
    for email in emails[1:]:
        query |= Q(email__iexact=email)
    user_ids = list(
        user_model.objects.filter(query).values_list("pk", flat=True)
    )
    for pk in user_ids:
        user = user_model.objects.filter(pk=pk).first()
        if user is None:
            continue
        label = account_label(user)
        if not is_seed_academy_student(user):
            skipped.append(label)
            print(f"[seed-students] kept {label}")
            continue
        try:
            user.delete()
        except ProtectedError:
            blocked.append(label)
            print(f"[seed-students] kept protected {label}")
            continue
        deleted.append(label)
        print(f"[seed-students] deleted {label}")
    return {
        "deleted": deleted,
        "blocked": blocked,
        "skipped": skipped,
    }
