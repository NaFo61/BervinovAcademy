"""Архив заданий и список «Мне задали»."""

import logging
from pathlib import Path
import tempfile
from urllib.parse import quote

from django.core.exceptions import ValidationError
from django.core.paginator import EmptyPage, Paginator
from django.db import transaction
from django.db.models import Count, Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import ValidationError as ApiValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from content.archive_export import build_archive_zip
from content.archive_import import import_archive_file
from content.attachments import (
    IMAGE_EXTENSIONS,
    serialize_attachment,
    validate_upload,
)
from content.editor_registry import user_can_edit_course
from content.ege_prototypes import (
    clear_ege_prototypes,
    create_ege_prototype,
    delete_ege_prototype,
    move_ege_prototype,
    place_ege_prototype,
    rename_ege_prototype,
    serialize_ege_prototype,
)
from content.models import (
    Course,
    EgeInformaticsPrototype,
    LessonAttachment,
    StudentTaskAssignment,
    TaskArchiveItem,
)
from content.task_archive import (
    DEFAULT_ARCHIVE_PAGE_SIZE,
    TaskArchiveError,
    archive_items_for_prototype,
    assign_item,
    assignment_payload,
    count_ege_groups,
    create_archive_item,
    ensure_course_archive,
    filter_ege_group,
    hide_archive_items,
    item_payload,
    link_archive_item,
    live_archive_items,
    submit_assignment,
    update_archive_item,
)
from content.theory_blocks import prune_image_block_list
from mentoring.permissions import IsMentorOrAdmin

logger = logging.getLogger(__name__)


def _course_or_response(public_id):
    try:
        return Course.objects.get(public_id=public_id, is_active=True), None
    except Course.DoesNotExist:
        return None, Response({"detail": "Курс не найден."}, status=404)


def _guard_course(user, course):
    if user_can_edit_course(user, course):
        return None
    return Response({"detail": "Нет доступа к курсу."}, status=403)


def _authorized_item(request, course_id, item_id, *, lock=False):
    course, missing = _course_or_response(course_id)
    if missing:
        return None, missing
    denied = _guard_course(request.user, course)
    if denied:
        return None, denied
    items = live_archive_items(course).select_related("prototype")
    if lock:
        items = items.select_for_update(of=("self",))
    return get_object_or_404(items, public_id=item_id), None


def _wants_archive_pages(request) -> bool:
    return any(
        key in request.query_params
        for key in ("page", "page_size", "ege_group", "prototype")
    )


def _archive_page_size(request) -> int:
    raw = request.query_params.get("page_size")
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_ARCHIVE_PAGE_SIZE
    if 1 <= value <= 100:
        return value
    return DEFAULT_ARCHIVE_PAGE_SIZE


def _archive_page_number(request) -> int:
    raw = request.query_params.get("page")
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return 1
    return max(1, value)


def _filter_archive_prototype(queryset, prototype: str):
    code = str(prototype or "").strip()
    if not code:
        return queryset
    return queryset.filter(
        Q(prototype__code=code)
        | Q(prototype__title=code)
        | Q(prototype_name=code)
    )


def _prototype_row(row) -> dict:
    count = getattr(row, "card_count", None)
    if count is None:
        count = row.archive_items.filter(removed_at__isnull=True).count()
    has_history = getattr(row, "has_history", None)
    if has_history is None:
        has_history = count > 0 or row.archive_items.exists()
    return {
        **serialize_ege_prototype(row, card_count=count),
        "has_history": bool(has_history),
    }


class EgeInformaticsPrototypeListView(APIView):
    """Список прототипов ЕГЭ. Ментор правит названия сам, без кода."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def get(self, request):
        rows = EgeInformaticsPrototype.objects.annotate(
            card_count=Count(
                "archive_items",
                filter=Q(archive_items__removed_at__isnull=True),
            ),
            has_history=Count("archive_items"),
        ).order_by("task_number", "sort_order", "code")
        return Response([_prototype_row(row) for row in rows])

    def post(self, request):
        try:
            row = create_ege_prototype(
                request.data.get("task_number"),
                request.data.get("title"),
            )
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(_prototype_row(row), status=201)


class EgeInformaticsPrototypeClearView(APIView):
    """Убрать все прототипы выбранного номера ЕГЭ."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def post(self, request):
        confirm = str(request.data.get("confirm", "")).lower()
        if confirm not in ("1", "true", "yes", "on"):
            return Response({"detail": "Подтвердите удаление."}, status=400)
        try:
            payload = clear_ege_prototypes(request.data.get("task_number"))
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(payload)


class EgeInformaticsPrototypeDetailView(APIView):
    """Переименовать, сдвинуть или убрать один прототип."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def patch(self, request, code):
        try:
            if "title" in request.data:
                row = rename_ege_prototype(code, request.data.get("title"))
            elif "index" in request.data:
                row = place_ege_prototype(code, request.data.get("index"))
            elif str(request.data.get("move") or "") in ("up", "down"):
                row = move_ege_prototype(code, request.data.get("move"))
            else:
                raise TaskArchiveError(
                    "Укажите новое название, место или сдвиг."
                )
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(_prototype_row(row))

    def delete(self, request, code):
        try:
            payload = delete_ege_prototype(code)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(payload)


class CourseTaskArchiveView(APIView):
    """Полка заданий курса. Преподаватель добавляет карточки."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def get(self, request, course_public_id):
        course, missing = _course_or_response(course_public_id)
        if missing:
            return missing
        denied = _guard_course(request.user, course)
        if denied:
            return denied
        ensure_course_archive(course)
        items = (
            live_archive_items(course)
            .select_related("prototype")
            .prefetch_related("attachments")
        )
        if not _wants_archive_pages(request):
            return Response(
                [item_payload(item, request=request) for item in items]
            )
        group_counts = count_ege_groups(items)
        group = str(request.query_params.get("ege_group") or "").strip()
        items = filter_ege_group(items, group)
        items = _filter_archive_prototype(
            items, request.query_params.get("prototype")
        )
        page_size = _archive_page_size(request)
        paginator = Paginator(items, page_size)
        try:
            page = paginator.page(_archive_page_number(request))
        except EmptyPage:
            page = paginator.page(paginator.num_pages or 1)
        return Response(
            {
                "count": paginator.count,
                "page": page.number,
                "page_size": page_size,
                "pages": paginator.num_pages or 1,
                "ege_group": group,
                "group_counts": group_counts,
                "results": [
                    item_payload(item, request=request)
                    for item in page.object_list
                ],
            }
        )

    def post(self, request, course_public_id):
        course, missing = _course_or_response(course_public_id)
        if missing:
            return missing
        denied = _guard_course(request.user, course)
        if denied:
            return denied
        try:
            item = create_archive_item(course, request.data)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(item_payload(item, request=request), status=201)


class CourseTaskArchiveClearView(APIView):
    """Убрать с полки весь архив курса или задания одного прототипа."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def post(self, request, course_public_id):
        course, missing = _course_or_response(course_public_id)
        if missing:
            return missing
        denied = _guard_course(request.user, course)
        if denied:
            return denied
        confirm = str(request.data.get("confirm", "")).lower()
        if confirm not in ("1", "true", "yes", "on"):
            return Response({"detail": "Подтвердите удаление."}, status=400)
        prototype = str(request.data.get("prototype_code") or "").strip()
        try:
            if prototype:
                qs = archive_items_for_prototype(course, prototype)
            else:
                qs = live_archive_items(course)
                if not qs.exists():
                    raise TaskArchiveError("В архиве пока нет заданий.")
            deleted = hide_archive_items(qs)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(
            {
                "deleted": deleted,
                "message": f"Удалено заданий: {deleted}.",
            }
        )


class CourseTaskArchiveItemView(APIView):
    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def get(self, request, course_public_id, item_public_id):
        item, error = _authorized_item(
            request, course_public_id, item_public_id
        )
        return (
            error
            if error is not None
            else Response(item_payload(item, request=request))
        )

    @transaction.atomic
    def patch(self, request, course_public_id, item_public_id):
        item, error = _authorized_item(
            request, course_public_id, item_public_id, lock=True
        )
        if error is not None:
            return error
        try:
            item = update_archive_item(item, request.data)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(item_payload(item, request=request))

    @transaction.atomic
    def post(self, request, course_public_id, item_public_id):
        item, error = _authorized_item(
            request, course_public_id, item_public_id, lock=True
        )
        if error is not None:
            return error
        module = serializers.UUIDField().run_validation(
            request.data.get("module")
        )
        try:
            lesson, created = link_archive_item(item, module)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        module = lesson.module
        return Response(
            {
                "public_id": str(lesson.public_id),
                "title": lesson.title,
                "module_title": module.title if module is not None else "",
            },
            status=201 if created else 200,
        )

    @transaction.atomic
    def delete(self, request, course_public_id, item_public_id):
        item, error = _authorized_item(
            request, course_public_id, item_public_id, lock=True
        )
        if error is not None:
            return error
        hide_archive_items(TaskArchiveItem.objects.filter(pk=item.pk))
        return Response(status=204)


class CourseArchiveAttachmentView(APIView):
    permission_classes = [IsAuthenticated, IsMentorOrAdmin]
    parser_classes = [MultiPartParser]

    def post(self, request, course_public_id, item_public_id):
        item, error = _authorized_item(
            request, course_public_id, item_public_id
        )
        if error is not None:
            return error
        upload = request.FILES.get("file")
        try:
            validate_upload(upload)
        except ValidationError as exc:
            payload = getattr(exc, "message_dict", None) or {
                "file": list(exc.messages)
            }
            return Response(payload, status=400)
        suffix = Path(upload.name).suffix.lower()
        formats = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".gif": "image/gif",
            ".webp": "image/webp",
            ".svg": "image/svg+xml",
        }
        format_type = formats.get(suffix)
        if suffix not in IMAGE_EXTENSIONS or not format_type:
            return Response(
                {"file": "Выберите PNG, JPEG, GIF, WebP или SVG."},
                status=400,
            )
        if suffix != ".svg":
            try:
                serializers.ImageField().run_validation(upload)
            except (ValidationError, ApiValidationError) as exc:
                messages = getattr(exc, "messages", None)
                if not messages:
                    detail = getattr(exc, "detail", str(exc))
                    messages = detail if isinstance(detail, list) else [detail]
                return Response({"file": messages}, status=400)
            upload.seek(0)
        allowed_types = {format_type, "application/octet-stream"}
        if suffix == ".svg":
            allowed_types.update({"text/xml", "text/plain", "image/svg+xml"})
        if upload.content_type not in allowed_types:
            return Response(
                {"file": "Выберите PNG, JPEG, GIF, WebP или SVG."},
                status=400,
            )
        row = LessonAttachment.objects.create(
            archive_task=item,
            file=upload,
            original_name=Path(upload.name).name[:255],
            content_type=format_type,
            size=upload.size,
            uploaded_by=request.user,
        )
        return Response(
            {**serialize_attachment(row, request), "can_remove": True},
            status=201,
        )

    def delete(self, request, course_public_id, item_public_id, attachment_id):
        item, error = _authorized_item(
            request, course_public_id, item_public_id
        )
        if error is not None:
            return error
        row = get_object_or_404(item.attachments, public_id=attachment_id)
        kept = prune_image_block_list(item.explanation_blocks, row.public_id)
        if row.file:
            row.file.delete(save=False)
        row.delete()
        if kept != list(item.explanation_blocks or []):
            item.explanation_blocks = kept
            item.save(update_fields=["explanation_blocks", "updated_at"])
        return Response(status=204)


class CourseTaskArchiveExportView(APIView):
    """ZIP в том же виде, что принимает «Импорт пачки»."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def get(self, request, course_public_id):
        course, missing = _course_or_response(course_public_id)
        if missing:
            return missing
        denied = _guard_course(request.user, course)
        if denied:
            return denied
        item_id = str(request.query_params.get("item") or "").strip()
        try:
            handle, filename = build_archive_zip(course, item_id or None)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        except Exception:
            logger.exception("task archive export failed")
            return Response(
                {
                    "detail": "Не удалось собрать архив. "
                    "Попробуйте выгрузить одно задание."
                },
                status=500,
            )
        ascii_name = "task.zip" if item_id else "archive-tasks.zip"
        response = FileResponse(
            handle,
            as_attachment=True,
            filename=ascii_name,
            content_type="application/zip",
        )
        response["Content-Disposition"] = (
            f'attachment; filename="{ascii_name}"; '
            f"filename*=UTF-8''{quote(filename)}"
        )
        return response


class CourseTaskArchiveImportView(APIView):
    """Пачка заданий в архив. Уроки курса при этом не создаются."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]
    parser_classes = [MultiPartParser]

    def post(self, request, course_public_id):
        course, missing = _course_or_response(course_public_id)
        if missing:
            return missing
        denied = _guard_course(request.user, course)
        if denied:
            return denied
        upload = request.FILES.get("archive")
        if upload is None:
            return Response(
                {"detail": "Выберите ZIP или JSON с заданиями."},
                status=400,
            )
        if int(getattr(upload, "size", 0) or 0) > 80 * 1024 * 1024:
            return Response({"detail": "Файл больше 80 МБ."}, status=400)
        name = str(upload.name or "").lower()
        if name.endswith(".zip"):
            suffix = ".zip"
        elif name.endswith(".json"):
            suffix = ".json"
        else:
            return Response(
                {"detail": "Нужен файл .zip или .json."}, status=400
            )
        dry_run = str(request.data.get("dry_run", "")).lower() in (
            "1",
            "true",
            "yes",
            "on",
        )
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(
                suffix=suffix, delete=False
            ) as tmp:
                for chunk in upload.chunks():
                    tmp.write(chunk)
                tmp_path = Path(tmp.name)
            payload = import_archive_file(course, tmp_path, dry_run=dry_run)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        finally:
            if tmp_path is not None:
                tmp_path.unlink(missing_ok=True)
        return Response(payload)


class CourseTaskAssignView(APIView):
    """Задать одну карточку нескольким отмеченным ученикам."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def post(self, request, course_public_id):
        course, missing = _course_or_response(course_public_id)
        if missing:
            return missing
        denied = _guard_course(request.user, course)
        if denied:
            return denied
        item_id = request.data.get("item_public_id")
        try:
            item = live_archive_items(course).get(public_id=item_id)
        except (
            TaskArchiveItem.DoesNotExist,
            ValidationError,
            ValueError,
            TypeError,
        ):
            return Response({"detail": "Карточка не найдена."}, status=404)
        try:
            rows = assign_item(
                course=course,
                item=item,
                actor=request.user,
                student_public_ids=request.data.get("student_public_ids"),
            )
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(
            {
                "created": len(rows),
                "assignments": [assignment_payload(row) for row in rows],
            },
            status=201,
        )


class GivenTasksView(APIView):
    """Список «Мне задали» для текущего ученика."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = StudentTaskAssignment.objects.filter(
            student=request.user
        ).select_related("item", "course")
        course_id = request.query_params.get("course")
        if course_id:
            qs = qs.filter(course__public_id=course_id)
        return Response([assignment_payload(row) for row in qs])


class GivenTaskDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, public_id):
        row = _own_assignment(request.user, public_id)
        if row is None:
            return Response({"detail": "Задание не найдено."}, status=404)
        return Response(assignment_payload(row, request=request))


class GivenTaskSubmitView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, public_id):
        row = _own_assignment(request.user, public_id)
        if row is None:
            return Response({"detail": "Задание не найдено."}, status=404)
        try:
            row = submit_assignment(row, request.data.get("answer"))
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(assignment_payload(row, request=request))


def _own_assignment(user, public_id):
    try:
        return StudentTaskAssignment.objects.select_related(
            "item", "course"
        ).get(student=user, public_id=public_id)
    except (
        StudentTaskAssignment.DoesNotExist,
        ValidationError,
        ValueError,
        TypeError,
    ):
        return None
