import re
from xml.etree import ElementTree

from botocore.exceptions import BotoCoreError, ClientError
from django.core.cache import cache

_NAME = re.compile(r"n2-(?:table-[\w.-]+|[a-z]-\d+)\.svg", re.IGNORECASE)
_TEXT = "{http://www.w3.org/2000/svg}text"
_LIMIT = 64 * 1024
_RESULT_HEADERS = (["F"], ["F₁", "F₂"], ["F1", "F2"])


def parse_truth_table(svg):
    if len(svg) > _LIMIT:
        return None
    try:
        source = svg.decode("utf-8-sig")
        if "<!DOCTYPE" in source:
            return None
        root = ElementTree.fromstring(source)
        grid = {}
        for node in root.findall(_TEXT):
            if node.get("text-anchor") != "middle":
                continue
            x = float(node.attrib["x"])
            y = float(node.attrib["y"])
            grid.setdefault(y, {})[x] = (node.text or "").strip()
    except (UnicodeError, ElementTree.ParseError, KeyError, ValueError):
        return None
    if len(grid) < 2:
        return None

    heading, *body = (grid[y] for y in sorted(grid))
    columns = sorted(heading)
    labels = [heading[x] for x in columns]
    if labels[:4] not in (["1", "2", "3", "4"], [""] * 4):
        return None
    results = labels[4:]
    if results not in _RESULT_HEADERS or any(
        sorted(row) != columns for row in body
    ):
        return None
    rows = [[row[x] for x in columns] for row in body]
    if any(cell not in ("", "0", "1", "?") for row in rows for cell in row):
        return None
    return {
        "headers": [""] * 4 + results,
        "rows": [
            [cell if cell in ("0", "1") else "" for cell in row]
            for row in rows
        ],
    }


def attachment_truth_table(attachment):
    if (
        not _NAME.fullmatch(attachment.original_name or "")
        or not attachment.file
        or attachment.size > _LIMIT
    ):
        return None
    key = f"ege2-truth-table-v1:{attachment.public_id}:{attachment.file.name}"
    cached = cache.get(key)
    if cached is not None:
        return cached or None
    try:
        with attachment.file.storage.open(attachment.file.name, "rb") as file:
            table = parse_truth_table(file.read(_LIMIT + 1))
    except (OSError, BotoCoreError, ClientError):
        return None
    cache.set(key, table or False, timeout=86400)
    return table
