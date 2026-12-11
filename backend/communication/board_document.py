"""Рисунок общей доски школы. Не зависит от tldraw."""

from __future__ import annotations

import json
import math
import re
from typing import Any
from urllib.parse import unquote, urlparse

from django.db import transaction

from .models import BoardAsset, UserBoard

KIND = "academy-board"
VERSION = 1
# Практический «безлимит» для урока: не режем доску на 800 фигурах.
MAX_ITEMS = 1_000_000
MAX_POINTS = 100_000
MAX_SNAPSHOT_CHARS = 256 * 1024 * 1024
WORLD_MIN = -1_000_000
WORLD_MAX = 1_000_000
IMAGE_MAX = 20_000
TEXT_BOX_MAX = 40_000

_ITEM_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,40}$")
_UUID_RE = (
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)
_BOARD_FILE_RE = re.compile(
    rf"^/api/communication/board-assets/({_UUID_RE})/file/?$"
)
_LESSON_FILE_RE = re.compile(
    rf"^/api/communication/lesson-images/({_UUID_RE})/file/?$"
)
_COLORS = {
    "#0B1226": "#0B1226",
    "#64748B": "#64748B",
    "#2563EB": "#2563EB",
    "#0EA5E9": "#0EA5E9",
    "#059669": "#059669",
    "#65A30D": "#65A30D",
    "#EAB308": "#EAB308",
    "#F97316": "#F97316",
    "#E11D48": "#E11D48",
    "#DB2777": "#DB2777",
    "#7C3AED": "#7C3AED",
    "#92400E": "#92400E",
}
_FONTS = {"sans", "serif", "hand", "mono"}
_MODES = {"text", "code"}
_MAX_TEXT = 50_000
_MAX_CODE = 200_000


class BoardDocumentError(ValueError):
    """Снимок или штрих нельзя сохранить."""


def empty_document() -> dict[str, Any]:
    return {
        "kind": KIND,
        "version": VERSION,
        "revision": 0,
        "items": [],
        "removed": [],
    }


def academy_board_from_snapshot(snapshot: Any) -> dict[str, Any]:
    """Достать рисунок школы из снимка. Чужой формат — пустая доска."""
    if not isinstance(snapshot, dict):
        return empty_document()
    if snapshot.get("kind") == KIND:
        return _coerce_document(snapshot)
    nested = snapshot.get("academy_board")
    if isinstance(nested, dict) and nested.get("kind") == KIND:
        return _coerce_document(nested)
    return empty_document()


def board_asset_src(public_id) -> str:
    """Постоянный адрес файла. Не зависит от подписи хранилища."""
    return f"/api/communication/board-assets/{public_id}/file/"


def lesson_image_src(public_id) -> str:
    return f"/api/communication/lesson-images/{public_id}/file/"


def load_document(owner) -> dict[str, Any]:
    board = UserBoard.objects.filter(owner=owner).first()
    if board is None:
        return empty_document()
    ensure_durable_images(board)
    return academy_board_from_snapshot(board.snapshot_json)


def ensure_durable_images(board) -> None:
    """Заменить протухшие ссылки на картинки, не трогая штрихи."""
    stored = board.snapshot_json
    healed, changed = rewrite_image_srcs(stored)
    if not changed:
        return
    board.snapshot_json = healed
    board.save(update_fields=["snapshot_json", "updated_at"])


def commit_item(
    owner,
    actor,
    item: dict,
    restore: bool = False,
) -> tuple[dict, dict | None]:
    """Добавить фигуру. None — её уже стёрли, повторять не нужно.

    Обычный commit не поднимает стёртую фигуру: так старая отправка
    не возвращает удалённый штрих. restore=True — это отмена или повтор:
    фигуру кладём обратно и снимаем пометку.
    """
    clean = validate_item(item)
    with transaction.atomic():
        board = _locked_board(owner, actor)
        prev = _dict(board.snapshot_json)
        doc = academy_board_from_snapshot(prev)
        removed = list(doc.get("removed") or [])
        if clean["id"] in _removed_set(doc):
            if not restore:
                return doc, None
            removed = [
                item_id for item_id in removed if item_id != clean["id"]
            ]
        items = _upsert(list(doc["items"]), clean)
        _ensure_item_count(items)
        doc = _with_items(doc, items, bump=True, removed=removed)
        board.snapshot_json = _pack(prev, doc)
        _ensure_size(board.snapshot_json)
        board.updated_by = actor
        board.save(update_fields=["snapshot_json", "updated_by", "updated_at"])
    return doc, clean


def remove_items(owner, actor, ids: list) -> dict:
    """Убрать фигуры по id. Чужие id пропускаются."""
    drop = _clean_ids(ids)
    with transaction.atomic():
        board = _locked_board(owner, actor)
        prev = _dict(board.snapshot_json)
        doc = academy_board_from_snapshot(prev)
        items = [it for it in doc["items"] if it.get("id") not in drop]
        removed = _remember_removed(doc["removed"], drop)
        items_changed = len(items) != len(doc["items"])
        if not items_changed and removed == doc["removed"]:
            return doc
        doc = _with_items(
            doc,
            items,
            bump=items_changed,
            removed=removed,
        )
        board.snapshot_json = _pack(prev, doc)
        _ensure_size(board.snapshot_json)
        board.updated_by = actor
        board.save(update_fields=["snapshot_json", "updated_by", "updated_at"])
    return doc


def save_snapshot_put(
    owner,
    actor,
    raw: dict,
    base_revision=None,
    removed_ids=None,
):
    """Сохранить PUT снимка. Формат tldraw не затирает рисунок школы.

    Список фигур не подменяет доску целиком: чужой штрих, которого нет
    в этой копии, остаётся. Стирание приходит только списком removed_ids.
    """
    if not isinstance(raw, dict):
        raise BoardDocumentError("Нужен объект snapshot.")
    with transaction.atomic():
        board = _locked_board(owner, actor)
        prev = _dict(board.snapshot_json)
        if raw.get("kind") == KIND:
            stored = _merge_academy_put(
                prev,
                raw,
                base_revision,
                removed_ids=removed_ids,
            )
        else:
            stored = _preserve_academy(prev, raw)
        _ensure_size(stored)
        board.snapshot_json = stored
        board.updated_by = actor
        board.save(update_fields=["snapshot_json", "updated_by", "updated_at"])
    return board


def validate_item(raw: Any) -> dict:
    if not isinstance(raw, dict):
        raise BoardDocumentError("Неверная фигура.")
    item_id = raw.get("id")
    if not isinstance(item_id, str) or not _ITEM_ID_RE.fullmatch(item_id):
        raise BoardDocumentError("Неверный id фигуры.")
    kind = raw.get("type")
    if kind == "stroke":
        clean = {
            "id": item_id,
            "type": "stroke",
            "color": _color(raw.get("color")),
            "size": _num(raw.get("size"), 2, 24, "Неверная толщина."),
            "points": _points(raw.get("points")),
        }
    elif kind == "image":
        clean = {
            "id": item_id,
            "type": "image",
            "src": _src(raw.get("src")),
            "x": _num(
                raw.get("x"),
                WORLD_MIN,
                WORLD_MAX,
                "Неверное место картинки.",
            ),
            "y": _num(
                raw.get("y"),
                WORLD_MIN,
                WORLD_MAX,
                "Неверное место картинки.",
            ),
            "w": _num(raw.get("w"), 8, IMAGE_MAX, "Неверный размер картинки."),
            "h": _num(raw.get("h"), 8, IMAGE_MAX, "Неверный размер картинки."),
        }
    elif kind == "text":
        mode = _mode(raw.get("mode"))
        limit = _MAX_CODE if mode == "code" else _MAX_TEXT
        clean = {
            "id": item_id,
            "type": "text",
            "mode": mode,
            "text": _text(raw.get("text"), limit, keep_indent=mode == "code"),
            "color": _color(raw.get("color")),
            "font": _font(raw.get("font")),
            "size": _num(
                raw.get("size"),
                16,
                72,
                "Неверный размер текста.",
            ),
            "x": _num(
                raw.get("x"),
                WORLD_MIN,
                WORLD_MAX,
                "Неверное место текста.",
            ),
            "y": _num(
                raw.get("y"),
                WORLD_MIN,
                WORLD_MAX,
                "Неверное место текста.",
            ),
            "w": _num(
                raw.get("w"), 8, TEXT_BOX_MAX, "Неверный размер текста."
            ),
            "h": _num(
                raw.get("h"), 8, TEXT_BOX_MAX, "Неверный размер текста."
            ),
        }
    else:
        raise BoardDocumentError("Неизвестный тип фигуры.")
    layer = _layer(raw.get("z"))
    if layer is not None:
        clean["z"] = layer
    return clean


def _merge_academy_put(
    prev: dict,
    raw: dict,
    base_revision,
    removed_ids=None,
) -> dict:
    current = academy_board_from_snapshot(prev)
    incoming = _coerce_document(raw, strict=True)
    cur_rev = int(current["revision"])
    if base_revision is not None:
        _as_revision(base_revision)
    if removed_ids is None:
        drop: set[str] = set()
    elif not isinstance(removed_ids, list):
        raise BoardDocumentError("Нужен список удалённых фигур.")
    else:
        drop = _clean_ids(removed_ids)
    blocked = _removed_set(current) | drop
    items = _union(current["items"], incoming["items"], blocked)
    if drop:
        items = [it for it in items if it.get("id") not in drop]
    removed = _remember_removed(current["removed"], drop)
    changed = not _same_items(current["items"], items)
    merged = {
        "kind": KIND,
        "version": VERSION,
        "revision": cur_rev + (1 if changed else 0),
        "items": items,
        "removed": removed,
    }
    return _pack(prev, merged)


def _preserve_academy(prev: dict, incoming: dict) -> dict:
    stored = dict(incoming)
    academy = academy_board_from_snapshot(prev)
    if academy["items"] or int(academy["revision"]) > 0:
        stored["academy_board"] = {
            "kind": KIND,
            "version": VERSION,
            "revision": academy["revision"],
            "items": academy["items"],
            "removed": list(academy.get("removed") or []),
        }
    return stored


def _pack(prev: dict, doc: dict) -> dict:
    document = prev.get("document") if isinstance(prev, dict) else None
    body = {
        "kind": KIND,
        "version": VERSION,
        "revision": int(doc["revision"]),
        "items": list(doc["items"]),
        "removed": list(doc.get("removed") or []),
    }
    if not isinstance(document, dict):
        return body
    packed = {"document": document, "academy_board": body}
    if "session" in prev:
        packed["session"] = prev["session"]
    return packed


def _coerce_document(raw: dict, strict: bool = False) -> dict[str, Any]:
    items = raw.get("items")
    if not isinstance(items, list):
        if strict:
            raise BoardDocumentError("В снимке нет списка фигур.")
        items = []
    clean: list[dict] = []
    for item in items[:MAX_ITEMS]:
        try:
            clean.append(validate_item(item))
        except BoardDocumentError:
            if strict:
                raise
    revision = raw.get("revision")
    if isinstance(revision, bool) or not isinstance(revision, int):
        revision = 0
    if revision < 0:
        revision = 0
    return {
        "kind": KIND,
        "version": VERSION,
        "revision": revision,
        "items": clean,
        "removed": _clean_removed(raw.get("removed")),
    }


def _with_items(
    doc: dict,
    items: list,
    bump: bool,
    removed: list | None = None,
) -> dict:
    revision = int(doc["revision"])
    if bump:
        revision += 1
    if removed is None:
        removed = list(doc.get("removed") or [])
    return {
        "kind": KIND,
        "version": VERSION,
        "revision": revision,
        "items": items,
        "removed": list(removed),
    }


def _upsert(items: list, item: dict) -> list:
    for index, old in enumerate(items):
        if old.get("id") == item["id"]:
            items[index] = item
            return items
    items.append(item)
    return items


def _union(
    current: list,
    incoming: list,
    blocked: set[str] | None = None,
) -> list:
    """Сложить фигуры. Стёртый id не возвращается чужой копией."""
    blocked = blocked or set()
    present = {item.get("id") for item in current}
    merged = list(current)
    for item in incoming:
        item_id = item.get("id")
        if item_id in blocked and item_id not in present:
            continue
        merged = _upsert(merged, item)
    _ensure_item_count(merged)
    return merged


def _clean_removed(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    clean: list[str] = []
    seen: set[str] = set()
    for item_id in raw:
        if (
            isinstance(item_id, str)
            and _ITEM_ID_RE.fullmatch(item_id)
            and item_id not in seen
        ):
            seen.add(item_id)
            clean.append(item_id)
        if len(clean) >= MAX_ITEMS:
            break
    return clean


def _removed_set(doc: dict) -> set[str]:
    return set(doc.get("removed") or [])


def _remember_removed(existing: list, drop: set[str]) -> list:
    removed = list(existing)
    seen = set(removed)
    for item_id in drop:
        if item_id not in seen:
            removed.append(item_id)
            seen.add(item_id)
    if len(removed) > MAX_ITEMS:
        removed = removed[-MAX_ITEMS:]
    return removed


def _same_items(left: list, right: list) -> bool:
    return json.dumps(left, sort_keys=True) == json.dumps(
        right, sort_keys=True
    )


def _ensure_item_count(items: list) -> None:
    if len(items) > MAX_ITEMS:
        raise BoardDocumentError("На доске слишком много рисунков.")


def _ensure_size(stored: dict) -> None:
    encoded = json.dumps(stored, separators=(",", ":"), ensure_ascii=False)
    if len(encoded) > MAX_SNAPSHOT_CHARS:
        raise BoardDocumentError("Снимок доски слишком большой.")


def _locked_board(owner, actor) -> UserBoard:
    UserBoard.objects.get_or_create(
        owner=owner,
        defaults={"updated_by": actor},
    )
    return UserBoard.objects.select_for_update().get(owner=owner)


def _dict(value: Any) -> dict:
    return value if isinstance(value, dict) else {}


def _clean_ids(ids: list) -> set[str]:
    if not isinstance(ids, list):
        raise BoardDocumentError("Нужен список id.")
    clean = set()
    for item_id in ids[:MAX_ITEMS]:
        if isinstance(item_id, str) and _ITEM_ID_RE.fullmatch(item_id):
            clean.add(item_id)
    return clean


def _as_revision(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise BoardDocumentError("Неверная версия доски.")
    if value < 0:
        raise BoardDocumentError("Неверная версия доски.")
    return value


def _font(value: Any) -> str:
    if not isinstance(value, str) or value not in _FONTS:
        raise BoardDocumentError("Неверный шрифт.")
    return value


def _mode(value: Any) -> str:
    if value is None or value == "":
        return "text"
    if not isinstance(value, str) or value not in _MODES:
        raise BoardDocumentError("Неверный вид текста.")
    return value


def _text(
    value: Any,
    limit: int = _MAX_TEXT,
    keep_indent: bool = False,
) -> str:
    if not isinstance(value, str):
        raise BoardDocumentError("Неверный текст.")
    text = value.replace("\r\n", "\n").replace("\r", "\n")
    if keep_indent:
        text = text.strip("\n")
        if not text.strip() or len(text) > limit:
            raise BoardDocumentError("Неверный текст.")
    else:
        text = text.strip()
        if not text or len(text) > limit:
            raise BoardDocumentError("Неверный текст.")
    for char in text:
        if ord(char) < 32 and char not in "\n\t":
            raise BoardDocumentError("Неверный текст.")
    return text


def _color(value: Any) -> str:
    if not isinstance(value, str):
        raise BoardDocumentError("Неверный цвет.")
    upper = value.strip().upper()
    for key, canonical in _COLORS.items():
        if key.upper() == upper:
            return canonical
    raise BoardDocumentError("Неверный цвет.")


def _layer(value: Any):
    """Порядок на доске. Пустое значение — фигура без своего слоя."""
    if value is None or value == "":
        return None
    number = _num(value, -1_000_000_000, 1_000_000_000, "Неверный слой.")
    return int(number)


def _num(value: Any, low: float, high: float, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise BoardDocumentError(label)
    number = float(value)
    if not math.isfinite(number) or number < low or number > high:
        raise BoardDocumentError(label)
    return round(number, 1)


def _points(value: Any) -> list:
    if not isinstance(value, list) or not value or len(value) > MAX_POINTS:
        raise BoardDocumentError("Неверная линия.")
    points = []
    for pair in value:
        if not isinstance(pair, (list, tuple)) or len(pair) != 2:
            raise BoardDocumentError("Неверная линия.")
        points.append(
            [
                _num(pair[0], WORLD_MIN, WORLD_MAX, "Неверная линия."),
                _num(pair[1], WORLD_MIN, WORLD_MAX, "Неверная линия."),
            ]
        )
    return points


def rewrite_image_srcs(stored: Any) -> tuple[Any, bool]:
    """Копия снимка, где у картинок постоянный адрес академии."""
    if not isinstance(stored, dict):
        return stored, False
    changed = False

    def walk(items: Any) -> Any:
        nonlocal changed
        if not isinstance(items, list):
            return items
        out = []
        local = False
        for item in items:
            if (
                isinstance(item, dict)
                and item.get("type") == "image"
                and isinstance(item.get("src"), str)
            ):
                src = durable_image_src(item["src"])
                if src != item["src"]:
                    item = {**item, "src": src}
                    local = True
            out.append(item)
        if local:
            changed = True
            return out
        return items

    if stored.get("kind") == KIND and isinstance(stored.get("items"), list):
        items = walk(stored.get("items"))
        if not changed:
            return stored, False
        healed = dict(stored)
        healed["items"] = items
        return healed, True
    nested = stored.get("academy_board")
    if isinstance(nested, dict) and nested.get("kind") == KIND:
        items = walk(nested.get("items"))
        if not changed:
            return stored, False
        board = dict(nested)
        board["items"] = items
        healed = dict(stored)
        healed["academy_board"] = board
        return healed, True
    return stored, False


def durable_image_src(src: str) -> str:
    """Ссылка с подписью живёт около суток. В доске храним свой адрес."""
    path = _url_path(src)
    board_match = _BOARD_FILE_RE.fullmatch(path)
    if board_match:
        return board_asset_src(board_match.group(1).lower())
    lesson_match = _LESSON_FILE_RE.fullmatch(path)
    if lesson_match:
        return lesson_image_src(lesson_match.group(1).lower())
    key = _storage_key(path)
    if not key:
        return src
    filename = key.rsplit("/", 1)[-1]
    if "board_assets/" in key:
        asset = BoardAsset.objects.filter(file=key).first()
        if asset is None and filename:
            asset = BoardAsset.objects.filter(
                file__endswith=f"/{filename}"
            ).first()
        if asset is not None:
            return board_asset_src(asset.public_id)
    if "lesson_attachments/" in key:
        from content.models import LessonAttachment

        row = LessonAttachment.objects.filter(file=key).first()
        if row is None and filename:
            row = LessonAttachment.objects.filter(
                file__endswith=f"/{filename}"
            ).first()
        if row is not None:
            return lesson_image_src(row.public_id)
    return src


def _url_path(src: str) -> str:
    value = src.strip()
    if value.lower().startswith(("http://", "https://")):
        value = urlparse(value).path or ""
    value = unquote(value).split("?", 1)[0]
    if not value.startswith("/"):
        return ""
    return value


def _storage_key(path: str) -> str:
    for marker in ("board_assets/", "lesson_attachments/"):
        index = path.find(marker)
        if index >= 0:
            return path[index:]
    return ""


def _src(value: Any) -> str:
    if not isinstance(value, str):
        raise BoardDocumentError("Неверная картинка.")
    src = value.strip()
    if not src:
        raise BoardDocumentError("Неверная картинка.")
    src = durable_image_src(src)
    if len(src) > 16_000:
        raise BoardDocumentError("Неверная картинка.")
    if src.startswith("/") and not src.startswith("//"):
        return src
    lowered = src.lower()
    if lowered.startswith("https://") or lowered.startswith("http://"):
        return src
    raise BoardDocumentError("Неверная картинка.")
