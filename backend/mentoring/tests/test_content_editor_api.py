import pytest
from rest_framework import status
from rest_framework.test import APIClient

from content.models import CodingChallenge, Course
from users.models import User


@pytest.mark.django_db
class TestContentEditorApi:
    @pytest.fixture
    def mentor_client(self, mentor_user):
        client = APIClient()
        client.force_authenticate(user=mentor_user)
        return client

    def test_course_outline(self, mentor_client, course, module):
        url = f"/api/mentoring/editor/courses/{course.public_id}/"
        response = mentor_client.get(url)
        assert response.status_code == status.HTTP_200_OK
        assert response.data["public_id"] == str(course.public_id)
        assert len(response.data["modules"]) >= 1

    def test_create_module_and_lesson(self, mentor_client, course):
        create_mod = mentor_client.post(
            f"/api/mentoring/editor/courses/{course.public_id}/modules/",
            {"title": "Новый модуль"},
            format="json",
        )
        assert create_mod.status_code == status.HTTP_201_CREATED
        mid = create_mod.data["public_id"]

        create = mentor_client.post(
            f"/api/mentoring/editor/modules/{mid}/lessons/",
            {"kind": "coding", "title": "Editor task"},
            format="json",
        )
        assert create.status_code == status.HTTP_201_CREATED
        pid = create.data["public_id"]

        patch = mentor_client.patch(
            f"/api/mentoring/editor/lessons/coding/{pid}/",
            {
                "solution_text": "Разбор решения",
                "video_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "description": "Updated desc",
            },
            format="json",
        )
        assert patch.status_code == status.HTTP_200_OK
        assert patch.data["solution_text"] == "Разбор решения"
        assert (
            CodingChallenge.objects.get(public_id=pid).solution_text
            == "Разбор решения"
        )

        patch_prompt = mentor_client.patch(
            f"/api/mentoring/editor/lessons/coding/{pid}/",
            {"assistant_prompt": "Свой промпт {{condition}}"},
            format="json",
        )
        assert patch_prompt.status_code == status.HTTP_200_OK
        assert patch_prompt.data["assistant_prompt"] == (
            "Свой промпт {{condition}}"
        )
        assert (
            CodingChallenge.objects.get(public_id=pid).assistant_prompt
            == "Свой промпт {{condition}}"
        )

    def test_hide_keeps_lesson_and_permanent_deletes(
        self, mentor_client, course
    ):
        from content.models import LessonTheory

        create_mod = mentor_client.post(
            f"/api/mentoring/editor/courses/{course.public_id}/modules/",
            {"title": "Модуль для удаления"},
            format="json",
        )
        assert create_mod.status_code == status.HTTP_201_CREATED
        mid = create_mod.data["public_id"]
        create = mentor_client.post(
            f"/api/mentoring/editor/modules/{mid}/lessons/",
            {"kind": "theory", "title": "Черновик"},
            format="json",
        )
        assert create.status_code == status.HTTP_201_CREATED
        pid = create.data["public_id"]

        hidden = mentor_client.delete(
            f"/api/mentoring/editor/lessons/theory/{pid}/"
        )
        assert hidden.status_code == status.HTTP_204_NO_CONTENT
        lesson = LessonTheory.objects.get(public_id=pid)
        assert lesson.is_active is False

        shown = mentor_client.patch(
            f"/api/mentoring/editor/lessons/theory/{pid}/",
            {"is_active": True},
            format="json",
        )
        assert shown.status_code == status.HTTP_200_OK
        lesson.refresh_from_db()
        assert lesson.is_active is True

        gone = mentor_client.delete(
            f"/api/mentoring/editor/lessons/theory/{pid}/?permanent=1"
        )
        assert gone.status_code == status.HTTP_204_NO_CONTENT
        assert not LessonTheory.objects.filter(public_id=pid).exists()

    def test_permanent_delete_module(self, mentor_client, course):
        from content.models import LessonTheory, Module

        create_mod = mentor_client.post(
            f"/api/mentoring/editor/courses/{course.public_id}/modules/",
            {"title": "Модуль целиком"},
            format="json",
        )
        assert create_mod.status_code == status.HTTP_201_CREATED
        mid = create_mod.data["public_id"]
        create = mentor_client.post(
            f"/api/mentoring/editor/modules/{mid}/lessons/",
            {"kind": "theory", "title": "Внутри"},
            format="json",
        )
        assert create.status_code == status.HTTP_201_CREATED
        pid = create.data["public_id"]

        gone = mentor_client.delete(
            f"/api/mentoring/editor/modules/{mid}/?permanent=1"
        )
        assert gone.status_code == status.HTTP_204_NO_CONTENT
        assert not Module.objects.filter(public_id=mid).exists()
        assert not LessonTheory.objects.filter(public_id=pid).exists()

    def test_create_course_assigns_mentor(self, mentor_client, mentor_user):
        resp = mentor_client.post(
            "/api/mentoring/editor/courses/",
            {"title": "Мой курс", "description": "Desc"},
            format="json",
        )
        assert resp.status_code == status.HTTP_201_CREATED
        course = Course.objects.get(public_id=resp.data["public_id"])
        assert course.mentor_id == mentor_user.id

    def test_other_mentor_forbidden(self, course, module):
        other = User.objects.create_user(
            email="other-mentor@academy.com",
            phone="+79009998877",
            password="password",
            role="mentor",
        )
        client = APIClient()
        client.force_authenticate(user=other)
        response = client.get(
            f"/api/mentoring/editor/courses/{course.public_id}/"
        )
        assert response.status_code == status.HTTP_403_FORBIDDEN

    def test_student_forbidden(self, student_user, course):
        client = APIClient()
        client.force_authenticate(user=student_user)
        response = client.get(
            f"/api/mentoring/editor/courses/{course.public_id}/"
        )
        assert response.status_code == status.HTTP_403_FORBIDDEN

    def test_mentor_has_no_django_staff(self, mentor_user):
        assert not mentor_user.is_staff
        assert not mentor_user.is_superuser

    def _create_module(self, mentor_client, course, title):
        response = mentor_client.post(
            f"/api/mentoring/editor/courses/{course.public_id}/modules/",
            {"title": title},
            format="json",
        )
        assert response.status_code == status.HTTP_201_CREATED
        return response.data["public_id"]

    def _outline_titles(self, mentor_client, course):
        response = mentor_client.get(
            f"/api/mentoring/editor/courses/{course.public_id}/"
        )
        assert response.status_code == status.HTTP_200_OK
        return [row["title"] for row in response.data["modules"]]

    def test_reorder_modules_persists(self, mentor_client, course):
        ids = [
            self._create_module(mentor_client, course, title)
            for title in ("Первый", "Второй", "Третий")
        ]
        moved = mentor_client.patch(
            f"/api/mentoring/editor/modules/{ids[2]}/",
            {"order_index": 1},
            format="json",
        )
        assert moved.status_code == status.HTTP_200_OK
        assert moved.data["order_index"] == 1
        assert self._outline_titles(mentor_client, course) == [
            "Третий",
            "Первый",
            "Второй",
        ]

        again = mentor_client.get(
            f"/api/mentoring/editor/courses/{course.public_id}/"
        )
        second_id = again.data["modules"][1]["public_id"]
        down = mentor_client.patch(
            f"/api/mentoring/editor/modules/{second_id}/",
            {"order_index": 3},
            format="json",
        )
        assert down.status_code == status.HTTP_200_OK
        assert self._outline_titles(mentor_client, course) == [
            "Третий",
            "Второй",
            "Первый",
        ]

    def test_reorder_modules_keeps_hidden_slot(self, mentor_client, course):
        ids = [
            self._create_module(mentor_client, course, title)
            for title in ("А", "Скрытый", "Я")
        ]
        hidden = mentor_client.patch(
            f"/api/mentoring/editor/modules/{ids[1]}/",
            {"is_active": False},
            format="json",
        )
        assert hidden.status_code == status.HTTP_200_OK
        moved = mentor_client.patch(
            f"/api/mentoring/editor/modules/{ids[2]}/",
            {"order_index": 1},
            format="json",
        )
        assert moved.status_code == status.HTTP_200_OK
        assert self._outline_titles(mentor_client, course) == ["Я", "А"]

    def test_reorder_lessons_persists(self, mentor_client, course):
        mid = self._create_module(mentor_client, course, "Модуль")
        created = []
        for kind, title in (
            ("theory", "Теория"),
            ("radio", "Тест"),
            ("coding", "Код"),
        ):
            response = mentor_client.post(
                f"/api/mentoring/editor/modules/{mid}/lessons/",
                {"kind": kind, "title": title},
                format="json",
            )
            assert response.status_code == status.HTTP_201_CREATED
            created.append((kind, response.data["public_id"]))

        kind, pid = created[2]
        moved = mentor_client.patch(
            f"/api/mentoring/editor/lessons/{kind}/{pid}/",
            {"order_index": 1},
            format="json",
        )
        assert moved.status_code == status.HTTP_200_OK
        assert moved.data["order_index"] == 1

        outline = mentor_client.get(
            f"/api/mentoring/editor/courses/{course.public_id}/"
        )
        lessons = outline.data["modules"][0]["lessons"]
        assert [row["title"] for row in lessons] == [
            "Код",
            "Теория",
            "Тест",
        ]
        assert [row["order_index"] for row in lessons] == [1, 2, 3]

        same = mentor_client.patch(
            f"/api/mentoring/editor/lessons/theory/{created[0][1]}/",
            {"title": "Теория 2", "order_index": 2},
            format="json",
        )
        assert same.status_code == status.HTTP_200_OK
        outline = mentor_client.get(
            f"/api/mentoring/editor/courses/{course.public_id}/"
        )
        lessons = outline.data["modules"][0]["lessons"]
        assert [row["title"] for row in lessons] == [
            "Код",
            "Теория 2",
            "Тест",
        ]

        bad = mentor_client.patch(
            f"/api/mentoring/editor/lessons/coding/{pid}/",
            {"order_index": "нет"},
            format="json",
        )
        assert bad.status_code == status.HTTP_400_BAD_REQUEST
