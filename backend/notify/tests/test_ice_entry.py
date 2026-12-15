from urllib.parse import urlsplit

import pytest
from rest_framework.test import APIClient

from tutoring.ice.entry import activate, launch
from users.models import User

pytestmark = pytest.mark.django_db


def test_active_ice_pupil_gets_profile_and_one_time_entry(
    settings, monkeypatch
):
    settings.ICE_UNIFIED = True
    settings.FRONTEND_URL = "https://academy.example"
    member = {
        "id": 1,
        "first_name": "Аня",
        "last_name": "",
        "username": "anna",
    }
    monkeypatch.setattr(
        "tutoring.ice.entry.active_ice_student", lambda _: member
    )
    assert activate(501).pk == activate(501).pk
    user = User.objects.get(telegram_id=501)
    assert user.role == "student"
    assert not user.has_usable_password()
    ticket = urlsplit(launch(501)["url"])
    assert ticket.query == ""
    client = APIClient()
    path = "/api/ice/entry/exchange/"
    assert client.post(path, {"code": ticket.fragment}).json()["access"]
    assert client.post(path, {"code": ticket.fragment}).status_code == 410


def test_inactive_ice_pupil_does_not_get_profile(monkeypatch):
    monkeypatch.setattr(
        "tutoring.ice.entry.active_ice_student", lambda _: None
    )
    assert activate(502) is None
    assert not User.objects.filter(telegram_id=502).exists()
