"""Импорт пачки заданий в архив курса, без уроков в модулях."""

from __future__ import annotations

from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import uuid
import zipfile

from common.html_sanitize import sanitize_html
from django.core.files.base import ContentFile
from django.db import transaction
from fixture.content_pack import (
    ContentPackError,
    _lesson_images,
    load_manifest,
    load_questions,
    validate_lesson_payload,
)

from content.attachments import is_image_attachment
from content.ege_prototypes import (
    archive_prototype_from_catalog,
)
from content.models import (
    EgeInformaticsPrototype,
    LessonAttachment,
    TaskArchiveItem,
)
from content.task_archive import (
    TaskArchiveError,
    _kege_number,
    _with_options,
    stored_body,
)
from content.theory_blocks import blocks_from_html

_UNIT = re.compile(r"^(\d+)\.(\d+)\s*(.*)$", re.DOTALL)
_THEORY_PREFIX = re.compile(r"^Теория\.?\s*", re.IGNORECASE)
_MAX_TASKS = 500


def import_archive_file(course, path: Path, *, dry_run: bool) -> dict:
    path = Path(path)
    suffix = path.suffix.lower()
    if suffix == ".json":
        return _import_tree(
            course, path.parent, dry_run=dry_run, json_file=path
        )
    if suffix == ".zip":
        root = _safe_extract(path)
        try:
            return _import_tree(course, root, dry_run=dry_run)
        finally:
            shutil.rmtree(root, ignore_errors=True)
    raise TaskArchiveError("Нужен файл .zip или .json.")


def _import_tree(course, root: Path, *, dry_run: bool, json_file=None) -> dict:
    try:
        if json_file is not None:
            rows = _rows_from_tasks(json_file, pack_id="tasks")
            file_root = json_file.parent
        else:
            file_root = _pack_root(root)
            if (file_root / "tasks.json").is_file():
                rows = _rows_from_tasks(
                    file_root / "tasks.json", pack_id="tasks"
                )
            elif (file_root / "questions.json").is_file():
                rows = _rows_from_questions(file_root)
            else:
                raise TaskArchiveError(
                    "В архиве нет tasks.json или questions.json."
                )
    except ContentPackError as exc:
        raise TaskArchiveError(str(exc)) from exc

    if len(rows) > _MAX_TASKS:
        raise TaskArchiveError(
            "За один раз можно импортировать до 500 заданий."
        )

    # Lock catalog rows in a single order before validating the entire pack.
    with transaction.atomic():
        return _import_rows(course, file_root, rows, dry_run=dry_run)


def _import_rows(course, file_root, rows, *, dry_run):
    groups = {}
    prototypes = EgeInformaticsPrototype.objects.filter(
        task_number__in={row["task_number"] for row in rows}
    ).order_by("pk")
    if not dry_run:
        prototypes = prototypes.select_for_update()
    for prototype in prototypes:
        groups.setdefault(prototype.task_number, []).append(prototype)

    keys = set()
    for row in rows:
        if row["import_key"] in keys:
            raise TaskArchiveError(
                f"«{row['short_title']}»: повторяется import_key "
                f"«{row['import_key']}». Укажите уникальные ключи."
            )
        keys.add(row["import_key"])
        _use_catalog_name(row, groups.get(row["task_number"], ()))

    kege_numbers = set()
    pending = []
    for row in rows:
        kege = (
            _kege_number(row.get("kege_number")) if row["kege_set"] else None
        )
        if kege and kege in kege_numbers:
            raise TaskArchiveError(f"КЭГЭ №{kege} повторяется в файле.")
        if kege:
            kege_numbers.add(kege)
        pending.append(_upsert_row(course, file_root, row, dry_run=True))

    if not dry_run:
        pending = [
            _upsert_row(course, file_root, row, dry_run=False) for row in rows
        ]
    created = sum(pending)
    updated = len(pending) - created

    counts = Counter(
        (row["task_number"], row["prototype"].code, row["prototype_name"])
        for row in rows
    )
    summary = [
        {
            "task_number": number,
            "prototype_code": code,
            "prototype_name": name,
            "count": count,
        }
        for (number, code, name), count in sorted(counts.items())
    ]
    preview = [
        {
            "short_title": row["short_title"],
            "task_number": row["task_number"],
            "prototype_name": row["prototype_name"],
            "prototype_code": row["prototype"].code,
        }
        for row in rows[:40]
    ]

    if dry_run:
        message = f"Проверка пройдена: новых {created}, обновлений {updated}."
    elif created and updated:
        message = f"В архив добавлено {created}, обновлено {updated}."
    elif updated:
        message = f"Обновлено заданий: {updated}. Повторных копий нет."
    else:
        message = f"В архив добавлено заданий: {created}."
    return {
        "created": created,
        "updated": updated,
        "dry_run": dry_run,
        "message": message,
        "tasks": preview,
        "groups": summary,
    }


def _pack_root(tmpdir: Path) -> Path:
    if (tmpdir / "tasks.json").is_file() or (
        tmpdir / "questions.json"
    ).is_file():
        return tmpdir
    dirs = [
        path
        for path in tmpdir.iterdir()
        if path.is_dir() and not path.name.startswith(".")
    ]
    if len(dirs) == 1:
        return dirs[0]
    return tmpdir


def _safe_extract(archive: Path) -> Path:
    tmpdir = Path(tempfile.mkdtemp(prefix="archive-import-"))
    try:
        with zipfile.ZipFile(archive) as bundle:
            for info in bundle.infolist():
                parts = Path(info.filename).parts
                if (
                    not info.filename
                    or info.filename.startswith("/")
                    or ".." in parts
                ):
                    raise TaskArchiveError(
                        "В архиве небезопасный путь к файлу."
                    )
            bundle.extractall(tmpdir)
        return tmpdir
    except zipfile.BadZipFile as exc:
        shutil.rmtree(tmpdir, ignore_errors=True)
        raise TaskArchiveError(
            "Файл не является корректным ZIP-архивом."
        ) from exc
    except Exception:
        shutil.rmtree(tmpdir, ignore_errors=True)
        raise


def _rows_from_questions(root: Path) -> list[dict]:
    manifest_path = root / "manifest.json"
    if manifest_path.is_file():
        pack_id = str(load_manifest(manifest_path)["pack_id"])
    else:
        pack_id = "questions"
    lessons, _images_dir = load_questions(root / "questions.json")
    rows = []
    for index, lesson in enumerate(lessons, start=1):
        validate_lesson_payload(str(lesson["type"]), lesson)
        rows.append(_from_pack_lesson(lesson, index, pack_id))
    return rows


def _rows_from_tasks(path: Path, *, pack_id: str) -> list[dict]:
    if path.stat().st_size > 8 * 1024 * 1024:
        raise TaskArchiveError("JSON больше 8 МБ.")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise TaskArchiveError(f"JSON не читается: {exc}") from exc
    if isinstance(raw, dict) and raw.get("pack_id"):
        pack_id = str(raw["pack_id"]).strip() or pack_id
        tasks = raw.get("tasks")
    elif isinstance(raw, dict):
        tasks = raw.get("tasks")
    elif isinstance(raw, list):
        tasks = raw
    else:
        raise TaskArchiveError("В файле нужен список заданий.")
    if not isinstance(tasks, list) or not tasks:
        raise TaskArchiveError("В файле нет заданий.")
    return [
        _from_task(item, index, pack_id)
        for index, item in enumerate(tasks, start=1)
    ]


def _from_pack_lesson(lesson: dict, index: int, pack_id: str) -> dict:
    title = str(lesson["title"]).strip()
    kind = str(lesson["type"])
    number, prototype, short = _shelf_from_title(title)
    body = ""
    answer = ""
    solution = str(lesson.get("solution_text") or "")
    explanation = str(lesson.get("explanation") or "")
    if kind == "theory":
        explanation = str(lesson.get("content") or "")
        body = short
    elif kind == "short_answer":
        body = str(lesson.get("question_text") or "")
        answer = str(lesson.get("correct_answer") or "")
    elif kind in ("radio", "checkbox"):
        options, correct = _option_pair(lesson.get("answers") or [])
        body = _with_options(str(lesson.get("question_text") or ""), options)
        answer = "; ".join(correct)
    elif kind == "coding":
        body = "\n\n".join(
            part
            for part in (
                str(lesson.get("description") or "").strip(),
                str(lesson.get("instructions") or "").strip(),
            )
            if part
        )
        if not solution:
            solution = str(lesson.get("solution_template") or "")
    if str(lesson.get("task_number") or "").strip():
        number = _positive_number(lesson.get("task_number"), title)
    proto_code = str(lesson.get("prototype_code") or "").strip()
    prototype = str(lesson.get("prototype_name") or "").strip() or (
        "" if proto_code else prototype
    )
    key = _hash_key(pack_id, title)
    return _row(
        task_number=number,
        prototype_code=proto_code,
        prototype_name=prototype,
        short_title=short or title,
        body=body,
        answer_key=answer,
        solution_text=solution,
        explanation_html=explanation,
        images=_lesson_images(lesson),
        import_key=key,
        order_index=index,
        kege_number=lesson.get("kege_number"),
        kege_set="kege_number" in lesson,
    )


def _from_task(raw, index: int, pack_id: str) -> dict:
    if not isinstance(raw, dict):
        raise TaskArchiveError(f"Задание {index}: нужна карточка с полями.")
    title = str(raw.get("short_title") or raw.get("title") or "").strip()
    if not title:
        raise TaskArchiveError(f"Задание {index}: напишите название.")
    guessed, prototype, short = _shelf_from_title(title)
    if str(raw.get("task_number") or "").strip():
        number = _positive_number(raw.get("task_number"), title)
    else:
        number = guessed
    proto_code = str(raw.get("prototype_code") or "").strip()
    prototype = str(raw.get("prototype_name") or "").strip() or (
        "" if proto_code else prototype
    )
    if raw.get("short_title"):
        short = title
    body = str(raw.get("body") or raw.get("question_text") or "")
    answer = str(raw.get("answer_key") or raw.get("correct_answer") or "")
    solution = str(raw.get("solution_text") or "")
    explanation = str(
        raw.get("explanation_html")
        or raw.get("explanation")
        or raw.get("content")
        or ""
    )
    key_raw = str(raw.get("import_key") or "").strip()
    if key_raw and re.fullmatch(r"[A-Za-z0-9:_-]{1,64}", key_raw):
        key = key_raw
    else:
        if key_raw:
            raise TaskArchiveError(f"«{title}»: недопустимый import_key.")
        key = _hash_key(pack_id, f"{index}\n{title}")
    images = [str(name) for name in (raw.get("images") or [])]
    single = raw.get("image")
    if isinstance(single, str) and single.strip():
        images.insert(0, single.strip())
    return _row(
        task_number=number,
        prototype_code=proto_code,
        prototype_name=prototype,
        short_title=short or title,
        body=body,
        answer_key=answer,
        solution_text=solution,
        explanation_html=explanation,
        images=images,
        import_key=key,
        order_index=index,
        kege_number=raw.get("kege_number"),
        kege_set="kege_number" in raw,
    )


def _use_catalog_name(row: dict, group) -> None:
    number = row["task_number"]
    name = row["prototype_name"]
    code = row["prototype_code"]
    selected = archive_prototype_from_catalog(group, name=name, code=code)
    if selected is not None:
        row["prototype"] = selected
        row["prototype_name"] = selected.title
        return
    raise TaskArchiveError(
        f"«{row['short_title']}»: неизвестный, неоднозначный или "
        f"несовместимый прототип для задания {number}: "
        f"код «{code or 'не указан'}», название «{name or 'не указано'}». "
        "Укажите подходящие код и название из справочника прототипов."
    )


def _row(**fields) -> dict:
    fields["short_title"] = fields["short_title"][:200]
    fields["prototype_code"] = str(fields.get("prototype_code") or "").strip()
    return fields


def _shelf_from_title(title: str) -> tuple[int, str, str]:
    text = title.strip()
    match = _UNIT.match(text)
    if match:
        rest = _THEORY_PREFIX.sub("", match.group(3).strip()).strip()
        prototype = f"{match.group(1)}.{match.group(2)}"
        return int(match.group(1)), prototype, (rest or text)[:200]
    plain = re.match(r"^(\d+)\s+(.*)$", text)
    if plain:
        rest = plain.group(2).strip()
        return int(plain.group(1)), "", (rest or text)[:200]
    return 1, "", text[:200]


def _positive_number(raw, title: str) -> int:
    try:
        number = int(raw)
    except (TypeError, ValueError):
        raise TaskArchiveError(
            f"«{title}»: номер задания должен быть числом."
        ) from None
    if number < 1:
        raise TaskArchiveError(f"«{title}»: номер задания начинается с 1.")
    return number


def _hash_key(*parts: str) -> str:
    raw = "\n".join(parts)
    return hashlib.sha256(raw.encode()).hexdigest()[:40]


def _option_pair(answers) -> tuple[list[str], list[str]]:
    options = []
    correct = []
    for row in answers:
        if isinstance(row, (list, tuple)) and row:
            text = str(row[0])
            ok = bool(row[1]) if len(row) > 1 else False
        elif isinstance(row, dict):
            text = str(row.get("text") or "")
            ok = bool(row.get("is_correct"))
        else:
            continue
        options.append(text)
        if ok:
            correct.append(text)
    return options, correct


def _find_image(root: Path, name: str) -> Path | None:
    rel = Path(str(name or "").strip())
    if not rel.name or rel.is_absolute() or ".." in rel.parts:
        return None
    candidates = [
        root / "images" / rel.name,
        root / rel,
        root / "files" / rel.name,
    ]
    for src in candidates:
        if src.is_file():
            return src
    for src in root.rglob(rel.name):
        if src.is_file() and ".." not in src.relative_to(root).parts:
            return src
    return None


def _guess_type(suffix: str) -> str:
    mapping = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
    }
    return mapping.get(suffix.lower(), "application/octet-stream")


def _upsert_row(course, root: Path, row: dict, *, dry_run: bool) -> bool:
    existing = TaskArchiveItem.objects.filter(
        course=course, import_key=row["import_key"]
    ).first()
    kege = None
    if row["kege_set"]:
        kege = _kege_number(row.get("kege_number"))
        if kege:
            clash = TaskArchiveItem.objects.filter(kege_number=kege)
            if existing is not None:
                clash = clash.exclude(pk=existing.pk)
            if clash.exists():
                raise TaskArchiveError(f"Задание КЭГЭ №{kege} уже в архиве.")
    found = []
    for name in row["images"]:
        src = _find_image(root, name)
        if src is None:
            raise TaskArchiveError(
                f"«{row['short_title']}»: не найден файл «{name}»."
            )
        found.append(src)
    if dry_run:
        return existing is None

    fields = {
        "task_number": row["task_number"],
        "prototype": row.get("prototype"),
        "prototype_name": row["prototype_name"],
        "short_title": row["short_title"],
        "body": stored_body(row["body"]),
        "answer_key": row["answer_key"],
        "solution_text": sanitize_html(row["solution_text"]),
        "order_index": row["order_index"],
    }
    if row["kege_set"]:
        fields["kege_number"] = kege
    if existing is None:
        item = TaskArchiveItem.objects.create(
            course=course,
            import_key=row["import_key"],
            source_kind="import",
            explanation_blocks=[],
            **fields,
        )
        created = True
    else:
        for key, value in fields.items():
            setattr(existing, key, value)
        existing.removed_at = None
        existing.save()
        item = existing
        created = False

    attachments = _replace_images(item, found) if found else []
    explanation = row["explanation_html"]
    if explanation.strip() or attachments:
        html = _retarget(explanation, attachments)
        item.solution_text = sanitize_html(
            _retarget(item.solution_text, attachments)
        )
        item.body = stored_body(_retarget(item.body, attachments))
        item.explanation_blocks = _blocks(html, attachments, explanation)
        item.save(
            update_fields=[
                "explanation_blocks",
                "solution_text",
                "body",
            ]
        )
    elif created:
        item.explanation_blocks = []
        item.save(update_fields=["explanation_blocks"])
    return created


def _replace_images(item, sources: list[Path]) -> list:
    for old in item.attachments.all():
        if old.file:
            old.file.delete(save=False)
        old.delete()
    saved = []
    for src in sources:
        row = LessonAttachment(
            archive_task=item,
            original_name=src.name[:255],
            content_type=_guess_type(src.suffix),
            size=src.stat().st_size,
        )
        row.file.save(src.name, ContentFile(src.read_bytes()), save=True)
        saved.append(row)
    return saved


def _retarget(html: str, rows: list) -> str:
    updated = html or ""
    for row in rows:
        name = (row.original_name or "").strip()
        if not name or not row.file:
            continue
        updated = updated.replace(f"images/{name}", row.file.url)
    return updated


def _blocks(html: str, rows: list, original: str) -> list:
    blocks = blocks_from_html(html)
    used = original or ""
    for row in rows:
        name = row.original_name or ""
        if name and name in used:
            continue
        if not is_image_attachment(row):
            continue
        blocks.append(
            {
                "id": str(uuid.uuid4()),
                "type": "image",
                "attachment_id": str(row.public_id),
                "caption": "",
            }
        )
    return blocks
