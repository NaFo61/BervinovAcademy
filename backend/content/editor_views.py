from pathlib import Path
import tempfile

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Max, ProtectedError
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from fixture.content_pack import (
    ContentPackError,
    import_content_pack,
    import_result_to_dict,
    inspect_content_pack,
    preview_result_to_dict,
)
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from unidecode import unidecode

from content.attachments import (
    KIND_FK,
    bind_parent,
    serialize_attachment,
    validate_upload,
)
from content.container_lessons import move_lesson_order
from content.editor_registry import (
    LESSON_KINDS,
    build_course_editor_outline,
    course_for_lesson,
    create_lesson_in_module,
    get_lesson,
    user_can_edit_course,
)
from content.editor_serializers import EDITOR_SERIALIZERS
from content.models import Course, Exam, LessonAttachment, Module, Technology
from mentoring.permissions import IsMentorOrAdmin


def _editor_context(request):
    return {"request": request}


def _check_course_access(request, course: Course):
    if not user_can_edit_course(request.user, course):
        return Response(
            {"detail": "Нет доступа к редактированию курса."}, status=403
        )
    return None


def _check_lesson_access(request, instance):
    course = course_for_lesson(instance)
    if not course:
        return Response({"detail": "Урок не привязан к курсу."}, status=400)
    return _check_course_access(request, course)


def _order_index_from_data(data):
    """Номер порядка из запроса. ``(None, None)``, если поля нет."""
    if "order_index" not in data:
        return None, None
    raw = data.get("order_index")
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None, Response(
            {"order_index": "Укажите номер."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if value < 1:
        return None, Response(
            {"order_index": "Номер начинается с 1."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return value, None


def _move_module_order(module: Module, new_index: int) -> None:
    """Поставить модуль на ``new_index`` и сдвинуть соседей курса.

    Пара ``(курс, номер)`` уникальна, поэтому сдвиг идёт с свободного
    края, по одной записи.
    """
    old = int(module.order_index or 1)
    target = max(1, int(new_index))
    siblings = Module.objects.filter(course_id=module.course_id)
    maximum = siblings.aggregate(m=Max("order_index"))["m"] or old
    if target > maximum:
        target = maximum
    if target == old:
        return
    with transaction.atomic():
        module.order_index = maximum + 1
        module.save(update_fields=["order_index"])
        if target < old:
            rows = siblings.filter(
                order_index__gte=target,
                order_index__lt=old,
            ).order_by("-order_index")
            for row in list(rows):
                row.order_index += 1
                row.save(update_fields=["order_index"])
        else:
            rows = siblings.filter(
                order_index__gt=old,
                order_index__lte=target,
            ).order_by("order_index")
            for row in list(rows):
                row.order_index -= 1
                row.save(update_fields=["order_index"])
        module.order_index = target
        module.save(update_fields=["order_index"])


def _unique_slug(title: str) -> str:
    base = slugify(unidecode(title)) or "course"
    slug = base
    n = 1
    while Course.objects.filter(slug=slug).exists():
        n += 1
        slug = f"{base}-{n}"
    return slug


class CourseEditorCreateView(APIView):
    """``POST /api/mentoring/editor/courses/`` — создать курс (ментор = автор)."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def post(self, request):
        title = (request.data.get("title") or "").strip()
        if not title:
            return Response({"title": "Укажите название."}, status=400)
        description = (request.data.get("description") or "").strip()
        course = Course.objects.create(
            title=title,
            description=description or title,
            slug=_unique_slug(title),
            is_active=True,
            mentor=request.user,
        )
        tech_ids = request.data.get("technology_public_ids") or []
        if isinstance(tech_ids, list) and tech_ids:
            techs = Technology.objects.filter(public_id__in=tech_ids)
            course.technology.set(techs)
        return Response(
            build_course_editor_outline(course),
            status=status.HTTP_201_CREATED,
        )


class CourseEditorOutlineView(APIView):
    """``GET/PATCH /api/mentoring/editor/courses/{course_public_id}/``."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def get(self, request, course_public_id):
        course = get_object_or_404(Course, public_id=course_public_id)
        denied = _check_course_access(request, course)
        if denied:
            return denied
        return Response(build_course_editor_outline(course))

    def patch(self, request, course_public_id):
        course = get_object_or_404(Course, public_id=course_public_id)
        denied = _check_course_access(request, course)
        if denied:
            return denied
        if "title" in request.data:
            title = (request.data.get("title") or "").strip()
            if title:
                course.title = title
        if "description" in request.data:
            course.description = request.data.get("description") or ""
        if "assistant_prompt" in request.data:
            course.assistant_prompt = (
                request.data.get("assistant_prompt") or ""
            )
        if "is_active" in request.data:
            course.is_active = bool(request.data.get("is_active"))
        course.save()
        return Response(build_course_editor_outline(course))


class ModuleEditorCreateView(APIView):
    """``POST /api/mentoring/editor/courses/{course_public_id}/modules/``"""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def post(self, request, course_public_id):
        course = get_object_or_404(Course, public_id=course_public_id)
        denied = _check_course_access(request, course)
        if denied:
            return denied
        title = (request.data.get("title") or "").strip() or "Новый модуль"
        description = (request.data.get("description") or "").strip()
        module = Module.objects.create(
            course=course,
            title=title,
            description=description,
            is_active=True,
        )
        return Response(
            {
                "public_id": str(module.public_id),
                "title": module.title,
                "description": module.description,
                "assistant_prompt": module.assistant_prompt or "",
                "order_index": module.order_index,
                "is_active": module.is_active,
                "lessons": [],
            },
            status=status.HTTP_201_CREATED,
        )


class ModuleEditorDetailView(APIView):
    """``PATCH/DELETE /api/mentoring/editor/modules/{module_public_id}/``"""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def patch(self, request, module_public_id):
        module = get_object_or_404(
            Module.objects.select_related("course"),
            public_id=module_public_id,
        )
        denied = _check_course_access(request, module.course)
        if denied:
            return denied
        new_order, error = _order_index_from_data(request.data)
        if error:
            return error
        if "title" in request.data:
            title = (request.data.get("title") or "").strip()
            if title:
                module.title = title
        if "description" in request.data:
            module.description = request.data.get("description") or ""
        if "assistant_prompt" in request.data:
            module.assistant_prompt = (
                request.data.get("assistant_prompt") or ""
            )
        if "is_active" in request.data:
            module.is_active = bool(request.data.get("is_active"))
        module.save()
        if new_order is not None:
            _move_module_order(module, new_order)
            module.refresh_from_db()
        return Response(
            {
                "public_id": str(module.public_id),
                "title": module.title,
                "description": module.description,
                "assistant_prompt": module.assistant_prompt or "",
                "order_index": module.order_index,
                "is_active": module.is_active,
            }
        )

    def delete(self, request, module_public_id):
        module = get_object_or_404(
            Module.objects.select_related("course"),
            public_id=module_public_id,
        )
        denied = _check_course_access(request, module.course)
        if denied:
            return denied
        permanent = request.query_params.get("permanent") in (
            "1",
            "true",
            "yes",
        )
        if permanent:
            try:
                module.delete()
            except ProtectedError:
                return Response(
                    {
                        "detail": (
                            "Этот модуль связан с другими данными. "
                            "Его можно только скрыть."
                        )
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            return Response(status=status.HTTP_204_NO_CONTENT)
        module.is_active = False
        module.save(update_fields=["is_active"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExamEditorCreateView(APIView):
    """``POST /api/mentoring/editor/courses/{course_public_id}/exams/``"""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def post(self, request, course_public_id):
        course = get_object_or_404(Course, public_id=course_public_id)
        denied = _check_course_access(request, course)
        if denied:
            return denied
        title = (request.data.get("title") or "").strip() or "Контрольная"
        duration = request.data.get("duration_minutes", 45)
        try:
            duration = max(1, int(duration))
        except (TypeError, ValueError):
            duration = 45
        exam = Exam.objects.create(
            course=course,
            title=title,
            description=(request.data.get("description") or "").strip(),
            duration_minutes=duration,
            is_active=True,
            mentor_unlock_required=bool(
                request.data.get("mentor_unlock_required", False)
            ),
        )
        return Response(
            {
                "public_id": str(exam.public_id),
                "title": exam.title,
                "order_index": exam.order_index,
                "duration_minutes": exam.duration_minutes,
            },
            status=status.HTTP_201_CREATED,
        )


class TechnologyListEditorView(APIView):
    """``GET /api/mentoring/editor/technologies/`` — справочник для создания курса."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def get(self, request):
        rows = [
            {"public_id": str(t.public_id), "name": t.name}
            for t in Technology.objects.order_by("name")
        ]
        return Response(rows)


class LessonEditorView(APIView):
    """
    ``GET/PATCH/DELETE /api/mentoring/editor/lessons/{kind}/{public_id}/``

    PATCH поддерживает multipart для ``video_file``.
    """

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request, kind, public_id):
        if kind not in LESSON_KINDS:
            return Response({"detail": "Неизвестный тип урока."}, status=400)
        instance = get_lesson(kind, public_id)
        denied = _check_lesson_access(request, instance)
        if denied:
            return denied
        ser_cls = EDITOR_SERIALIZERS[kind]
        if kind in ("radio", "checkbox"):
            instance = (
                type(instance)
                .objects.prefetch_related("answers")
                .get(pk=instance.pk)
            )
        elif kind == "coding":
            instance = (
                type(instance)
                .objects.prefetch_related("test_cases")
                .get(pk=instance.pk)
            )
        return Response(
            ser_cls(instance, context=_editor_context(request)).data
        )

    def patch(self, request, kind, public_id):
        if kind not in LESSON_KINDS:
            return Response({"detail": "Неизвестный тип урока."}, status=400)
        instance = get_lesson(kind, public_id)
        denied = _check_lesson_access(request, instance)
        if denied:
            return denied

        data = request.data.copy()
        new_order, error = _order_index_from_data(data)
        if error:
            return error
        if "order_index" in data:
            del data["order_index"]
        if "answer_options" in data and isinstance(
            data["answer_options"], str
        ):
            import json

            try:
                data["answer_options"] = json.loads(data["answer_options"])
            except json.JSONDecodeError:
                return Response(
                    {"answer_options": "Некорректный JSON."}, status=400
                )
        if "test_cases" in data and isinstance(data["test_cases"], str):
            import json

            try:
                data["test_cases"] = json.loads(data["test_cases"])
            except json.JSONDecodeError:
                return Response(
                    {"test_cases": "Некорректный JSON."}, status=400
                )
        if "blocks" in data and isinstance(data["blocks"], str):
            import json

            try:
                data["blocks"] = json.loads(data["blocks"])
            except json.JSONDecodeError:
                return Response({"blocks": "Некорректный JSON."}, status=400)

        ser_cls = EDITOR_SERIALIZERS[kind]
        if kind in ("radio", "checkbox"):
            instance = (
                type(instance)
                .objects.prefetch_related("answers")
                .get(pk=instance.pk)
            )
        elif kind == "coding":
            instance = (
                type(instance)
                .objects.prefetch_related("test_cases")
                .get(pk=instance.pk)
            )

        serializer = ser_cls(
            instance,
            data=data,
            partial=True,
            context=_editor_context(request),
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        if new_order is not None:
            move_lesson_order(serializer.instance, new_order)
        return Response(
            ser_cls(
                serializer.instance,
                context=_editor_context(request),
            ).data
        )

    def delete(self, request, kind, public_id):
        if kind not in LESSON_KINDS:
            return Response({"detail": "Неизвестный тип урока."}, status=400)
        instance = get_lesson(kind, public_id)
        denied = _check_lesson_access(request, instance)
        if denied:
            return denied
        permanent = request.query_params.get("permanent") in (
            "1",
            "true",
            "yes",
        )
        if permanent:
            try:
                instance.delete()
            except ProtectedError:
                return Response(
                    {
                        "detail": (
                            "Этот урок связан с другими данными. "
                            "Его можно только скрыть."
                        )
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            return Response(status=status.HTTP_204_NO_CONTENT)
        instance.is_active = False
        instance.save(update_fields=["is_active"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class LessonEditorCreateView(APIView):
    """``POST /api/mentoring/editor/modules/{module_public_id}/lessons/``"""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def post(self, request, module_public_id):
        module = get_object_or_404(
            Module.objects.select_related("course"),
            public_id=module_public_id,
        )
        denied = _check_course_access(request, module.course)
        if denied:
            return denied

        kind = (request.data.get("kind") or "").strip()
        title = (request.data.get("title") or "").strip() or "Новый урок"
        if kind not in LESSON_KINDS:
            return Response(
                {
                    "kind": "Укажите theory, radio, checkbox, short_answer или coding."
                },
                status=400,
            )

        instance = create_lesson_in_module(module, kind, title=title)
        if kind in ("radio", "checkbox"):
            instance = (
                type(instance)
                .objects.prefetch_related("answers")
                .get(pk=instance.pk)
            )
        elif kind == "coding":
            instance = (
                type(instance)
                .objects.prefetch_related("test_cases")
                .get(pk=instance.pk)
            )
        ser_cls = EDITOR_SERIALIZERS[kind]
        return Response(
            ser_cls(instance, context=_editor_context(request)).data,
            status=status.HTTP_201_CREATED,
        )


class LessonAttachmentCreateView(APIView):
    """``POST …/lessons/{kind}/{id}/attachments/`` — файл к заданию."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, kind, public_id):
        if kind not in LESSON_KINDS:
            return Response({"detail": "Неизвестный тип урока."}, status=400)
        instance = get_lesson(kind, public_id)
        denied = _check_lesson_access(request, instance)
        if denied:
            return denied
        upload = request.FILES.get("file")
        try:
            validate_upload(upload)
        except DjangoValidationError as exc:
            payload = getattr(exc, "message_dict", None)
            if not payload:
                payload = {"detail": list(exc.messages)}
            return Response(payload, status=400)
        name = Path(getattr(upload, "name", "") or "file").name[:255]
        attachment = LessonAttachment(
            original_name=name,
            content_type=(getattr(upload, "content_type", None) or "")[:128],
            size=int(getattr(upload, "size", 0) or 0),
            uploaded_by=request.user,
        )
        bind_parent(attachment=attachment, kind=kind, lesson=instance)
        attachment.file = upload
        attachment.save()
        return Response(
            serialize_attachment(attachment, request),
            status=status.HTTP_201_CREATED,
        )


class LessonAttachmentDeleteView(APIView):
    """``DELETE …/attachments/{attachment_id}/``"""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def delete(self, request, kind, public_id, attachment_id):
        if kind not in LESSON_KINDS:
            return Response({"detail": "Неизвестный тип урока."}, status=400)
        instance = get_lesson(kind, public_id)
        denied = _check_lesson_access(request, instance)
        if denied:
            return denied
        attachment = get_object_or_404(
            LessonAttachment, public_id=attachment_id
        )
        fk = KIND_FK[kind]
        if getattr(attachment, f"{fk}_id") != instance.pk:
            return Response(
                {"detail": "Файл не относится к этому уроку."},
                status=404,
            )
        attachment_public_id = attachment.public_id
        if attachment.file:
            attachment.file.delete(save=False)
        attachment.delete()
        if kind == "theory":
            from content.theory_blocks import prune_image_blocks

            prune_image_blocks(instance, attachment_public_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class CourseContentPackImportView(APIView):
    """``POST /api/mentoring/editor/courses/{course_public_id}/import-pack/``."""

    permission_classes = [IsAuthenticated, IsMentorOrAdmin]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, course_public_id):
        course = get_object_or_404(Course, public_id=course_public_id)
        denied = _check_course_access(request, course)
        if denied:
            return denied

        upload = request.FILES.get("archive")
        if not upload:
            return Response(
                {
                    "detail": "Выберите ZIP-архив с manifest.json и questions.json."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not str(upload.name or "").lower().endswith(".zip"):
            return Response(
                {"detail": "Нужен файл с расширением .zip."},
                status=status.HTTP_400_BAD_REQUEST,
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
                suffix=".zip", delete=False
            ) as tmp:
                for chunk in upload.chunks():
                    tmp.write(chunk)
                tmp_path = Path(tmp.name)

            preview = inspect_content_pack(archive=tmp_path)
            if preview.course_slug != course.slug:
                return Response(
                    {
                        "detail": (
                            f"В manifest указан курс «{preview.course_slug}», "
                            f"а вы импортируете в «{course.slug}». "
                            "Проверьте course_slug в manifest.json."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            result = import_content_pack(archive=tmp_path, dry_run=dry_run)
            if dry_run:
                payload = preview_result_to_dict(preview, dry_run=result)
                payload["message"] = (
                    f"Проверка пройдена: будет создано {result.stats.created}, "
                    f"обновлено {result.stats.updated}."
                )
            else:
                payload = import_result_to_dict(result)
            return Response(payload)
        except ContentPackError as exc:
            return Response(
                {"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST
            )
        finally:
            if tmp_path is not None:
                tmp_path.unlink(missing_ok=True)
