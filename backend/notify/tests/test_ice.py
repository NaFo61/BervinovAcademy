import json
import time

from model_bakery import baker
import pytest
from rest_framework.test import APIClient

from tutoring.ice.bridge import signature

pytestmark = pytest.mark.django_db


def test_private_link_and_confirmation(settings, monkeypatch):
    settings.ICE_UNIFIED = True
    settings.TELEGRAM_BOT_TOKEN = "test"
    settings.TELEGRAM_BOT_USERNAME = "pivovarovicebot"
    user = baker.make(
        "users.User",
        email=baker.seq("ice", suffix="@example.org"),
        role="student",
        is_active=True,
    )
    client = APIClient()
    client.force_authenticate(user=user)
    issued = client.post("/api/telegram/link/").json()
    assert issued["start_url"].startswith(
        "https://t.me/pivovarovicebot?start=ba_"
    )
    raw = json.dumps(
        {
            "action": "link",
            "time": int(time.time()),
            "token": issued["token"],
            "telegram_id": 4242,
        }
    ).encode()

    def send(sig):
        return client.post(
            "/api/ice/internal/",
            raw,
            content_type="application/json",
            HTTP_X_ICE_SIGNATURE=sig,
        )

    assert send("wrong").status_code == 403
    sig = signature(raw, "ice-to-academy")
    code = send(sig).json()["code"]
    assert (
        client.post("/api/telegram/confirm/", {"code": "x"}).status_code == 400
    )
    user.refresh_from_db()
    assert user.telegram_id is None
    called = []
    monkeypatch.setattr(
        "tutoring.ice.bridge.provision", lambda u: called.append(u.telegram_id)
    )
    assert (
        client.post("/api/telegram/confirm/", {"code": code}).status_code
        == 200
    )
    assert called == [4242]
    assert send(sig).json()["state"] == "expired"
    assert (
        client.post("/api/telegram/confirm/", {"code": code}).status_code
        == 410
    )


def test_no_stealing_or_stale_assignment():
    from rest_framework.exceptions import PermissionDenied

    from mentoring.assignment import assign_mentor_to_student
    from tutoring.ice.accounts import Conflict

    first, second = baker.make(
        "users.User",
        email=baker.seq("ice", suffix="@example.org"),
        role="mentor",
        is_active=True,
        _quantity=2,
    )
    student = baker.make(
        "users.User",
        email="distinct@example.org",
        role="student",
    )
    assign_mentor_to_student(
        student=student, mentor=first, actor=first, expected=None
    )
    with pytest.raises(PermissionDenied):
        assign_mentor_to_student(student=student, mentor=second, actor=second)
    with pytest.raises(Conflict):
        assign_mentor_to_student(
            student=student, mentor=second, actor=second, expected=None
        )
    assert (
        assign_mentor_to_student(
            student=student, mentor=None, actor=first
        ).assigned_mentor
        is None
    )


def test_ice_projection(settings):
    import os

    from mentoring.assignment import assign_mentor_to_student
    from tutoring.ice.accounts import provision
    from tutoring.ice.db import ice_cursor

    if not os.environ.get("TEST_EMPTY_ICE_DATABASE"):
        pytest.skip("Requires an isolated ICE database")
    settings.ICE_DATABASE_URL = os.environ["TEST_EMPTY_ICE_DATABASE"]
    settings.ICE_UNIFIED = True
    mentor = baker.make(
        "users.User",
        role="mentor",
        email="mentor@example.org",
        telegram_id=101,
        is_active=True,
    )
    student = baker.make(
        "users.User",
        role="student",
        email="learner@example.org",
        telegram_id=102,
        is_active=True,
    )
    provision(mentor)
    provision(student)
    assign_mentor_to_student(student=student, mentor=mentor, actor=mentor)
    provision(student)
    with ice_cursor() as cur:
        cur.execute("SELECT status FROM students")
        assert [row["status"] for row in cur.fetchall()] == ["active"]
    assign_mentor_to_student(student=student, mentor=None, actor=mentor)
    with ice_cursor() as cur:
        cur.execute("SELECT status FROM students")
        assert cur.fetchone()["status"] == "archived"
    if os.getenv("TEST_ICE_API"):
        settings.TELEGRAM_BOT_TOKEN = "123:test"
        client = APIClient()
        client.force_authenticate(user=student)
        assert (
            client.get("/api/ice/v1/me").json()["student_of"][0]["status"]
            == "archived"
        )
        assign_mentor_to_student(student=student, mentor=mentor, actor=mentor)
        me = client.get("/api/ice/v1/me")
        assert me.status_code == 200, me.content
        assert me.json()["student_of"][0]["status"] == "active"
        assert client.get("/api/ice/v1/admin/students").status_code == 403
        client.force_authenticate(user=mentor)
        assert client.get("/api/ice/v1/admin/students").json()[0][
            "display_name"
        ]


def test_academy_statistics_are_scoped():
    from mentoring.assignment import assign_mentor_to_student
    from tutoring.ice.accounts import Conflict
    from tutoring.ice.bridge import panel

    mentor = baker.make(
        "users.User", role="mentor", email="t@example.org", is_active=True
    )
    student = baker.make(
        "users.User", role="student", email="s@example.org", is_active=True
    )
    data = {"action": "stats", "student": str(student.public_id)}
    with pytest.raises(Conflict):
        panel(mentor, data)
    assign_mentor_to_student(student=student, actor=mentor, mentor=mentor)
    assert panel(mentor, data)["stats"] == panel(student, {})["stats"]
    assert panel(mentor, {})["activity"]["7"]["attempts"] == 0
    assign_mentor_to_student(student=student, actor=mentor, mentor=None)
    with pytest.raises(Conflict):
        panel(mentor, data)
