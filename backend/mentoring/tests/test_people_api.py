import pytest
from rest_framework import status
from rest_framework.test import APIClient

from content.models import Course
from education.models import Enrollment
from users.models import User


@pytest.mark.django_db
class TestMentorPeopleApi:
    @pytest.fixture
    def mentor_client(self, mentor_user):
        client = APIClient()
        client.force_authenticate(user=mentor_user)
        return client

    @pytest.fixture
    def student_client(self, student_user):
        client = APIClient()
        client.force_authenticate(user=student_user)
        return client

    def test_student_forbidden(self, student_client):
        resp = student_client.get("/api/mentoring/people/")
        assert resp.status_code == status.HTTP_403_FORBIDDEN

    def test_lists_registered_user_without_a_course(
        self, mentor_client, student_user, mentor_user
    ):
        resp = mentor_client.get("/api/mentoring/people/")
        assert resp.status_code == status.HTTP_200_OK
        row = next(
            item
            for item in resp.data["results"]
            if item["user_public_id"] == str(student_user.public_id)
        )
        assert row["on_course"] is False
        assert row["is_my_student"] is False
        assert row["assigned_mentor"] is None
        assert row["is_assigned_to_me"] is False
        assert row["courses"] == []
        assert row["email"] == student_user.email
        assert row["is_pro"] is False
        assert row["pro_ends_at"] is None
        ids = [item["user_public_id"] for item in resp.data["results"]]
        assert str(mentor_user.public_id) not in ids

    def test_marks_student_on_the_mentor_course(
        self, mentor_client, mentor_user, student_user, course
    ):
        Enrollment.objects.create(user=student_user, course=course)
        resp = mentor_client.get("/api/mentoring/people/")
        row = next(
            item
            for item in resp.data["results"]
            if item["user_public_id"] == str(student_user.public_id)
        )
        assert row["on_course"] is True
        assert row["is_my_student"] is True
        assert row["courses"][0]["course_title"] == course.title
        assert row["courses"][0]["course_public_id"] == str(course.public_id)
        assert mentor_user.pk == course.mentor_id

    def test_other_course_is_not_my_student(
        self, mentor_client, student_user, technology
    ):
        other = User.objects.create_user(
            email="people-other-mentor@academy.com",
            phone="+79007776655",
            password="password",
            first_name="Чужой",
            last_name="Ментор",
            role="mentor",
        )
        other_course = Course.objects.create(
            title="Чужой курс",
            description="Не ваш",
            slug="people-other-course",
            is_active=True,
            mentor=other,
        )
        other_course.technology.add(technology)
        Enrollment.objects.create(user=student_user, course=other_course)
        resp = mentor_client.get("/api/mentoring/people/")
        row = next(
            item
            for item in resp.data["results"]
            if item["user_public_id"] == str(student_user.public_id)
        )
        assert row["on_course"] is True
        assert row["is_my_student"] is False
        assert row["courses"][0]["course_title"] == "Чужой курс"

    def test_mentor_grants_pro_without_copying_email(
        self, mentor_client, student_user
    ):
        from subscriptions.services import user_is_pro

        resp = mentor_client.post(
            "/api/mentoring/students/" f"{student_user.public_id}/grant-pro/",
        )
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["user_public_id"] == str(student_user.public_id)
        assert resp.data["is_pro"] is True
        assert resp.data["ends_at"]
        assert user_is_pro(student_user) is True
        listed = mentor_client.get("/api/mentoring/people/")
        row = next(
            item
            for item in listed.data["results"]
            if item["user_public_id"] == str(student_user.public_id)
        )
        assert row["is_pro"] is True
        assert row["pro_ends_at"]

    def test_student_cannot_grant_pro(self, student_client, student_user):
        resp = student_client.post(
            "/api/mentoring/students/" f"{student_user.public_id}/grant-pro/",
        )
        assert resp.status_code == status.HTTP_403_FORBIDDEN

    def test_cannot_grant_pro_to_mentor(self, mentor_client, mentor_user):
        resp = mentor_client.post(
            "/api/mentoring/students/" f"{mentor_user.public_id}/grant-pro/",
        )
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_mentor_deletes_student_and_board(
        self, mentor_client, student_user
    ):
        from communication.models import UserBoard

        UserBoard.objects.create(
            owner=student_user,
            snapshot_json={"kind": "academy-board", "items": []},
            updated_by=student_user,
        )
        resp = mentor_client.delete(
            "/api/mentoring/people/" f"{student_user.public_id}/",
        )
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["user_public_id"] == str(student_user.public_id)
        assert not User.objects.filter(pk=student_user.pk).exists()
        assert not UserBoard.objects.filter(owner_id=student_user.pk).exists()
        listed = mentor_client.get("/api/mentoring/people/")
        ids = [item["user_public_id"] for item in listed.data["results"]]
        assert str(student_user.public_id) not in ids

    def test_student_cannot_delete_people(self, student_client, student_user):
        resp = student_client.delete(
            "/api/mentoring/people/" f"{student_user.public_id}/",
        )
        assert resp.status_code == status.HTTP_403_FORBIDDEN
        assert User.objects.filter(pk=student_user.pk).exists()

    def test_mentor_cannot_delete_self(self, mentor_client, mentor_user):
        resp = mentor_client.delete(
            "/api/mentoring/people/" f"{mentor_user.public_id}/",
        )
        assert resp.status_code == status.HTTP_403_FORBIDDEN
        assert User.objects.filter(pk=mentor_user.pk).exists()

    def test_mentor_cannot_delete_admin(self, mentor_client):
        admin = User.objects.create_superuser(
            email="people-admin@academy.com",
            phone="+79001110000",
            password="password",
            first_name="Мирон",
            last_name="Бервинов",
        )
        resp = mentor_client.delete(
            "/api/mentoring/people/" f"{admin.public_id}/",
        )
        assert resp.status_code == status.HTTP_403_FORBIDDEN
        assert User.objects.filter(pk=admin.pk).exists()

    def test_admin_can_delete_picked_mentor(self, mentor_user):
        admin = User.objects.create_superuser(
            email="people-admin-del@academy.com",
            phone="+79001110001",
            password="password",
            first_name="Мирон",
            last_name="Бервинов",
        )
        client = APIClient()
        client.force_authenticate(user=admin)
        resp = client.delete(
            "/api/mentoring/people/" f"{mentor_user.public_id}/",
        )
        assert resp.status_code == status.HTTP_200_OK
        assert not User.objects.filter(pk=mentor_user.pk).exists()
