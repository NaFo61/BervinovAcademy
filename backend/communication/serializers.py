from django.conf import settings
from rest_framework import serializers

from users.models import User

from .board_document import board_asset_src
from .models import (
    BoardAsset,
    ChatMessage,
    ChatMessageAttachment,
    Conference,
    ConferenceLessonSummary,
    ConferenceWhiteboard,
    DirectThread,
    UserNotification,
)


class UserBriefSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = User
        fields = (
            "public_id",
            "first_name",
            "last_name",
            "email",
            "role",
            "avatar",
        )


class ConferenceParticipantSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = User
        fields = ("public_id", "first_name", "last_name", "avatar")


class ConferenceSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)
    mentor = ConferenceParticipantSerializer(read_only=True)
    guest = ConferenceParticipantSerializer(read_only=True)
    duration_seconds = serializers.SerializerMethodField()
    has_whiteboard = serializers.SerializerMethodField()
    whiteboard_exported_at = serializers.SerializerMethodField()
    has_lesson_summary = serializers.SerializerMethodField()
    lesson_summary_status = serializers.SerializerMethodField()

    class Meta:
        model = Conference
        fields = (
            "public_id",
            "mentor",
            "guest",
            "room_name",
            "status",
            "mentor_in_room",
            "guest_in_room",
            "created_at",
            "started_at",
            "ended_at",
            "duration_seconds",
            "has_whiteboard",
            "whiteboard_exported_at",
            "has_lesson_summary",
            "lesson_summary_status",
        )

    def get_duration_seconds(self, obj):
        if obj.started_at and obj.ended_at:
            return int((obj.ended_at - obj.started_at).total_seconds())
        if obj.started_at and obj.status == Conference.Status.ACTIVE:
            from django.utils import timezone

            return int((timezone.now() - obj.started_at).total_seconds())
        return None

    def get_has_whiteboard(self, obj):
        if not settings.WHITEBOARD_ENABLED:
            return False
        board = getattr(obj, "whiteboard", None)
        return bool(board and board.image)

    def get_whiteboard_exported_at(self, obj):
        if not settings.WHITEBOARD_ENABLED:
            return None
        board = getattr(obj, "whiteboard", None)
        if not board or not board.image:
            return None
        return board.exported_at

    def get_has_lesson_summary(self, obj):
        summary = getattr(obj, "lesson_summary", None)
        return bool(
            summary
            and summary.status == ConferenceLessonSummary.Status.READY
            and (summary.summary_md or "").strip()
        )

    def get_lesson_summary_status(self, obj):
        summary = getattr(obj, "lesson_summary", None)
        if not summary:
            return None
        return summary.status


class ConferenceCreateSerializer(serializers.Serializer):
    guest = serializers.UUIDField(
        help_text="public_id приглашённого пользователя"
    )

    def validate_guest(self, value):
        try:
            guest = User.objects.get(public_id=value)
        except User.DoesNotExist as exc:
            raise serializers.ValidationError(
                "Пользователь не найден."
            ) from exc
        self.context["guest_user"] = guest
        return value


class JoinConferenceSerializer(serializers.Serializer):
    token = serializers.CharField(read_only=True)
    livekit_url = serializers.CharField(read_only=True)
    room_name = serializers.CharField(read_only=True)
    conference = ConferenceSerializer(read_only=True)


class WhiteboardTokenSerializer(serializers.Serializer):
    token = serializers.CharField(read_only=True)
    room_id = serializers.CharField(read_only=True)
    expires_in = serializers.IntegerField(read_only=True)
    license_key = serializers.CharField(
        read_only=True, required=False, allow_blank=True
    )
    owner_public_id = serializers.CharField(read_only=True)
    owner_name = serializers.CharField(read_only=True)
    is_own = serializers.BooleanField(read_only=True)
    snapshot = serializers.JSONField(read_only=True, allow_null=True)
    snapshot_updated_at = serializers.CharField(
        read_only=True, allow_null=True, required=False
    )


class ConferenceWhiteboardSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()
    exported_by = serializers.SerializerMethodField()
    has_snapshot = serializers.SerializerMethodField()
    license_key = serializers.SerializerMethodField()

    class Meta:
        model = ConferenceWhiteboard
        fields = (
            "image_url",
            "snapshot_json",
            "has_snapshot",
            "license_key",
            "exported_at",
            "exported_by",
            "created_at",
        )

    def get_has_snapshot(self, obj):
        return bool(obj.snapshot_json)

    def get_license_key(self, obj):
        from django.conf import settings

        return getattr(settings, "TLDRAW_LICENSE_KEY", "") or ""

    def get_image_url(self, obj):
        request = self.context.get("request")
        if not obj.image:
            return None
        url = obj.image.url
        if request is not None:
            return request.build_absolute_uri(url)
        return url

    def get_exported_by(self, obj):
        if not obj.exported_by_id:
            return None
        return str(obj.exported_by.public_id)


class ConferenceLessonSummarySerializer(serializers.ModelSerializer):
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = ConferenceLessonSummary
        fields = (
            "status",
            "summary_md",
            "error_message",
            "created_by",
            "created_at",
            "updated_at",
        )

    def get_created_by(self, obj):
        if not obj.created_by_id:
            return None
        return str(obj.created_by.public_id)


class BoardAssetSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)
    url = serializers.SerializerMethodField()

    class Meta:
        model = BoardAsset
        fields = (
            "public_id",
            "url",
            "original_name",
            "content_type",
            "size",
            "created_at",
        )

    def get_url(self, obj):
        if not obj.file:
            return None
        return board_asset_src(obj.public_id)


class UserNotificationSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)
    conference = ConferenceSerializer(read_only=True)

    class Meta:
        model = UserNotification
        fields = (
            "public_id",
            "kind",
            "title",
            "body",
            "action_path",
            "conference",
            "read_at",
            "dismissed_at",
            "created_at",
        )


class ChatParticipantSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = User
        fields = ("public_id", "first_name", "last_name", "avatar", "role")


class ChatConferenceBriefSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)
    duration_seconds = serializers.SerializerMethodField()
    has_whiteboard = serializers.SerializerMethodField()
    has_lesson_summary = serializers.SerializerMethodField()
    lesson_summary_status = serializers.SerializerMethodField()

    class Meta:
        model = Conference
        fields = (
            "public_id",
            "status",
            "duration_seconds",
            "has_whiteboard",
            "has_lesson_summary",
            "lesson_summary_status",
        )

    def get_duration_seconds(self, obj):
        if obj.started_at and obj.ended_at:
            return int((obj.ended_at - obj.started_at).total_seconds())
        if obj.started_at and obj.status == Conference.Status.ACTIVE:
            from django.utils import timezone

            return int((timezone.now() - obj.started_at).total_seconds())
        return None

    def get_has_whiteboard(self, obj):
        if not settings.WHITEBOARD_ENABLED:
            return False
        board = getattr(obj, "whiteboard", None)
        return bool(board and board.image)

    def get_has_lesson_summary(self, obj):
        summary = getattr(obj, "lesson_summary", None)
        return bool(
            summary
            and summary.status == ConferenceLessonSummary.Status.READY
            and (summary.summary_md or "").strip()
        )

    def get_lesson_summary_status(self, obj):
        summary = getattr(obj, "lesson_summary", None)
        if not summary:
            return None
        return summary.status


class ChatMessageRefSerializer(serializers.ModelSerializer):
    """Краткое превью для reply / forward."""

    public_id = serializers.UUIDField(read_only=True)
    sender = ChatParticipantSerializer(read_only=True)
    body_preview = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessage
        fields = (
            "public_id",
            "kind",
            "sender",
            "body_preview",
            "is_deleted",
        )

    def get_body_preview(self, obj):
        from . import chat_services

        return chat_services.message_preview_text(obj)


class ChatAttachmentSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    image_path = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessageAttachment
        fields = ("kind", "url", "image_path", "sort_order")

    def get_url(self, obj):
        if not obj.file:
            return None
        request = self.context.get("request")
        url = obj.file.url
        if request is not None:
            return request.build_absolute_uri(url)
        return url

    def get_image_path(self, obj):
        if not obj.file or obj.kind != ChatMessageAttachment.Kind.IMAGE:
            return None
        message_id = self.context.get("message_id") or obj.message.public_id
        return (
            f"/api/communication/chat/messages/{message_id}/"
            f"image/?position={obj.sort_order}"
        )


class ChatMessageSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)
    sender = ChatParticipantSerializer(read_only=True)
    conference = ChatConferenceBriefSerializer(read_only=True)
    system_payload = serializers.JSONField(read_only=True)
    attachment_url = serializers.SerializerMethodField()
    attachments = serializers.SerializerMethodField()
    reply_to = ChatMessageRefSerializer(read_only=True)
    forwarded_from = ChatMessageRefSerializer(read_only=True)
    is_mine = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessage
        fields = (
            "public_id",
            "kind",
            "sender",
            "body",
            "code_language",
            "attachment_url",
            "attachments",
            "reply_to",
            "forwarded_from",
            "is_mine",
            "is_deleted",
            "edited_at",
            "show_edited",
            "conference",
            "system_event",
            "system_payload",
            "created_at",
        )

    def _absolute_media_url(self, file_field):
        if not file_field:
            return None
        request = self.context.get("request")
        url = file_field.url
        if request is not None:
            return request.build_absolute_uri(url)
        return url

    def get_attachments(self, obj):
        if obj.is_deleted:
            return []
        items = list(obj.attachments.all())
        if not items and obj.attachment:
            kind = (
                obj.kind
                if obj.kind
                in (
                    ChatMessageAttachment.Kind.IMAGE,
                    ChatMessageAttachment.Kind.VIDEO,
                )
                else ChatMessageAttachment.Kind.IMAGE
            )
            return [
                {
                    "kind": kind,
                    "url": self._absolute_media_url(obj.attachment),
                    "image_path": (
                        f"/api/communication/chat/messages/{obj.public_id}/image/"
                        if kind == ChatMessageAttachment.Kind.IMAGE
                        else None
                    ),
                    "sort_order": 0,
                }
            ]
        return ChatAttachmentSerializer(
            items,
            many=True,
            context={**self.context, "message_id": obj.public_id},
        ).data

    def get_attachment_url(self, obj):
        attachments = self.get_attachments(obj)
        if attachments:
            return attachments[0].get("url")
        return None

    def get_is_mine(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not getattr(user, "is_authenticated", False):
            return False
        return obj.sender_id == user.pk

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.is_deleted:
            data["body"] = ""
            data["attachment_url"] = None
            data["attachments"] = []
            data["code_language"] = ""
        return data


class DirectThreadSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)
    mentor = ChatParticipantSerializer(read_only=True)
    student = ChatParticipantSerializer(read_only=True)
    other_participant = serializers.SerializerMethodField()
    last_message_preview = serializers.SerializerMethodField()
    unread_count = serializers.SerializerMethodField()

    class Meta:
        model = DirectThread
        fields = (
            "public_id",
            "mentor",
            "student",
            "other_participant",
            "last_message_at",
            "last_message_preview",
            "unread_count",
            "created_at",
        )

    def _request_user(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def get_other_participant(self, obj):
        user = self._request_user()
        if not user or not user.is_authenticated:
            return None
        other = obj.student if user.pk == obj.mentor_id else obj.mentor
        return ChatParticipantSerializer(other).data

    def get_last_message_preview(self, obj):
        from . import chat_services

        msg = (
            obj.messages.select_related("sender")
            .order_by("-created_at")
            .first()
        )
        if not msg:
            return None
        return chat_services.message_preview_text(msg)

    def get_unread_count(self, obj):
        user = self._request_user()
        if not user or not user.is_authenticated:
            return 0
        from . import chat_services

        return chat_services.thread_unread_count(thread=obj, user=user)


class ChatMessageCreateSerializer(serializers.Serializer):
    body = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=16000,
        trim_whitespace=False,
    )
    kind = serializers.ChoiceField(
        choices=["text", "code", "image", "video", "album"],
        required=False,
        default="text",
    )
    reply_to = serializers.UUIDField(required=False, allow_null=True)
    file = serializers.FileField(required=False, allow_null=True)
    files = serializers.ListField(
        child=serializers.FileField(),
        required=False,
        allow_empty=True,
    )


class ChatMessageForwardSerializer(serializers.Serializer):
    thread = serializers.UUIDField()
