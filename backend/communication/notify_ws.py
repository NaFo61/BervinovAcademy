"""Живые in-app уведомления: сокет ученика, без обновления страницы."""

from __future__ import annotations

import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import UserNotification

logger = logging.getLogger(__name__)


def notification_group(user_public_id) -> str:
    return f"user_notifications_{user_public_id}"


def broadcast_user_notification(note: UserNotification) -> None:
    channel_layer = get_channel_layer()
    if channel_layer is None:
        return
    from .serializers import UserNotificationSerializer

    try:
        payload = UserNotificationSerializer(note).data
        async_to_sync(channel_layer.group_send)(
            notification_group(note.user.public_id),
            {
                "type": "notification.event",
                "event": "notification.new",
                "payload": dict(payload),
            },
        )
    except Exception:
        logger.exception(
            "Не удалось отправить уведомление в сокет (user=%s)",
            getattr(getattr(note, "user", None), "pk", None),
        )


@receiver(
    post_save,
    sender=UserNotification,
    dispatch_uid="push_new_notification_ws",
)
def push_new_notification(sender, instance, created, **kwargs):
    if created:
        broadcast_user_notification(instance)
