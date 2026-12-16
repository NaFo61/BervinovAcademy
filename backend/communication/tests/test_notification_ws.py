"""WebSocket: колокольчик узнаёт о новом задании без F5."""

from urllib.parse import quote

from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from rest_framework_simplejwt.tokens import AccessToken
from school_platform.asgi import application

from communication.models import UserNotification
from communication.notify_ws import notification_group


def _ws_path(user):
    token = str(AccessToken.for_user(user))
    return f"/ws/notifications/?token={quote(token, safe='')}"


def _run(coro):
    return async_to_sync(coro)()


class TestNotificationWebSocket:
    def test_unauthorized_connection_rejected(self, db):
        async def run():
            communicator = WebsocketCommunicator(
                application, "/ws/notifications/"
            )
            connected, _ = await communicator.connect()
            assert not connected

        _run(run)

    def test_student_receives_new_task_notification(self, student_user):
        async def run():
            communicator = WebsocketCommunicator(
                application, _ws_path(student_user)
            )
            connected, _ = await communicator.connect()
            assert connected
            hello = await communicator.receive_json_from()
            assert hello["event"] == "connected"
            await sync_to_async(student_user.refresh_from_db)()
            assert student_user.chat_last_seen_at is not None

            note = await sync_to_async(UserNotification.objects.create)(
                user=student_user,
                kind=UserNotification.Kind.TASK_ASSIGNED,
                title="Вам задали задание",
                body="1 задание Графы",
                action_path="/learn?course=abc&given=def",
            )
            event = await communicator.receive_json_from()
            assert event["event"] == "notification.new"
            assert event["payload"]["kind"] == "task_assigned"
            assert event["payload"]["public_id"] == str(note.public_id)
            assert event["payload"]["title"] == "Вам задали задание"
            await communicator.disconnect()

        _run(run)

    def test_channel_layer_group_matches_helper(self, student_user):
        assert notification_group(student_user.public_id) == (
            f"user_notifications_{student_user.public_id}"
        )
