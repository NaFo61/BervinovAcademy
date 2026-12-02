"""Полка заданий курса и выдача нескольким ученикам."""

from __future__ import annotations

import html
import re

from django.db import models, transaction
from django.utils import timezone

from communication.models import UserNotification
from content.models import (
    CodingChallenge,
    Course,
    LessonCheckBoxQuestion,
    LessonRadioQuestion,
    LessonShortAnswer,
    LessonTheory,
    StudentTaskAssignment,
    TaskArchiveItem,
)
from education.models import Enrollment

_UNIT = re.compile(r"^(\d+)\.(\d+)\s*(.*)$", re.DOTALL)
_THEORY_PREFIX = re.compile(r"^Теория\.?\s*", re.IGNORECASE)
_MODULE_NUMBER = re.compile(
    r"(?:Задание\s+|^)(\d+)",
    re.IGNORECASE,
)


class TaskArchiveError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def shelf_label(task_number, prototype_name: str) -> str:
    return f"{int(task_number)} задание {prototype_name}"


def _prototype_name(raw: str) -> str:
    text = _THEORY_PREFIX.sub("", (raw or "").strip()).strip()
    if "зеркал" in text.casefold():
        return "зеркалка"
    return (text or "задание")[:80]


def _module_number(module) -> int | None:
    if module is None:
        return None
    match = _MODULE_NUMBER.search(module.title or "")
    if not match:
        return None
    return int(match.group(1))


def _course_filter(course: Course):
    return (
        models.Q(module__course=course)
        | models.Q(exam__course=course)
        | models.Q(course=course)
    )


def _looks_like_html(text: str) -> bool:
    return "<" in text and ">" in text


def _with_options(question: str, options: list[str]) -> str:
    question = (question or "").strip()
    if not options:
        return question
    if _looks_like_html(question):
        items = "".join(
            f"<li>{html.escape(option)}</li>" for option in options
        )
        return f"{question}<p>Варианты:</p><ul>{items}</ul>"
    lines = [question, "", "Варианты:"]
    lines.extend(f"— {option}" for option in options)
    return "\n".join(lines).strip()


def _option_rows(question) -> tuple[list[str], str]:
    options = []
    correct = []
    for answer in question.answers.all():
        options.append(answer.text)
        if answer.is_correct:
            correct.append(answer.text)
    return options, "; ".join(correct)


def _card_from_lesson(lesson, kind: str, theory_map: dict, module):
    title = (lesson.title or "").strip()
    match = _UNIT.match(title)
    if match:
        number = int(match.group(1))
        prefix = f"{match.group(1)}.{match.group(2)}"
        prototype = theory_map.get(prefix) or prefix
        short = (match.group(3) or "").strip() or title
    else:
        number = _module_number(module) or 1
        prototype = _prototype_name(getattr(module, "title", "") or "")
        short = title or "Задание"
    if kind == "short_answer":
        body = (lesson.question_text or "").strip()
        answer_key = lesson.correct_answer or ""
    elif kind in ("radio", "checkbox"):
        options, answer_key = _option_rows(lesson)
        body = _with_options(lesson.question_text or "", options)
    else:
        parts = [
            (lesson.description or "").strip(),
            (lesson.instructions or "").strip(),
        ]
        body = "\n\n".join(part for part in parts if part)
        answer_key = ""
    return {
        "task_number": number,
        "prototype_name": prototype[:80],
        "short_title": short[:200],
        "body": body,
        "answer_key": answer_key,
        "order_index": lesson.order_index or 1,
        "source_kind": kind,
        "source_public_id": lesson.public_id,
    }


def _theory_map(course: Course) -> dict[str, str]:
    mapping = {}
    theories = LessonTheory.objects.filter(
        _course_filter(course), is_active=True
    )
    for theory in theories:
        match = _UNIT.match((theory.title or "").strip())
        if not match:
            continue
        prefix = f"{match.group(1)}.{match.group(2)}"
        mapping[prefix] = _prototype_name(match.group(3))
    return mapping


def _practice_rows(course: Course):
    theory_map = _theory_map(course)
    specs = (
        ("short_answer", LessonShortAnswer, None),
        ("radio", LessonRadioQuestion, "answers"),
        ("checkbox", LessonCheckBoxQuestion, "answers"),
        ("coding", CodingChallenge, None),
    )
    rows = []
    for kind, model, prefetch in specs:
        qs = model.objects.filter(
            _course_filter(course), is_active=True
        ).select_related("module")
        if prefetch:
            qs = qs.prefetch_related(prefetch)
        for lesson in qs.order_by("order_index", "id"):
            rows.append(
                _card_from_lesson(lesson, kind, theory_map, lesson.module)
            )
    return rows


@transaction.atomic
def ensure_course_archive(course: Course) -> int:
    """Добавить в архив задания курса, которых там ещё нет.

    Правки преподавателя не затираются.
    """
    created = 0
    for row in _practice_rows(course):
        _, was_created = TaskArchiveItem.objects.get_or_create(
            course=course,
            source_kind=row["source_kind"],
            source_public_id=row["source_public_id"],
            defaults={
                "task_number": row["task_number"],
                "prototype_name": row["prototype_name"],
                "short_title": row["short_title"],
                "body": row["body"],
                "answer_key": row["answer_key"],
                "order_index": row["order_index"],
            },
        )
        if was_created:
            created += 1
    return created


def item_payload(item: TaskArchiveItem, *, with_key: bool = True) -> dict:
    data = {
        "public_id": str(item.public_id),
        "task_number": item.task_number,
        "prototype_name": item.prototype_name,
        "shelf_label": shelf_label(item.task_number, item.prototype_name),
        "short_title": item.short_title,
        "body": item.body,
        "order_index": item.order_index,
    }
    if with_key:
        data["answer_key"] = item.answer_key
    return data


def _snapshot(item: TaskArchiveItem) -> dict:
    return {
        "task_number": item.task_number,
        "prototype_name": item.prototype_name,
        "short_title": item.short_title,
        "body": item.body,
    }


def assignment_payload(row: StudentTaskAssignment) -> dict:
    if row.status == StudentTaskAssignment.Status.SUBMITTED and isinstance(
        row.snapshot, dict
    ):
        source = row.snapshot
    else:
        source = _snapshot(row.item)
    number = source.get("task_number") or row.item.task_number
    prototype = source.get("prototype_name") or row.item.prototype_name
    return {
        "public_id": str(row.public_id),
        "status": row.status,
        "course_public_id": str(row.course.public_id),
        "task_number": number,
        "prototype_name": prototype,
        "shelf_label": shelf_label(number, prototype),
        "short_title": source.get("short_title") or row.item.short_title,
        "body": source.get("body") or "",
        "answer": row.answer,
        "submitted_at": row.submitted_at,
        "created_at": row.created_at,
    }


def _clean_text(value, field: str, limit: int) -> str:
    text = str(value or "").strip()
    if not text:
        raise TaskArchiveError(f"Заполните поле «{field}».")
    return text[:limit]


def create_archive_item(course: Course, payload: dict) -> TaskArchiveItem:
    try:
        number = int(payload.get("task_number"))
    except (TypeError, ValueError):
        raise TaskArchiveError("Укажите номер задания.") from None
    if number < 1:
        raise TaskArchiveError("Номер задания начинается с 1.")
    item = TaskArchiveItem(
        course=course,
        task_number=number,
        prototype_name=_clean_text(
            payload.get("prototype_name"), "Прототип", 80
        ),
        short_title=_clean_text(
            payload.get("short_title"), "Короткое название", 200
        ),
        body=str(payload.get("body") or ""),
        answer_key=str(payload.get("answer_key") or ""),
    )
    item.save()
    return item


def update_archive_item(
    item: TaskArchiveItem, payload: dict
) -> TaskArchiveItem:
    if "task_number" in payload:
        try:
            number = int(payload.get("task_number"))
        except (TypeError, ValueError):
            raise TaskArchiveError("Укажите номер задания.") from None
        if number < 1:
            raise TaskArchiveError("Номер задания начинается с 1.")
        item.task_number = number
    if "prototype_name" in payload:
        item.prototype_name = _clean_text(
            payload.get("prototype_name"), "Прототип", 80
        )
    if "short_title" in payload:
        item.short_title = _clean_text(
            payload.get("short_title"), "Короткое название", 200
        )
    if "body" in payload:
        item.body = str(payload.get("body") or "")
    if "answer_key" in payload:
        item.answer_key = str(payload.get("answer_key") or "")
    item.save()
    return item


def _selected_ids(raw_ids) -> list[str]:
    if not isinstance(raw_ids, list):
        raise TaskArchiveError("Отметьте учеников.")
    chosen = []
    seen = set()
    for raw in raw_ids:
        text = str(raw or "").strip()
        if text and text not in seen:
            seen.add(text)
            chosen.append(text)
    if len(chosen) < 2:
        raise TaskArchiveError("Отметьте нескольких учеников, не одного.")
    return chosen


def _enrolled_users(course: Course) -> dict:
    rows = Enrollment.objects.filter(course=course).select_related("user")
    return {str(row.user.public_id): row.user for row in rows}


def assign_item(
    *,
    course: Course,
    item: TaskArchiveItem,
    actor,
    student_public_ids,
) -> list[StudentTaskAssignment]:
    chosen = _selected_ids(student_public_ids)
    enrolled = _enrolled_users(course)
    if not enrolled:
        raise TaskArchiveError("На курсе пока нет учеников.")
    unknown = [item_id for item_id in chosen if item_id not in enrolled]
    if unknown:
        raise TaskArchiveError("В списке есть человек не с этого курса.")
    if len(enrolled) > 2 and len(chosen) >= len(enrolled):
        raise TaskArchiveError(
            "Весь курс разом не задаём. Снимите лишнюю галочку."
        )
    created = []
    label = shelf_label(item.task_number, item.prototype_name)
    for public_id in chosen:
        student = enrolled[public_id]
        row = StudentTaskAssignment.objects.create(
            item=item,
            course=course,
            student=student,
            assigned_by=actor,
        )
        UserNotification.objects.create(
            user=student,
            kind=UserNotification.Kind.TASK_ASSIGNED,
            title="Вам задали задание",
            body=f"{label}. {item.short_title}",
            action_path=(
                f"/learn?course={course.public_id}&given={row.public_id}"
            ),
        )
        created.append(row)
    return created


@transaction.atomic
def submit_assignment(row: StudentTaskAssignment, answer: str):
    if row.status == StudentTaskAssignment.Status.SUBMITTED:
        raise TaskArchiveError("Ответ уже сдан.")
    text = str(answer or "").strip()
    if not text:
        raise TaskArchiveError("Напишите ответ.")
    row.answer = text
    row.snapshot = _snapshot(row.item)
    row.status = StudentTaskAssignment.Status.SUBMITTED
    row.submitted_at = timezone.now()
    row.save(
        update_fields=[
            "answer",
            "snapshot",
            "status",
            "submitted_at",
        ]
    )
    return row
