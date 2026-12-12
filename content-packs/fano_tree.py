# -*- coding: utf-8 -*-
"""Компактное дерево Фано в палитре Академии.

Геометрия как у отрисовщика сайта: влево 0, вправо 1, буква только
на листе, свободные ветви пунктиром. Шрифт Inter с системным запасом,
не Telegram Times.
"""

from __future__ import annotations

import html

INK = "#0B1226"
KNOWN = "#1D4ED8"
KNOWN_FILL = "#EFF6FF"
FOUND = "#047857"
FOUND_FILL = "#DCFCE7"
FREE = "#64748B"
EDGE = "#526785"
PAPER = "#FFFFFF"
BIT = INK
FONT = "Inter, system-ui, 'Segoe UI', 'Noto Sans', sans-serif"

LEAF_GAP = 74
LEVEL_GAP = 74
PAD = 44
CAPTION_H = 32
LEGEND_H = 36
BIT_BOX = 20


def esc(text) -> str:
    return html.escape(str(text), quote=True)


def tree_nodes(
    pairs: list[tuple[str, str]],
    *,
    need: int | None = None,
    found: set[str] | frozenset[str] | None = None,
    limit: int = 8,
) -> dict[str, dict]:
    """Префиксное дерево известных кодов плюс свободные листья."""
    found = set(found or ())
    nodes: dict[str, dict] = {"": {"kind": "junction"}}
    used: set[str] = set()
    for letter, code in pairs:
        if not code or any(ch not in "01" for ch in code):
            raise ValueError(f"плохой код: {code!r}")
        if letter in used:
            raise ValueError(f"буква {letter} повторяется")
        used.add(letter)
        built = ""
        for bit in code:
            parent = built
            built += bit
            parent_node = nodes.setdefault(parent, {"kind": "junction"})
            if parent_node["kind"] != "junction":
                raise ValueError(f"код {code} заходит на букву {parent}")
            if built == code:
                kind = "found" if letter in found else "known"
                nodes[built] = {"kind": kind, "symbol": letter}
            else:
                nodes.setdefault(built, {"kind": "junction"})
    _add_free_children(nodes)
    if need:
        _split_free_slots(nodes, need, limit)
    return nodes


def _add_free_children(nodes: dict[str, dict]) -> None:
    for code in list(nodes):
        if nodes[code]["kind"] != "junction":
            continue
        for bit in "01":
            child = code + bit
            if child not in nodes:
                nodes[child] = {"kind": "free"}


def _split_free_slots(nodes: dict[str, dict], need: int, limit: int) -> None:
    while True:
        free = sorted(
            (code for code, node in nodes.items() if node["kind"] == "free"),
            key=lambda item: (len(item), item),
        )
        if len(free) >= need or not free:
            return
        shortest = free[0]
        if len(shortest) >= limit:
            return
        nodes[shortest] = {"kind": "junction"}
        nodes[shortest + "0"] = {"kind": "free"}
        nodes[shortest + "1"] = {"kind": "free"}


def _layout(nodes: dict[str, dict]) -> tuple[dict[str, tuple[float, float]], int, int, int]:
    positions: dict[str, tuple[float, float]] = {}
    next_leaf = PAD
    depth = 0

    def place(code: str) -> float:
        nonlocal next_leaf, depth
        depth = max(depth, len(code))
        y = PAD + len(code) * LEVEL_GAP
        if nodes[code]["kind"] == "junction":
            x = (place(code + "0") + place(code + "1")) / 2
        else:
            x = next_leaf
            next_leaf += LEAF_GAP
        positions[code] = (x, y)
        return x

    place("")
    width = next_leaf + PAD - LEAF_GAP
    height = PAD + depth * LEVEL_GAP + 56
    return positions, width, height, depth


def tree_text(
    pairs: list[tuple[str, str]],
    *,
    need: int | None = None,
    found: set[str] | frozenset[str] | None = None,
) -> str:
    """Текстовое дерево для solution_text: первая строка «корень»."""
    nodes = tree_nodes(pairs, need=need, found=found)
    lines = ["корень"]
    for code in sorted(nodes, key=lambda item: (len(item), item)):
        if not code:
            continue
        node = nodes[code]
        kind = node["kind"]
        if kind == "junction":
            lines.append(code)
        elif kind == "free":
            lines.append(f"{code}  свободная ветвь")
        elif kind == "found":
            lines.append(f"{code}  найденная буква {node['symbol']}")
        else:
            lines.append(f"{code}  буква {node['symbol']}")
    return "\n".join(lines)


def tree_svg(
    pairs: list[tuple[str, str]],
    caption: str = "",
    *,
    need: int | None = None,
    found: set[str] | frozenset[str] | None = None,
) -> str:
    """SVG-картинка для условия урока или импорта."""
    nodes = tree_nodes(pairs, need=need, found=found)
    positions, tree_w, tree_h, _depth = _layout(nodes)
    top = CAPTION_H if caption else 8
    kinds = {node["kind"] for node in nodes.values()}
    legend = [kind for kind in ("known", "free", "found") if kind in kinds]
    bottom = LEGEND_H if legend else 12
    labels = {
        "known": "Известная буква",
        "free": "Свободная ветвь",
        "found": "Найденный код",
    }
    legend_w = 24
    for kind in legend:
        legend_w += 26 + len(labels[kind]) * 7.2 + 16
    width = max(tree_w, int(legend_w), 280)
    height = top + tree_h + bottom
    shift_y = top - 8 if caption else 0

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img">',
        f'<rect width="{width}" height="{height}" fill="{PAPER}"/>',
        f'<style><![CDATA['
        f"text{{font-family:{FONT};text-anchor:middle;dominant-baseline:central}}"
        f"]]></style>",
    ]
    if caption:
        parts.append(
            f'<text x="{width / 2:.1f}" y="20" font-size="15" font-weight="650" '
            f'fill="{INK}">{esc(caption)}</text>'
        )

    def y_of(code: str) -> float:
        return positions[code][1] + shift_y

    for code, node in nodes.items():
        if not code:
            continue
        parent = code[:-1]
        x, _y = positions[code]
        px, _py = positions[parent]
        y = y_of(code)
        py = y_of(parent)
        status = ""
        if node["kind"] == "free":
            status = ' stroke-dasharray="4 5" stroke="#8596AF"'
        elif node["kind"] == "found":
            status = f' stroke="{FOUND}"'
        else:
            status = f' stroke="{EDGE}"'
        parts.append(
            f'<line x1="{px:.1f}" y1="{py:.1f}" x2="{x:.1f}" y2="{y:.1f}" '
            f'stroke-width="1.7" stroke-linecap="round"{status}/>'
        )
        mx, my = (px + x) / 2, (py + y) / 2
        half = BIT_BOX / 2
        parts.append(
            f'<rect x="{mx - half:.1f}" y="{my - half:.1f}" width="{BIT_BOX}" '
            f'height="{BIT_BOX}" rx="7" fill="{PAPER}"/>'
        )
        bit_fill = FOUND if node["kind"] == "found" else FREE if node["kind"] == "free" else BIT
        parts.append(
            f'<text x="{mx:.1f}" y="{my:.1f}" font-size="15" font-weight="650" '
            f'fill="{bit_fill}">{code[-1]}</text>'
        )

    for code, node in nodes.items():
        x, _y = positions[code]
        y = y_of(code)
        kind = node["kind"]
        if kind == "junction":
            r, fill, stroke, dash = 6, PAPER, EDGE, ""
        elif kind == "free":
            r, fill, stroke, dash = 10, PAPER, FREE, ' stroke-dasharray="3 3"'
        elif kind == "found":
            r, fill, stroke, dash = 18, FOUND_FILL, FOUND, ""
        else:
            r, fill, stroke, dash = 18, KNOWN_FILL, KNOWN, ""
        parts.append(
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="{fill}" '
            f'stroke="{stroke}" stroke-width="1.7"{dash}/>'
        )
        symbol = node.get("symbol")
        if symbol:
            color = FOUND if kind == "found" else KNOWN
            parts.append(
                f'<text x="{x:.1f}" y="{y:.1f}" font-size="20" font-weight="700" '
                f'fill="{color}">{esc(symbol)}</text>'
            )
        if kind != "junction":
            color = FOUND if kind == "found" else FREE
            parts.append(
                f'<text x="{x:.1f}" y="{y + 32:.1f}" font-size="14" font-weight="600" '
                f'fill="{color}">{code}</text>'
            )

    root_x = positions[""][0]
    parts.append(
        f'<text x="{root_x:.1f}" y="{22 + shift_y:.1f}" font-size="15" '
        f'font-weight="650" fill="{BIT}">Корень</text>'
    )

    if legend:
        swatches = {
            "known": (KNOWN, KNOWN_FILL, ""),
            "free": (FREE, PAPER, ' stroke-dasharray="3 3"'),
            "found": (FOUND, FOUND_FILL, ""),
        }
        lx = 24
        ly = height - 16
        for kind in legend:
            title = labels[kind]
            stroke, fill, dash = swatches[kind]
            parts.append(
                f'<circle cx="{lx:.1f}" cy="{ly:.1f}" r="6" fill="{fill}" '
                f'stroke="{stroke}" stroke-width="1.4"{dash}/>'
            )
            parts.append(
                f'<text x="{lx + 12:.1f}" y="{ly:.1f}" font-size="12" font-weight="500" '
                f'fill="#475569" style="text-anchor:start">{esc(title)}</text>'
            )
            lx += 12 + 8 + len(title) * 7.2
    parts.append("</svg>")
    return "\n".join(parts) + "\n"
