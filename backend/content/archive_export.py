"""Выгрузка архива в тот же ZIP, который принимает импорт."""

from __future__ import annotations

import json
from pathlib import Path
import re
import tempfile
from urllib.parse import urlparse
import uuid
import zipfile

from django.utils.html import escape

from content.attachments import IMAGE_EXTENSIONS, is_image_attachment
from content.models import TaskArchiveItem
from content.task_archive import (
    TaskArchiveError,
    archive_attachments,
    live_archive_items,
)

_KEY = re.compile(r"^[A-Za-z0-9:_-]{1,64}$")
_SAFE_NAME = re.compile(r"[^\w.\-]+", re.UNICODE)


def build_archive_zip(course, item_public_id=None):
    items = (
        live_archive_items(course)
        .select_related("prototype")
        .prefetch_related("attachments")
    )
    if item_public_id:
        parsed = _parse_uuid(item_public_id)
        if parsed is None:
            raise TaskArchiveError("Задание не найдено.", status=404)
        items = items.filter(public_id=parsed)
    rows = list(items)
    if item_public_id and not rows:
        raise TaskArchiveError("Задание не найдено.", status=404)
    if not rows:
        raise TaskArchiveError("В архиве пока нет заданий.")
    _fill_import_keys(rows)

    used_names: set[str] = set()
    tasks = []
    handle = tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024)
    with zipfile.ZipFile(
        handle,
        "w",
        compression=zipfile.ZIP_DEFLATED,
        allowZip64=True,
    ) as bundle:
        for item in rows:
            task, blobs = _task_payload(item, used_names)
            tasks.append(task)
            for name, blob in blobs:
                bundle.writestr(f"images/{name}", blob)
        bundle.writestr(
            "tasks.json",
            json.dumps({"tasks": tasks}, ensure_ascii=False, indent=2),
        )
    handle.seek(0)
    return handle, _download_name(rows)


def _parse_uuid(value):
    try:
        return uuid.UUID(str(value))
    except (ValueError, AttributeError, TypeError):
        return None


def _download_name(rows) -> str:
    if len(rows) != 1:
        return "архив-заданий.zip"
    item = rows[0]
    title = re.sub(r'[\\/:*?"<>|]+', " ", item.short_title or "")
    title = re.sub(r"\s+", " ", title).strip()[:40].strip()
    if title:
        return f"задание {item.task_number} {title}.zip"
    return f"задание {item.task_number}.zip"


def _task_payload(item, used_names: set[str]):
    key = _stable_key(item)
    photos = []
    for attachment in archive_attachments(item):
        if not is_image_attachment(attachment):
            continue
        blob = _read_file(attachment)
        if blob is None:
            continue
        name = _unique_name(attachment.original_name, used_names)
        photos.append((attachment, name, blob))

    names = {str(row.public_id): name for row, name, _blob in photos}
    needles = []
    for attachment, name, _blob in photos:
        needles.append((_url_needles(attachment), name))
    needles.sort(key=lambda pair: -max((len(n) for n in pair[0]), default=0))

    body = _swap_urls(item.body or "", needles)
    solution = _swap_urls(item.solution_text or "", needles)
    explanation = _swap_urls(
        _explanation_html(item.explanation_blocks, names), needles
    )
    notes = []
    for _attachment, name, _blob in photos:
        if name in explanation:
            continue
        if name in body or name in solution:
            notes.append(name)
    if notes:
        explanation += "".join(f"<!-- {name} -->" for name in notes)

    task = {
        "import_key": key,
        "task_number": item.task_number,
        "prototype_name": _prototype_title(item),
        "short_title": item.short_title,
        "body": body,
        "answer_key": item.answer_key or "",
        "solution_text": solution,
        "explanation_html": explanation,
        "images": [name for _row, name, _blob in photos],
        "order_index": item.order_index,
    }
    if item.prototype_id:
        task["prototype_code"] = item.prototype.code
    if item.kege_number:
        task["kege_number"] = item.kege_number
    return task, [(name, blob) for _row, name, blob in photos]


def _prototype_title(item) -> str:
    if item.prototype_id:
        return item.prototype.title
    return item.prototype_name or ""


def _fill_import_keys(rows) -> None:
    missing = []
    for item in rows:
        current = (item.import_key or "").strip()
        if _KEY.fullmatch(current):
            continue
        item.import_key = f"card-{item.public_id.hex}"
        missing.append(item)
    if missing:
        TaskArchiveItem.objects.bulk_update(
            missing, ["import_key"], batch_size=200
        )


def _stable_key(item) -> str:
    current = (item.import_key or "").strip()
    if _KEY.fullmatch(current):
        return current
    return f"card-{item.public_id.hex}"


def _read_file(attachment):
    stored = getattr(attachment, "file", None)
    if stored is None or not getattr(stored, "name", ""):
        return None
    try:
        with stored.open("rb") as handle:
            return handle.read()
    except (OSError, ValueError):
        return None


def _unique_name(original: str, used: set[str]) -> str:
    raw = _SAFE_NAME.sub("_", Path(original or "photo.png").name).strip("._")
    if not raw:
        raw = "photo.png"
    suffix = Path(raw).suffix.lower()
    if suffix not in IMAGE_EXTENSIONS:
        raw = f"{raw}.png"
        suffix = ".png"
    stem = Path(raw).stem or "photo"
    number = 1
    while number < 10000:
        extra = "" if number == 1 else f"-{number}"
        room = max(1, 80 - len(suffix) - len(extra))
        candidate = f"{stem[:room]}{extra}{suffix}"
        if candidate.casefold() not in used:
            used.add(candidate.casefold())
            return candidate
        number += 1
    raise TaskArchiveError("Слишком много фото с одним именем.")


def _url_needles(attachment) -> list[str]:
    stored = getattr(attachment, "file", None)
    if stored is None:
        return []
    try:
        url = stored.url or ""
    except ValueError:
        return []
    needles = []
    if url:
        needles.append(url)
        path = urlparse(url).path
        if path and path not in needles:
            needles.append(path)
    return needles


def _swap_urls(html: str, needles) -> str:
    text = html or ""
    for urls, name in needles:
        target = f"images/{name}"
        for url in urls:
            if url and url != target and url in text:
                text = text.replace(url, target)
    return text


def _explanation_html(blocks, names: dict[str, str]) -> str:
    parts = []
    for block in blocks or []:
        kind = block.get("type")
        if kind == "heading":
            text = escape(str(block.get("text") or "").strip())
            if text:
                parts.append(f"<h2>{text}</h2>")
        elif kind == "text":
            parts.append(str(block.get("html") or ""))
        elif kind == "callout":
            html = block.get("html") or ""
            parts.append(f'<div class="theory-callout">{html}</div>')
        elif kind == "image":
            name = names.get(str(block.get("attachment_id") or ""))
            if not name:
                continue
            caption = escape(str(block.get("caption") or "").strip())
            image = f'<img src="images/{name}" alt="{caption}">'
            if caption:
                parts.append(
                    "<figure>"
                    f"{image}<figcaption>{caption}</figcaption>"
                    "</figure>"
                )
            else:
                parts.append(image)
    return "".join(parts)
