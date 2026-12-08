"""Полка заданий курса и выдача нескольким ученикам."""

from __future__ import annotations

import html
import re

from common.html_sanitize import sanitize_html
from django.db import IntegrityError, models, transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError as DrfValidationError

from communication.models import UserNotification
from content.attachments import serialize_attachment
from content.ege_prototypes import (
    ensure_ege_prototypes,
    resolve_ege_prototype,
)
from content.models import (
    CodingChallenge,
    Course,
    EgeInformaticsPrototype,
    LessonAttachment,
    LessonCheckBoxQuestion,
    LessonRadioQuestion,
    LessonShortAnswer,
    LessonTheory,
    Module,
    StudentTaskAssignment,
    TaskArchiveItem,
)
from content.short_answer import answers_match
from content.solution_access import SOLUTION_FAIL_THRESHOLD
from content.theory_blocks import (
    blocks_from_html,
    normalize_owned_blocks,
    serialize_block_list,
)
from education.models import Enrollment

_UNIT = re.compile(r"^(\d+)\.(\d+)\s*(.*)$", re.DOTALL)
_THEORY_PREFIX = re.compile(r"^Теория\.?\s*", re.IGNORECASE)
_MODULE_NUMBER = re.compile(
    r"(?:Задание\s+|^)(\d+)",
    re.IGNORECASE,
)

EGE_FOCUS_NUMBERS = (1, 2, 3, 5, 7)
DEFAULT_ARCHIVE_PAGE_SIZE = 25


class TaskArchiveError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def shelf_label(task_number, prototype_name: str) -> str:
    return f"{int(task_number)} задание {prototype_name}"


def ege_group_of(task_number) -> str:
    try:
        number = int(task_number)
    except (TypeError, ValueError):
        return "other"
    if number in EGE_FOCUS_NUMBERS:
        return str(number)
    return "other"


def empty_ege_group_counts() -> dict:
    counts = {str(number): 0 for number in EGE_FOCUS_NUMBERS}
    counts["other"] = 0
    return counts


def count_ege_groups(queryset) -> dict:
    counts = empty_ege_group_counts()
    for number in queryset.values_list("task_number", flat=True):
        counts[ege_group_of(number)] += 1
    return counts


def filter_ege_group(queryset, group: str):
    key = str(group or "").strip()
    if key == "other":
        return queryset.exclude(task_number__in=EGE_FOCUS_NUMBERS)
    if key in {str(number) for number in EGE_FOCUS_NUMBERS}:
        return queryset.filter(task_number=int(key))
    return queryset


def _prototype_name(raw: str) -> str:
    text = _THEORY_PREFIX.sub("", (raw or "").strip()).strip()
    return (text or "задание")[:80]


def _task_number(raw) -> int:
    try:
        number = int(raw)
    except (TypeError, ValueError):
        raise TaskArchiveError("Укажите номер задания.") from None
    if number < 1:
        raise TaskArchiveError("Номер задания начинается с 1.")
    return number


def _bind_prototype(item, payload, *, creating: bool) -> None:
    """Привязать карточку к одному прототипу ЕГЭ, без новой подписи."""
    touches = creating or any(
        key in payload
        for key in ("task_number", "prototype_code", "prototype_name")
    )
    if not touches:
        return
    number = item.task_number
    if creating or "task_number" in payload:
        number = _task_number(payload.get("task_number"))
    code = ""
    if "prototype_code" in payload:
        code = str(payload.get("prototype_code") or "").strip()
    if code:
        ensure_ege_prototypes()
        row = EgeInformaticsPrototype.objects.filter(code=code).first()
        if row is None:
            raise TaskArchiveError("Выберите прототип из списка.")
        if row.task_number != number:
            raise TaskArchiveError("Этот прототип от другого номера задания.")
    else:
        raw = (
            payload.get("prototype_name")
            if "prototype_name" in payload
            else item.prototype_name
        )
        row = resolve_ege_prototype(number, raw)
    if row is None:
        item.task_number = number
        item.prototype = None
        if creating or "prototype_name" in payload:
            item.prototype_name = _clean_text(
                payload.get("prototype_name"), "Прототип", 80
            )
        return
    item.task_number = number
    item.prototype = row
    item.prototype_name = row.title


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


def stored_body(value) -> str:
    text = str(value or "")
    if _looks_like_html(text):
        return sanitize_html(text)
    return text


def _validation_text(exc: DrfValidationError) -> str:
    detail = exc.detail
    if isinstance(detail, dict):
        parts = []
        for value in detail.values():
            if isinstance(value, (list, tuple)) and value:
                parts.append(str(value[0]))
            else:
                parts.append(str(value))
        return " ".join(parts) or "Проверьте объяснение."
    return str(detail)


def _owned_attachments(item) -> dict:
    if not item.pk:
        return {}
    return {row.public_id: row for row in item.attachments.all()}


def _apply_explanation(item, payload: dict) -> None:
    if (
        "explanation_blocks" not in payload
        and "explanation_html" not in payload
    ):
        return
    try:
        if "explanation_blocks" in payload:
            item.explanation_blocks = normalize_owned_blocks(
                payload.get("explanation_blocks"),
                _owned_attachments(item),
                missing_image=("Блок {index}: картинка не из этого задания."),
            )
        else:
            item.explanation_blocks = blocks_from_html(
                payload.get("explanation_html")
            )
    except DrfValidationError as exc:
        raise TaskArchiveError(_validation_text(exc)) from exc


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
    known = resolve_ege_prototype(number, prototype, lesson_title=title)
    if known is not None:
        number = known.task_number
        prototype = known.title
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
        "prototype": known,
        "short_title": short[:200],
        "body": body,
        "answer_key": answer_key,
        "solution_text": lesson.solution_text or "",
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
        if kind == "short_answer":
            qs = qs.filter(archive_task__isnull=True)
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
                "prototype": row.get("prototype"),
                "prototype_name": row["prototype_name"],
                "short_title": row["short_title"],
                "body": row["body"],
                "answer_key": row["answer_key"],
                "solution_text": row["solution_text"],
                "order_index": row["order_index"],
            },
        )
        if was_created:
            created += 1
    return created


def archive_attachments(item):
    source_field = {
        "short_answer": "short_answer",
        "radio": "radio",
        "checkbox": "checkbox",
        "coding": "coding",
    }.get(item.source_kind)
    rows = item.attachments.all()
    if source_field and item.source_public_id:
        source_rows = LessonAttachment.objects.filter(
            **{f"{source_field}__public_id": item.source_public_id}
        )
        return [*rows, *source_rows]
    return list(rows)


def item_payload(item: TaskArchiveItem, *, request=None) -> dict:
    title = item.prototype_name
    code = ""
    if item.prototype_id:
        title = item.prototype.title
        code = item.prototype.code
    data = {
        "public_id": str(item.public_id),
        "task_number": item.task_number,
        "prototype_code": code,
        "prototype_title": title,
        "prototype_name": title,
        "shelf_label": shelf_label(item.task_number, title),
        "short_title": item.short_title,
        "body": item.body,
        "kege_number": item.kege_number,
        "order_index": item.order_index,
        "source_kind": item.source_kind,
    }
    data["answer_key"] = item.answer_key
    data["solution_text"] = item.solution_text
    data["explanation_blocks"] = serialize_block_list(
        item.explanation_blocks,
        item.attachments.all() if request is not None else [],
        request,
    )
    if request is not None:
        data["attachments"] = [
            {
                **serialize_attachment(row, request),
                "can_remove": bool(row.archive_task_id),
            }
            for row in archive_attachments(item)
        ]
    return data


def _snapshot(item: TaskArchiveItem) -> dict:
    return {
        "task_number": item.task_number,
        "prototype_name": item.prototype_name,
        "short_title": item.short_title,
        "body": item.body,
    }


def assignment_payload(row: StudentTaskAssignment, *, request=None) -> dict:
    if row.status == StudentTaskAssignment.Status.SUBMITTED and isinstance(
        row.snapshot, dict
    ):
        source = row.snapshot
    else:
        source = _snapshot(row.item)
    number = source.get("task_number") or row.item.task_number
    prototype = source.get("prototype_name") or row.item.prototype_name
    data = {
        "public_id": str(row.public_id),
        "status": row.status,
        "course_public_id": str(row.course.public_id),
        "task_number": number,
        "prototype_name": prototype,
        "shelf_label": shelf_label(number, prototype),
        "short_title": source.get("short_title") or row.item.short_title,
        "body": source.get("body") or "",
        "answer": row.answer,
        "wrong_attempts": row.wrong_attempts,
        "submitted_at": row.submitted_at,
        "created_at": row.created_at,
    }
    if request is not None:
        data["attachments"] = [
            serialize_attachment(attachment, request)
            for attachment in archive_attachments(row.item)
        ]
        if row.status == StudentTaskAssignment.Status.SUBMITTED:
            data["reference_solution"] = source.get("reference_solution")
        elif row.wrong_attempts >= SOLUTION_FAIL_THRESHOLD:
            data["reference_solution"] = _reference_solution(row.item)
    return data


def _reference_solution(item):
    if not item.answer_key and not item.solution_text:
        return None
    return {
        "answer": item.answer_key,
        "text": sanitize_html(item.solution_text),
    }


def _clean_text(value, field: str, limit: int) -> str:
    text = str(value or "").strip()
    if not text:
        raise TaskArchiveError(f"Заполните поле «{field}».")
    return text[:limit]


def _kege_number(raw):
    value = str(raw if raw is not None else "").strip()
    if not value:
        return None
    if not re.fullmatch(r"#?[0-9]{1,20}", value):
        raise TaskArchiveError("Введите номер из КЭГЭ цифрами.")
    number = value.lstrip("#").lstrip("0")
    if not number:
        raise TaskArchiveError("Номер из КЭГЭ должен быть больше нуля.")
    return number


def _save_item(item):
    try:
        with transaction.atomic():
            item.save()
    except IntegrityError:
        if (
            item.kege_number
            and TaskArchiveItem.objects.filter(kege_number=item.kege_number)
            .exclude(pk=item.pk)
            .exists()
        ):
            raise TaskArchiveError(
                f"Задание КЭГЭ №{item.kege_number} уже в архиве.", status=409
            ) from None
        raise


def live_archive_items(course: Course):
    return course.task_archive_items.filter(removed_at__isnull=True)


def hide_archive_items(qs) -> int:
    """Убрать карточки с полки. Уроки курса и выданное ДЗ не трогаем."""
    live = qs.filter(removed_at__isnull=True)
    count = live.count()
    if count:
        live.update(removed_at=timezone.now())
    return count


def archive_items_for_prototype(course: Course, prototype_code: str):
    code = str(prototype_code or "").strip()
    if not code:
        raise TaskArchiveError("Выберите прототип.")
    qs = live_archive_items(course)
    matched = qs.filter(prototype__code=code)
    if matched.exists():
        return matched
    matched = qs.filter(prototype_name=code)
    if not matched.exists():
        raise TaskArchiveError("Нет заданий этого прототипа.")
    return matched


def create_archive_item(course: Course, payload: dict) -> TaskArchiveItem:
    item = TaskArchiveItem(
        course=course,
        short_title=_clean_text(
            payload.get("short_title"), "Короткое название", 200
        ),
        body=stored_body(payload.get("body")),
        answer_key=str(payload.get("answer_key") or ""),
        kege_number=_kege_number(payload.get("kege_number")),
        solution_text=sanitize_html(str(payload.get("solution_text") or "")),
    )
    _bind_prototype(item, payload, creating=True)
    _apply_explanation(item, payload)
    _save_item(item)
    return item


def update_archive_item(
    item: TaskArchiveItem, payload: dict
) -> TaskArchiveItem:
    _bind_prototype(item, payload, creating=False)
    if "short_title" in payload:
        item.short_title = _clean_text(
            payload.get("short_title"), "Короткое название", 200
        )
    if "body" in payload:
        body = str(payload.get("body") or "")
        if not body.strip() and item.linked_lessons.exists():
            raise TaskArchiveError(
                "Заполните условие связанного задания курса."
            )
        item.body = stored_body(body)
    if "answer_key" in payload:
        answer = str(payload.get("answer_key") or "")
        if (
            not answer.strip() or len(answer) > 500
        ) and item.linked_lessons.exists():
            raise TaskArchiveError(
                "Укажите краткий ответ до 500 знаков для связанного задания."
            )
        item.answer_key = answer
    if "kege_number" in payload:
        item.kege_number = _kege_number(payload["kege_number"])
    if "solution_text" in payload:
        item.solution_text = sanitize_html(str(payload["solution_text"] or ""))
    _apply_explanation(item, payload)
    _save_item(item)
    return item


@transaction.atomic
def link_archive_item(item, module_public_id):
    if item.source_kind not in ("", "short_answer"):
        raise TaskArchiveError(
            "Связать с модулем можно задание с кратким ответом."
        )
    try:
        module = Module.objects.select_for_update().get(
            course=item.course, public_id=module_public_id, is_active=True
        )
    except (Module.DoesNotExist, ValueError, TypeError):
        raise TaskArchiveError("Модуль курса не найден.", status=404) from None
    if (
        len(item.answer_key) > 500
        or not item.answer_key.strip()
        or not item.body.strip()
    ):
        raise TaskArchiveError(
            "Чтобы перенести задание в курс, заполните условие "
            "и краткий ответ до 500 знаков."
        )
    if item.source_kind == "short_answer" and item.source_public_id:
        original = LessonShortAnswer.objects.filter(
            module=module, public_id=item.source_public_id
        ).first()
        if original and not original.archive_task_id:
            original.archive_task = item
            original.save(update_fields=["archive_task"])
            return original, False
    return LessonShortAnswer.objects.get_or_create(
        module=module, archive_task=item, defaults={"title": item.short_title}
    )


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
    if not chosen:
        raise TaskArchiveError("Отметьте хотя бы одного ученика.")
    return chosen


def _enrolled_users(course: Course) -> dict:
    rows = Enrollment.objects.filter(
        course=course, user__role="student", user__is_active=True
    ).select_related("user")
    return {str(row.user.public_id): row.user for row in rows}


@transaction.atomic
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
    row = (
        StudentTaskAssignment.objects.select_for_update()
        .select_related("item", "course")
        .get(pk=row.pk)
    )
    if row.status == StudentTaskAssignment.Status.SUBMITTED:
        raise TaskArchiveError("Ответ уже сдан.")
    text = str(answer or "").strip()
    if not text:
        raise TaskArchiveError("Напишите ответ.")
    row.answer = text
    key = row.item.answer_key
    if key.strip() and row.item.source_kind in ("", "short_answer"):
        if not answers_match(key, text):
            row.wrong_attempts += 1
            row.save(update_fields=["answer", "wrong_attempts"])
            return row
    row.snapshot = _snapshot(row.item)
    row.snapshot["reference_solution"] = _reference_solution(row.item)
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
