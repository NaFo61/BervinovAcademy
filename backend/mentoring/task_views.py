"""Архив заданий и список «Мне задали»."""

from django.core.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from content.editor_registry import user_can_edit_course
from content.models import Course, StudentTaskAssignment, TaskArchiveItem
from content.task_archive import (
    TaskArchiveError,
    assign_item,
    assignment_payload,
    create_archive_item,
    ensure_course_archive,
    item_payload,
    submit_assignment,
    update_archive_item,
)
from mentoring.permissions import IsMentorOrAdmin


def _course_or_response(public_id):
    try:
        return Course.objects.get(public_id=public_id, is_active=True), None
    except Course.DoesNotExist:
        return None, Response({"detail": "Курс не найден."}, status=404)


def _guard_course(user, course):
    if user_can_edit_course(user, course):
        return None
    return Response({"detail": "Нет доступа к курсу."}, status=403)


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
        items = course.task_archive_items.all()
        return Response([item_payload(item) for item in items])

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
        return Response(item_payload(item), status=201)


class CourseTaskArchiveItemView(APIView):
    permission_classes = [IsAuthenticated, IsMentorOrAdmin]

    def patch(self, request, course_public_id, item_public_id):
        course, missing = _course_or_response(course_public_id)
        if missing:
            return missing
        denied = _guard_course(request.user, course)
        if denied:
            return denied
        try:
            item = course.task_archive_items.get(public_id=item_public_id)
        except TaskArchiveItem.DoesNotExist:
            return Response({"detail": "Карточка не найдена."}, status=404)
        try:
            item = update_archive_item(item, request.data)
        except TaskArchiveError as exc:
            return Response({"detail": exc.message}, status=exc.status)
        return Response(item_payload(item))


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
            item = course.task_archive_items.get(public_id=item_id)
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
        return Response(assignment_payload(row))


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
        return Response(assignment_payload(row))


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
