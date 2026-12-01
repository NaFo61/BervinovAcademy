from datetime import datetime, timedelta

from django.contrib.auth import get_user_model
from django.test import Client, RequestFactory
from django.utils import timezone
import pytest
from school_platform.admin.workspace import build_workspace

User = get_user_model()


def _at(year, month, day, hour=12):
    return timezone.make_aware(
        datetime(year, month, day, hour, 0),
        timezone.get_current_timezone(),
    )


def _user(email, role="student", first="Алина", last="Фролова"):
    return User.objects.create_user(
        email=email,
        password="password",
        role=role,
        first_name=first,
        last_name=last,
    )


@pytest.mark.django_db
def test_studied_counts_people_in_the_month_only():
    from content.models import Course, LessonTheory, Module
    from progress.models import UserLessonTheoryRead

    student = _user("alina@academy.test")
    other = _user("egor@academy.test", first="Егор", last="Савельев")
    course = Course.objects.create(
        title="ЕГЭ-информатика",
        slug="ege-info",
        description="Курс",
        is_active=True,
    )
    module = Module.objects.create(
        course=course, title="Графы", order_index=1, is_active=True
    )
    lesson = LessonTheory.objects.create(
        module=module,
        course=course,
        title="Матрица смежности",
        content="Текст",
        order_index=1,
        is_active=True,
    )
    UserLessonTheoryRead.objects.create(
        user=student, lesson=lesson, read_at=_at(2026, 11, 12)
    )
    UserLessonTheoryRead.objects.create(
        user=other, lesson=lesson, read_at=_at(2026, 10, 3)
    )
    User.objects.filter(pk=student.pk).update(date_joined=_at(2026, 11, 2))

    request = RequestFactory().get("/admin/", {"period": "2026-11"})
    data = build_workspace(request)

    assert data["studied"] == 1
    assert data["studied_prev"] == 1
    assert data["new_students"] == 1
    assert data["courses"][0]["title"] == "ЕГЭ-информатика"
    assert data["chart"]["show"] is True
    assert data["delta"]["text"] == "как в октябре"


@pytest.mark.django_db
def test_finance_uses_ledger_and_does_not_invent_a_share():
    from tutoring.models import (
        LedgerEntry,
        PaymentClaim,
        TutoringLesson,
    )

    mentor = _user(
        "miron@academy.test",
        role="mentor",
        first="Мирон",
        last="Бервинов",
    )
    student = _user("polina@academy.test", first="Полина", last="Ершова")
    when = _at(2026, 11, 10)
    payment = LedgerEntry.objects.create(
        student=student,
        mentor=mentor,
        kind=LedgerEntry.Kind.PAYMENT,
        amount_kop=250_000,
    )
    charge = LedgerEntry.objects.create(
        student=student,
        mentor=mentor,
        kind=LedgerEntry.Kind.CHARGE,
        amount_kop=-100_000,
    )
    LedgerEntry.objects.filter(pk__in=[payment.pk, charge.pk]).update(
        created_at=when
    )
    TutoringLesson.objects.create(
        student=student,
        mentor=mentor,
        starts_at=when,
        ends_at=when + timedelta(hours=1),
        duration_minutes=60,
        price_kop=100_000,
        status=TutoringLesson.Status.DONE,
    )
    claim = PaymentClaim.objects.create(
        student=student,
        mentor=mentor,
        amount_kop=50_000,
        status=PaymentClaim.Status.PENDING,
    )
    PaymentClaim.objects.filter(pk=claim.pk).update(created_at=when)

    request = RequestFactory().get(
        "/admin/", {"view": "finance", "period": "2026-11"}
    )
    data = build_workspace(request)
    money = data["finance"]

    assert money["received_label"] == "2 500 ₽"
    assert money["charged_label"] == "1 000 ₽"
    assert money["has_plan"] is True
    assert money["planned_label"] == "1 000 ₽"
    assert money["mentor_name"].startswith("Мирон")
    assert money["chart"]["show"] is True
    assert any(row["status_label"] == "Ждёт" for row in money["actions"])


@pytest.mark.django_db
def test_legacy_month_links_open_the_academy_admin(settings):
    settings.ICE_DATABASE_URL = ""
    admin = User.objects.create_superuser(
        email="admin@academy.test",
        phone="+70000000999",
        password="password",
        first_name="Админ",
        last_name="Школы",
    )
    client = Client()
    client.force_login(admin)
    page = client.get("/admin/?period=2020-01")
    body = page.content.decode()
    assert page.status_code == 200
    assert "Учились за период" in body
    assert "За этот период данных пока нет." in body
    assert page.context["period"].month == "2020-01"

    finance = client.get("/admin/?view=finance&period=2020-01", follow=True)
    text = finance.content.decode()
    assert finance.status_code == 200
    assert "Получено" in text
    assert "Касса Academy" in text
    assert "За этот период данных пока нет." in text
    assert "2020" in finance.context["finance_period"]["label"]
