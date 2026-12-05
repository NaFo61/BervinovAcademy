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
