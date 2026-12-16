"""Tests for chat API"""

from datetime import timedelta

from django.utils import timezone
import pytest
from rest_framework import status
from rest_framework.test import APIClient

from communication.models import ChatMessage, DirectThread
from content.models import Course
from education.services import enroll_user


@pytest.fixture
def course(db, mentor_user):
    return Course.objects.create(
        title="Python Start",
        slug="python-start-chat",
        description="Test course",
        mentor=mentor_user,
        is_active=True,
    )


@pytest.fixture
def enrolled_student(student_user, course):
    enroll_user(student_user, course)
    return student_user


@pytest.mark.django_db
class TestChatApi:
    def test_contacts_lists_active_team_with_public_fields(
        self, student_client, mentor_user, student_user
    ):
        model = mentor_user.__class__
        admin = model.objects.create_superuser(
            email="team@academy.test",
            phone="+79001113000",
            first_name="Support",
            password="test",
        )
        model.objects.create_user(
            email="disabled@academy.test", role="mentor", is_active=False
        )
        path = "/api/communication/chat/threads/contacts/"
        response = student_client.get(path)
        assert response.status_code == status.HTTP_200_OK
        people = response.data["results"]
        assert {person["public_id"] for person in people} == {
            str(admin.public_id),
            str(mentor_user.public_id),
        }
        assert all(
            "email" not in person and "phone" not in person
            for person in people
        )
        assert student_client.get(path, {"q": "Support"}).data["count"] == 1
        opened = student_client.get(
            "/api/communication/chat/threads/open/",
            {
                "user": str(admin.public_id),
            },
        )
        assert opened.status_code == status.HTTP_200_OK
        sent = student_client.post(
            f"/api/communication/chat/threads/{opened.data['public_id']}/messages/",
            {"body": "Вопрос администратору"},
            format="json",
        )
        assert sent.status_code == status.HTTP_201_CREATED

    def test_team_members_can_find_and_message_each_other(self, mentor_user):
        model = mentor_user.__class__
        first = model.objects.create_user(
            email="first@academy.test",
            phone="+79001113001",
            role="admin",
            first_name="Кирилл",
        )
        second = model.objects.create_user(
            email="second@academy.test",
            phone="+79001113002",
            role="admin",
            first_name="Мирон",
        )
        client = APIClient()
        client.force_authenticate(first)
        base = "/api/communication/chat/threads/"
        contacts = client.get(f"{base}contacts/").data["results"]
        assert {person["public_id"] for person in contacts} == {
            str(mentor_user.public_id),
            str(second.public_id),
        }
        found = client.get(f"{base}contacts/", {"q": "Мирон"}).data
        assert [person["public_id"] for person in found["results"]] == [
            str(second.public_id)
        ]
        self_open = client.get(f"{base}open/", {"user": str(first.public_id)})
        assert self_open.status_code == status.HTTP_403_FORBIDDEN

        opened = client.get(f"{base}open/", {"user": str(second.public_id)})
        assert opened.status_code == status.HTTP_200_OK
        thread_id = opened.data["public_id"]
        messages = f"{base}{thread_id}/messages/"
        sent = client.post(messages, {"body": "Привет!"}, format="json")
        assert sent.status_code == status.HTTP_201_CREATED

        client.force_authenticate(second)
        reopened = client.get(f"{base}open/", {"user": str(first.public_id)})
        assert reopened.status_code == status.HTTP_200_OK
        assert reopened.data["public_id"] == thread_id
        assert reopened.data["other_participant"]["public_id"] == str(
            first.public_id
        )
        assert client.get(messages).status_code == status.HTTP_200_OK
        reply = client.post(messages, {"body": "Привет!"}, format="json")
        assert reply.status_code == status.HTTP_201_CREATED

    def test_chat_presence_respects_privacy(
        self, student_client, mentor_client, mentor_user, student_user
    ):
        base = "/api/communication/chat/threads/"
        opened = student_client.get(
            f"{base}open/", {"user": str(mentor_user.public_id)}
        )
        path = f"{base}{opened.data['public_id']}/presence/"
        assert student_client.get(path).data == {"status": "offline"}

        users = type(mentor_user).objects.filter(pk=mentor_user.pk)
        now = timezone.now()
        users.update(chat_last_seen_at=now)
        assert student_client.get(path).data == {"status": "online"}
        assert mentor_client.patch(
            f"{base}privacy/", {"hide_online": True}, format="json"
        ).data == {"hide_online": True}
        mentor_user.refresh_from_db()
        assert mentor_client.get(f"{base}privacy/").data == {
            "hide_online": True
        }
        assert student_client.get(f"{base}privacy/").data == {
            "hide_online": False
        }
        assert student_client.get(path).data == {"status": "recently"}
        for days, expected in [(4, "week"), (10, "month"), (35, "long_ago")]:
            users.update(chat_last_seen_at=now - timedelta(days=days))
            assert student_client.get(path).data == {"status": expected}

    def test_mentor_opens_thread_with_any_student(
        self, mentor_client, mentor_user, student_user
    ):
        resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        assert resp.status_code == status.HTTP_200_OK
        assert DirectThread.objects.count() == 1
        thread = DirectThread.objects.get()
        assert thread.mentor_id == mentor_user.pk
        assert thread.student_id == student_user.pk

    def test_student_can_open_thread_without_enrollment(
        self, student_client, mentor_user
    ):
        resp = student_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(mentor_user.public_id)},
        )
        assert resp.status_code == status.HTTP_200_OK

    def test_student_opens_thread_with_course_mentor(
        self, student_client, enrolled_student, course, mentor_user
    ):
        resp = student_client.get(
            "/api/communication/chat/threads/open/",
            {"course": str(course.public_id)},
        )
        assert resp.status_code == status.HTTP_200_OK
        thread = DirectThread.objects.get()
        assert thread.mentor_id == mentor_user.pk
        assert thread.student_id == enrolled_student.pk

    def test_send_and_list_messages(
        self, mentor_client, student_user, mentor_user
    ):
        open_resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]

        send_resp = mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {"body": "Привет!"},
            format="json",
        )
        assert send_resp.status_code == status.HTTP_201_CREATED
        assert send_resp.data["body"] == "Привет!"
        assert ChatMessage.objects.count() == 1

        list_resp = mentor_client.get(
            f"/api/communication/chat/threads/{thread_id}/messages/"
        )
        assert list_resp.status_code == status.HTTP_200_OK
        assert len(list_resp.data["results"]) == 1
        assert list_resp.data["results"][0]["body"] == "Привет!"

    def test_student_can_message_unassigned_mentor(
        self, student_client, mentor_user
    ):
        other_mentor = mentor_user.__class__.objects.create_user(
            email="other-mentor@academy.com",
            phone="+79001110099",
            password="password",
            role="mentor",
        )
        resp = student_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(other_mentor.public_id)},
        )
        assert resp.status_code == status.HTTP_200_OK

    def test_list_threads(self, mentor_client, student_user):
        mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        resp = mentor_client.get("/api/communication/chat/threads/")
        assert resp.status_code == status.HTTP_200_OK
        assert len(resp.data) == 1

    def test_mentor_edits_message_without_edited_flag(
        self, mentor_client, student_user
    ):
        open_resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]
        send_resp = mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {"body": "Было"},
            format="json",
        )
        msg_id = send_resp.data["public_id"]
        patch_resp = mentor_client.patch(
            f"/api/communication/chat/messages/{msg_id}/",
            {"body": "Стало"},
            format="json",
        )
        assert patch_resp.status_code == status.HTTP_200_OK
        assert patch_resp.data["body"] == "Стало"
        assert patch_resp.data["show_edited"] is False
        assert patch_resp.data["edited_at"] is not None

    def test_student_edits_message_with_edited_flag(
        self, mentor_user, student_client, student_user, course
    ):
        course.mentor = mentor_user
        course.save()
        enroll_user(student_user, course)
        open_resp = student_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(mentor_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]
        send_resp = student_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {"body": "Привет"},
            format="json",
        )
        msg_id = send_resp.data["public_id"]
        patch_resp = student_client.patch(
            f"/api/communication/chat/messages/{msg_id}/",
            {"body": "Привет!"},
            format="json",
        )
        assert patch_resp.status_code == status.HTTP_200_OK
        assert patch_resp.data["show_edited"] is True

    def test_delete_message(self, mentor_client, student_user):
        open_resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]
        send_resp = mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {"body": "Удалю"},
            format="json",
        )
        msg_id = send_resp.data["public_id"]
        del_resp = mentor_client.delete(
            f"/api/communication/chat/messages/{msg_id}/",
        )
        assert del_resp.status_code == status.HTTP_200_OK
        assert del_resp.data["is_deleted"] is True
        assert del_resp.data["body"] == ""

    def test_cannot_edit_others_message(
        self, mentor_client, student_client, student_user, course, mentor_user
    ):
        course.mentor = mentor_user
        course.save()
        enroll_user(student_user, course)
        open_resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]
        send_resp = mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {"body": "Ментор"},
            format="json",
        )
        msg_id = send_resp.data["public_id"]
        resp = student_client.patch(
            f"/api/communication/chat/messages/{msg_id}/",
            {"body": "Хак"},
            format="json",
        )
        assert resp.status_code == status.HTTP_403_FORBIDDEN

    def test_create_conference_posts_chat_invite(
        self, mentor_client, mentor_user, student_user
    ):
        resp = mentor_client.post(
            "/api/communication/conferences/",
            {"guest": str(student_user.public_id)},
            format="json",
        )
        assert resp.status_code == status.HTTP_201_CREATED
        conf_id = resp.data["public_id"]
        msg = ChatMessage.objects.get(
            conference__public_id=conf_id,
            system_event=ChatMessage.SystemEvent.CONFERENCE_INVITED,
        )
        assert "пригласил" in msg.body.lower()
        assert DirectThread.objects.filter(
            mentor=mentor_user,
            student=student_user,
        ).exists()

    def test_open_thread_by_conference(self, mentor_client, student_user):
        create = mentor_client.post(
            "/api/communication/conferences/",
            {"guest": str(student_user.public_id)},
            format="json",
        )
        conf_id = create.data["public_id"]
        resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"conference": conf_id},
        )
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["student"]["public_id"] == str(student_user.public_id)

    def test_end_conference_posts_chat_event(
        self, mentor_client, student_user
    ):
        create = mentor_client.post(
            "/api/communication/conferences/",
            {"guest": str(student_user.public_id)},
            format="json",
        )
        conf_id = create.data["public_id"]
        end = mentor_client.post(
            f"/api/communication/conferences/{conf_id}/end/",
        )
        assert end.status_code == status.HTTP_200_OK
        assert ChatMessage.objects.filter(
            system_event=ChatMessage.SystemEvent.CONFERENCE_ENDED,
        ).exists()

    def test_unread_count_and_mark_read(
        self, mentor_client, student_client, student_user, mentor_user
    ):
        open_resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]
        mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {"body": "Привет"},
            format="json",
        )

        list_resp = student_client.get("/api/communication/chat/threads/")
        thread_row = next(
            t for t in list_resp.data if t["public_id"] == thread_id
        )
        assert thread_row["unread_count"] == 1

        total_resp = student_client.get(
            "/api/communication/chat/threads/unread_total/"
        )
        assert total_resp.status_code == status.HTTP_200_OK
        assert total_resp.data["total"] >= 1

        read_resp = student_client.get(
            f"/api/communication/chat/threads/{thread_id}/messages/"
        )
        assert read_resp.status_code == status.HTTP_200_OK

        list_after = student_client.get("/api/communication/chat/threads/")
        thread_after = next(
            t for t in list_after.data if t["public_id"] == thread_id
        )
        assert thread_after["unread_count"] == 0

    def test_decline_conference_posts_chat_event(
        self, mentor_client, student_client, student_user
    ):
        create = mentor_client.post(
            "/api/communication/conferences/",
            {"guest": str(student_user.public_id)},
            format="json",
        )
        conf_id = create.data["public_id"]
        decline = student_client.post(
            f"/api/communication/conferences/{conf_id}/decline/",
        )
        assert decline.status_code == 200
        assert ChatMessage.objects.filter(
            system_event=ChatMessage.SystemEvent.CONFERENCE_DECLINED,
        ).exists()

    def test_cancel_conference_posts_chat_event(
        self, mentor_client, student_user
    ):
        create = mentor_client.post(
            "/api/communication/conferences/",
            {"guest": str(student_user.public_id)},
            format="json",
        )
        conf_id = create.data["public_id"]
        cancel = mentor_client.post(
            f"/api/communication/conferences/{conf_id}/cancel/",
        )
        assert cancel.status_code == 200
        assert ChatMessage.objects.filter(
            system_event=ChatMessage.SystemEvent.CONFERENCE_CANCELLED,
        ).exists()

    def test_message_pagination(self, mentor_client, student_user):
        open_resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]
        for idx in range(5):
            mentor_client.post(
                f"/api/communication/chat/threads/{thread_id}/messages/",
                {"body": f"msg-{idx}"},
                format="json",
            )

        page1 = mentor_client.get(
            f"/api/communication/chat/threads/{thread_id}/messages/?limit=2"
        )
        assert page1.status_code == 200
        assert len(page1.data["results"]) == 2
        assert page1.data["has_more"] is True

        oldest = page1.data["results"][0]["created_at"]
        from urllib.parse import quote

        page2 = mentor_client.get(
            f"/api/communication/chat/threads/{thread_id}/messages/"
            f"?limit=2&before={quote(oldest, safe='')}"
        )
        assert page2.status_code == 200
        assert len(page2.data["results"]) == 2
        page1_ids = {m["public_id"] for m in page1.data["results"]}
        page2_ids = {m["public_id"] for m in page2.data["results"]}
        assert page1_ids.isdisjoint(page2_ids)

    def test_send_code_reply_and_image(
        self, mentor_client, student_client, student_user, mentor_user
    ):
        from django.core.files.uploadedfile import SimpleUploadedFile

        open_resp = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(student_user.public_id)},
        )
        thread_id = open_resp.data["public_id"]

        code_resp = mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {
                "kind": "code",
                "body": "print('hi')\n",
                "code_language": "python",
            },
            format="json",
        )
        assert code_resp.status_code == status.HTTP_201_CREATED
        assert code_resp.data["kind"] == "code"
        assert code_resp.data["code_language"] == "python"
        code_id = code_resp.data["public_id"]

        reply_resp = student_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {
                "body": "Ок, посмотрел",
                "reply_to": code_id,
            },
            format="json",
        )
        assert reply_resp.status_code == status.HTTP_201_CREATED
        assert reply_resp.data["reply_to"]["public_id"] == code_id

        png = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"
            b"\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde\x00\x00"
            b"\x00\x0cIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05"
            b"\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        image = SimpleUploadedFile("shot.png", png, content_type="image/png")
        img_resp = mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {"kind": "image", "body": "скрин", "file": image},
            format="multipart",
        )
        assert img_resp.status_code == status.HTTP_201_CREATED
        assert img_resp.data["kind"] == "image"
        url = img_resp.data["attachments"][0]["image_path"]
        assert url.startswith("/api/communication/chat/messages/")
        image_response = student_client.get(url)
        assert image_response.status_code == status.HTTP_200_OK
        assert image_response["Content-Type"] == "image/png"
        assert b"".join(image_response.streaming_content) == png
        assert APIClient().get(url).status_code == status.HTTP_401_UNAUTHORIZED
        assert len(img_resp.data["attachments"]) == 1
        assert "скрин" in img_resp.data["body"]
        assert img_resp.data["is_mine"] is True

        png2 = png
        album = mentor_client.post(
            f"/api/communication/chat/threads/{thread_id}/messages/",
            {
                "body": "альбом",
                "files": [
                    SimpleUploadedFile(
                        "a.png", png2, content_type="image/png"
                    ),
                    SimpleUploadedFile(
                        "b.png", png2, content_type="image/png"
                    ),
                ],
            },
            format="multipart",
        )
        assert album.status_code == status.HTTP_201_CREATED
        assert album.data["kind"] == "album"
        assert len(album.data["attachments"]) == 2
        assert album.data["is_mine"] is True

        # second thread for forward
        other = student_user.__class__.objects.create_user(
            email="other-student@example.com",
            password="pass12345",
            role="student",
            first_name="Other",
        )
        open2 = mentor_client.get(
            "/api/communication/chat/threads/open/",
            {"user": str(other.public_id)},
        )
        target_id = open2.data["public_id"]
        fwd = mentor_client.post(
            f"/api/communication/chat/messages/{code_id}/forward/",
            {"thread": target_id},
            format="json",
        )
        assert fwd.status_code == status.HTTP_201_CREATED
        assert fwd.data["kind"] == "code"
        assert fwd.data["forwarded_from"]["public_id"] == code_id
        assert fwd.data["body"].startswith("print")
