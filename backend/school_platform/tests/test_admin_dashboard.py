from contextlib import contextmanager
from datetime import datetime, timedelta
from datetime import timezone as utc
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.db import connection
from django.urls import reverse
from django.utils import timezone
from exams.models import ExamAttempt
from psycopg2.extras import RealDictCursor
import pytest

from communication.models import Conference, ConferenceLessonSummary
from content.models import Exam
from education.models import Enrollment
from progress.models import UserLessonTheoryRead
from subscriptions.models import Entitlement, Plan
from tutoring.ice.stats import ice_period_stats
from tutoring.models import LedgerEntry, PaymentClaim, TutoringIceLink
from tutoring.services import TutoringError

User = get_user_model()
pytestmark = pytest.mark.django_db


@pytest.fixture
def owner(client):
    user = User.objects.create_superuser(
        email="owner@academy.test", phone="+79001112000", password="test"
    )
    client.force_login(user)
    return user


def _student(name):
    return User.objects.create_user(email=f"{name}@academy.test")


def test_analytics_and_quick_grant(client, owner, course, theory_lesson):
    learner = _student("analytics")
    Enrollment.objects.create(user=learner, course=course)
    UserLessonTheoryRead.objects.create(user=learner, lesson=theory_lesson)
    report = client.get(reverse("academy_admin_analytics"), {"days": 7})
    assert report.status_code == 200
    assert report.context["activation_percent"] == 100
    assert sum(report.context["chart"]["series"][0]["values"]) == 1
    for card in report.context["cards"]:
        assert client.get(card["url"]).status_code == 200

    url = reverse("academy_admin_pro_grant")
    assert client.get(url).status_code == 200
    search = client.get(
        reverse("admin:autocomplete"),
        {
            "app_label": "subscriptions",
            "model_name": "entitlement",
            "field_name": "user",
            "term": "analytics@academy.test",
        },
    )
    assert search.json()["results"][0]["id"] == str(learner.pk)
    form = {"recipient": learner.pk, "duration": "7", "note": "Test"}
    assert client.post(url, form).status_code == 302
    first = Entitlement.objects.get(user=learner)
    assert client.post(url, form).status_code == 302
    recent = Entitlement.objects.filter(user=learner).latest("ends_at")
    assert recent.ends_at == first.ends_at + timedelta(days=7)
    assert recent.granted_by == owner


def test_native_admin_uses_academy_layout_and_creates_user(client, owner):
    add_url = reverse("admin:users_user_add")
    response = client.get(add_url)
    assert response.status_code == 200
    assert b"ba-shell" in response.content
    assert b'name="password2"' in response.content
    result = client.post(
        add_url,
        {
            "email": "new-learner@academy.test",
            "first_name": "Test",
            "last_name": "Learner",
            "role": "student",
            "password1": "TestAdminCreate_42",
            "password2": "TestAdminCreate_42",
            "_save": "1",
        },
    )
    assert result.status_code == 302
    learner = User.objects.get(email="new-learner@academy.test")
    assert learner.check_password("TestAdminCreate_42")
    change = client.get(reverse("admin:users_user_change", args=[learner.pk]))
    assert change.status_code == 200
    assert b"ba-shell" in change.content
    password = client.get(
        reverse("admin:user_change_password", args=[learner.pk])
    )
    assert password.status_code == 200
    assert b"ba-password-form" in password.content


def test_anonymous_login_uses_academy_layout(client):
    response = client.get(reverse("admin:login"))
    assert response.status_code == 200
    assert b"ba-standalone" in response.content
    assert b'name="csrfmiddlewaretoken"' in response.content


def test_overview_period_counts_distinct_students_and_links(
    client, owner, course, theory_lesson
):
    now = timezone.now()
    learner = _student("learner")
    older = _student("older")
    UserLessonTheoryRead.objects.create(user=learner, lesson=theory_lesson)
    UserLessonTheoryRead.objects.create(user=older, lesson=theory_lesson)
    UserLessonTheoryRead.objects.filter(user=older).update(
        read_at=now - timedelta(days=8)
    )
    exam = Exam.objects.create(course=course, title="Проверка")
    ExamAttempt.objects.create(
        user=learner,
        exam=exam,
        expires_at=now + timedelta(hours=1),
        status=ExamAttempt.Status.SUBMITTED,
        submitted_at=now,
    )
    Enrollment.objects.create(
        user=learner,
        course=course,
        status=Enrollment.Status.COMPLETED,
        completed_at=now,
    )
    plan, _ = Plan.objects.get_or_create(code="pro", defaults={"title": "Про"})
    other_plan = Plan.objects.create(code="other", title="Другой")
    for user, item in ((learner, plan), (learner, plan), (older, other_plan)):
        Entitlement.objects.create(
            user=user,
            plan=item,
            starts_at=now - timedelta(days=1),
            ends_at=now + timedelta(days=2),
        )
    call = Conference.objects.create(
        mentor=owner, guest=learner, room_name="fail"
    )
    ConferenceLessonSummary.objects.create(
        conference=call, status=ConferenceLessonSummary.Status.FAILED
    )

    response = client.get(reverse("admin:index"), {"days": 7})
    assert response.status_code == 200
    assert response.context["hero"]["value"] == 1
    assert response.context["hero"]["delta"] == "+0"
    assert sum(response.context["chart"]["series"][0]["values"]) == 1
    assert response.context["period"].days == 7
    cards = {card["title"]: card for card in response.context["cards"]}
    assert cards["Активные Pro"]["value"] == 1
    assert cards["Завершения курсов"]["value"] == 1
    assert [row["count"] for row in response.context["attention"]] == [2, 1]
    assert response.context["courses"][0]["count"] == 1

    report = client.get(response.context["hero"]["url"])
    assert report.status_code == 200
    assert [row["person"] for row in report.context["students"]] == [learner]
    assert (
        client.get(reverse("admin:index"), {"days": 30}).context["hero"][
            "value"
        ]
        == 2
    )

    links = [
        *(card["url"] for card in cards.values()),
        *(row["url"] for row in response.context["attention"]),
        response.context["courses"][0]["url"],
    ]
    for url in links:
        target = client.get(url)
        assert target.status_code == 200, url
        assert target.context["cl"].result_count >= 1, url


def test_finance_local_is_scoped_to_selected_teacher(client, owner, settings):
    settings.ICE_DATABASE_URL = ""
    mentor = User.objects.create_user(
        email="mentor@academy.test", role="mentor"
    )
    learner = _student("finance")
    LedgerEntry.objects.create(
        mentor=mentor,
        student=learner,
        kind=LedgerEntry.Kind.PAYMENT,
        amount_kop=125055,
    )
    LedgerEntry.objects.create(
        mentor=owner,
        student=learner,
        kind=LedgerEntry.Kind.PAYMENT,
        amount_kop=900,
    )
    PaymentClaim.objects.create(
        mentor=mentor, student=learner, amount_kop=90000
    )
    url = reverse("academy_admin_finance")
    result = client.get(url, {"mentor": mentor.public_id, "period": "year"})
    assert result.status_code == 200
    assert result.context["finance_period"]["mode"] == "month"
    assert result.context["finance"]["received"] == "1\u202f250,55\u00a0₽"
    assert result.context["finance"]["claims"][0]["amount"] == "900\u00a0₽"
    assert len(result.context["finance"]["chart"]["labels"]) >= 4
    actions = client.get(result.context["finance_action_url"])
    assert actions.status_code == 200
    assert actions.context["cl"].result_count == 1


def test_restricted_staff_use_only_own_finance(client, owner):
    teacher = User.objects.create_user(
        email="restricted@academy.test", role="mentor"
    )
    User.objects.filter(pk=teacher.pk).update(is_staff=True)
    teacher.user_permissions.add(
        Permission.objects.get(codename="view_ledgerentry")
    )
    teacher.refresh_from_db()
    client.force_login(teacher)
    assert client.get(reverse("academy_admin_finance")).status_code == 200
    assert (
        client.get(
            reverse("academy_admin_finance"), {"mentor": owner.public_id}
        ).status_code
        == 403
    )
    assert client.get(reverse("academy_admin_activity")).status_code == 403
    assert client.get(reverse("admin:index")).context["hero"] is None


def test_ice_failure_does_not_replace_finance_with_local_zeros(
    client, owner, settings
):
    settings.ICE_DATABASE_URL = "postgresql://unused/ice"
    TutoringIceLink.objects.create(user=owner, ice_tutor_id=8)
    with patch(
        "school_platform.admin.views.ice_tutor_timezone",
        side_effect=TutoringError("ICE unavailable", 503),
    ) as lookup:
        response = client.get(reverse("academy_admin_finance"))
        assert response.status_code == 200
        assert response.context["failure"]
        assert response.context["use_ice"]
        assert response.context["finance"] is None
        assert client.get(reverse("admin:index")).context["hero"]["value"] == 0
    lookup.assert_called_once_with(8)


def test_ice_share_matches_integer_ledger_and_forecast_totals():
    @contextmanager
    def ice_database(*, read_only=False):
        assert read_only
        with connection.connection.cursor(
            cursor_factory=RealDictCursor
        ) as cursor:
            yield cursor

    now = datetime(2026, 11, 12, 12, tzinfo=utc.utc)
    with connection.cursor() as cursor:
        cursor.execute(
            """
            CREATE TEMP TABLE tutors (id int, timezone text);
            CREATE TEMP TABLE students (
                id int, tutor_id int, tutor_share_pct int, display_name text
            );
            CREATE TEMP TABLE ledger_entries (
                student_id int, amount_kop int, kind text, occurred_at timestamptz
            );
            CREATE TEMP TABLE lessons (
                id int, tutor_id int, student_id int, price_kop int,
                status text, starts_at timestamptz, rescheduled_from_id int
            );
            INSERT INTO tutors VALUES (1, 'Europe/Moscow'), (2, 'Europe/Moscow');
            INSERT INTO students VALUES (1, 1, 60, 'Свой'), (2, 2, 100, 'Чужой');
            INSERT INTO ledger_entries VALUES
                (1, -10001, 'lesson_charge', '2026-11-07 11:00+00'),
                (1, 1501, 'refund', '2026-11-11 11:00+00'),
                (1, 200099, 'payment', '2026-11-11 11:00+00'),
                (2, 1000000, 'payment', '2026-11-11 11:00+00');
            INSERT INTO lessons VALUES
                (1, 1, 1, 100003, 'confirmed', '2026-11-16 11:00+00', 3),
                (2, 1, 1, 100003, 'completed', '2026-11-07 11:00+00', null),
                (3, 1, 1, 100003, 'cancelled', '2026-11-14 11:00+00', null),
                (4, 2, 2, 200000, 'confirmed', '2026-11-16 11:00+00', null);
        """
        )
    with (
        patch("tutoring.ice.stats.ice_cursor", ice_database),
        patch("tutoring.ice.stats.timezone.now", return_value=now),
    ):
        args = {
            "tutor_id": 1,
            "date_from": "2026-11-01",
            "date_to": "2026-11-30",
        }
        legacy = ice_period_stats(**args)
        share = ice_period_stats(**args, include_tutor_share=True)
    assert legacy["charged_kop"] == 8500
    assert legacy["received_kop"] == 200099
    assert legacy["forecast_kop"] == 100003
    assert "tutor_charged_kop" not in legacy
    assert share["tutor_charged_kop"] == 5100
    assert share["tutor_received_kop"] == 120059
    assert share["tutor_forecast_kop"] == 60001
    assert share["completed_count"] == 1
    assert share["cancelled_count"] == 0
    assert sum(row["tutor_forecast_kop"] for row in share["buckets"]) == 60001
    assert [row["display_name"] for row in share["by_student"]] == ["Свой"]
