from datetime import timedelta
import mimetypes

from common.drf import UUID_LOOKUP_REGEX
from django.contrib.auth import get_user_model
from django.db.models import Q
from django.http import FileResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import chat_services
from .models import ChatMessage, ChatMessageAttachment
from .serializers import (
    ChatMessageCreateSerializer,
    ChatMessageForwardSerializer,
    ChatMessageSerializer,
    ChatParticipantSerializer,
    DirectThreadSerializer,
)


class ChatPrivacySerializer(serializers.Serializer):
    hide_online = serializers.BooleanField()


class ChatThreadViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    permission_classes = [IsAuthenticated]
    lookup_field = "public_id"
    lookup_value_regex = UUID_LOOKUP_REGEX
    serializer_class = DirectThreadSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        return chat_services.threads_for_user(self.request.user)

    @action(detail=False, methods=["get", "patch"])
    def privacy(self, request):
        if request.method == "PATCH":
            form = ChatPrivacySerializer(data=request.data)
            form.is_valid(raise_exception=True)
            hidden = form.validated_data["hide_online"]
            get_user_model().objects.filter(pk=request.user.pk).update(
                chat_hide_online=hidden
            )
        else:
            hidden = request.user.chat_hide_online
        return Response({"hide_online": hidden})

    @action(detail=True, methods=["get"])
    def presence(self, request, public_id=None):
        thread = chat_services.thread_for_user(
            user=request.user, thread_public_id=public_id
        )
        other = (
            thread.student
            if thread.mentor_id == request.user.pk
            else thread.mentor
        )
        age = (
            timezone.now() - other.chat_last_seen_at
            if other.chat_last_seen_at and other.is_active
            else timedelta.max
        )
        if other.chat_hide_online:
            if age < timedelta(days=3):
                presence = "recently"
            elif age < timedelta(days=7):
                presence = "week"
            elif age < timedelta(days=30):
                presence = "month"
            else:
                presence = "long_ago"
        else:
            presence = "online" if age < timedelta(seconds=75) else "offline"
        return Response(
            {"status": presence}, headers={"Cache-Control": "no-store"}
        )

    @action(detail=False, methods=["get"])
    def contacts(self, request):
        people = (
            get_user_model()
            .objects.filter(is_active=True, role__in=("admin", "mentor"))
            .exclude(pk=request.user.pk)
            .order_by("role", "first_name", "last_name", "pk")
        )
        for term in request.query_params.get("q", "")[:120].split():
            people = people.filter(
                Q(first_name__icontains=term) | Q(last_name__icontains=term)
            )
        paginator = PageNumberPagination()
        paginator.page_size = 20
        page = paginator.paginate_queryset(people, request)
        serializer = ChatParticipantSerializer(
            page, many=True, context={"request": request}
        )
        return paginator.get_paginated_response(serializer.data)

    @action(detail=False, methods=["get"])
    def open(self, request):
        user_public_id = (request.query_params.get("user") or "").strip()
        course_public_id = (request.query_params.get("course") or "").strip()
        conference_public_id = (
            request.query_params.get("conference") or ""
        ).strip()
        assigned_raw = (request.query_params.get("assigned") or "").strip()
        assigned = assigned_raw in ("1", "true", "yes")
        thread = chat_services.open_thread(
            actor=request.user,
            user_public_id=user_public_id or None,
            course_public_id=course_public_id or None,
            conference_public_id=conference_public_id or None,
            assigned=assigned,
        )
        serializer = DirectThreadSerializer(
            thread, context={"request": request}
        )
        return Response(serializer.data)

    @action(detail=False, methods=["get"])
    def unread_total(self, request):
        total = chat_services.total_unread_count(user=request.user)
        return Response({"total": total})

    @action(detail=True, methods=["post"])
    def read(self, request, public_id=None):
        thread = chat_services.thread_for_user(
            user=request.user,
            thread_public_id=public_id,
        )
        thread = chat_services.mark_thread_read(
            thread=thread, user=request.user
        )
        serializer = DirectThreadSerializer(
            thread, context={"request": request}
        )
        return Response(serializer.data)

    @action(detail=True, methods=["get", "post"])
    def messages(self, request, public_id=None):
        thread = chat_services.thread_for_user(
            user=request.user,
            thread_public_id=public_id,
        )

        if request.method == "GET":
            before_raw = request.query_params.get("before")
            before = None
            if before_raw:
                before = parse_datetime(before_raw)
                if before is None:
                    raise ValidationError(
                        {"before": "Некорректная дата ISO 8601."}
                    )
            try:
                limit = int(request.query_params.get("limit", 50))
            except (TypeError, ValueError):
                limit = 50

            rows, has_more = chat_services.list_thread_messages(
                thread=thread,
                before=before,
                limit=limit,
            )
            mark_read = request.query_params.get("mark_read", "1") != "0"
            if before is None and mark_read:
                chat_services.mark_thread_read(
                    thread=thread, user=request.user
                )
            return Response(
                {
                    "results": ChatMessageSerializer(
                        rows, many=True, context={"request": request}
                    ).data,
                    "has_more": has_more,
                }
            )

        ser = ChatMessageCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        kind = data.get("kind") or ChatMessage.Kind.TEXT
        uploads = list(request.FILES.getlist("files"))
        if not uploads and request.FILES.get("file"):
            uploads = [request.FILES["file"]]
        if not uploads and data.get("files"):
            uploads = list(data.get("files") or [])
        if not uploads and data.get("file"):
            uploads = [data["file"]]

        message = chat_services.create_message(
            thread=thread,
            sender=request.user,
            kind=kind,
            body=data.get("body") or "",
            reply_to_public_id=(
                str(data["reply_to"]) if data.get("reply_to") else None
            ),
            uploads=uploads or None,
        )
        return Response(
            ChatMessageSerializer(message, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class ChatMessageViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]
    lookup_field = "public_id"
    lookup_value_regex = UUID_LOOKUP_REGEX
    serializer_class = ChatMessageSerializer
    http_method_names = ["get", "patch", "delete", "post", "head", "options"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    @action(detail=True, methods=["get"])
    def image(self, request, public_id=None):
        message = chat_services.message_for_user(
            user=request.user, message_public_id=public_id
        )
        if message.is_deleted:
            raise NotFound()
        position = request.query_params.get("position")
        if position is None:
            file = (
                message.attachment
                if message.kind == ChatMessage.Kind.IMAGE
                else None
            )
        else:
            file = next(
                (
                    item.file
                    for item in message.attachments.all()
                    if str(item.sort_order) == position
                    and item.kind == ChatMessageAttachment.Kind.IMAGE
                ),
                None,
            )
        if not file:
            raise NotFound()
        content_type = mimetypes.guess_type(file.name)[0]
        if content_type not in {
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif",
        }:
            raise NotFound()
        try:
            handle = file.open("rb")
        except FileNotFoundError as exc:
            raise NotFound() from exc
        response = FileResponse(handle, content_type=content_type)
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def partial_update(self, request, public_id=None):
        message = chat_services.message_for_user(
            user=request.user,
            message_public_id=public_id,
        )
        ser = ChatMessageCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        message = chat_services.update_text_message(
            message=message,
            editor=request.user,
            body=ser.validated_data.get("body") or "",
        )
        return Response(
            ChatMessageSerializer(message, context={"request": request}).data
        )

    def destroy(self, request, public_id=None):
        message = chat_services.message_for_user(
            user=request.user,
            message_public_id=public_id,
        )
        message = chat_services.delete_text_message(
            message=message,
            deleter=request.user,
        )
        return Response(
            ChatMessageSerializer(message, context={"request": request}).data
        )

    @action(detail=True, methods=["post"])
    def forward(self, request, public_id=None):
        source = chat_services.message_for_user(
            user=request.user,
            message_public_id=public_id,
        )
        ser = ChatMessageForwardSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        target = chat_services.thread_for_user(
            user=request.user,
            thread_public_id=str(ser.validated_data["thread"]),
        )
        message = chat_services.forward_message(
            source=source,
            actor=request.user,
            target_thread=target,
        )
        return Response(
            ChatMessageSerializer(message, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )
