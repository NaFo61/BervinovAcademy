# -*- coding: utf-8 -*-
"""Архив задания 4: три прототипа по 10 карточек, ZIP для полки."""

from __future__ import annotations

import html
import json
import sys
import zipfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from build_ege_n4 import (
    best_codes,
    can_place,
    encode_length,
    shortest_one,
    shortest_reverse,
)
from fano_tree import tree_svg, tree_text

PACK = ROOT / "ege-n4-archive"
STORE_ZIP = Path(
    "/cursor/stores/bc-856dc60b-0f06-440c-a085-35fbc618b6de/media"
    "/ege-n4-three-prototypes.zip"
)
SHOT_DIR = Path(
    "/cursor/stores/bc-856dc60b-0f06-440c-a085-35fbc618b6de/media"
)

PACK_ID = "ege-n4-three-prototypes"
ALPHABET = "АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЫЭЮЯ"


def esc(text) -> str:
    return html.escape(str(text), quote=False)


def fresh_letters(used, count: int) -> list[str]:
    got = [letter for letter in ALPHABET if letter not in used]
    if len(got) < count:
        raise SystemExit(f"мало букв: {used}")
    return got[:count]


def known_line(pairs) -> str:
    return ", ".join(f"{name} = {code}" for name, code in pairs)


def known_html(pairs) -> str:
    return ", ".join(
        f"{esc(name)} = <code>{esc(code)}</code>" for name, code in pairs
    )


def tree_block(pairs, *, need=None, found=None) -> str:
    text = tree_text(pairs, need=need, found=found)
    return "<pre><code>" + esc(text) + "</code></pre>"


def letter_table(assign: dict[str, str], extra=None) -> str:
    rows = []
    for letter, code in sorted(assign.items()):
        mark = ""
        if extra and letter in extra:
            mark = "</td><td>новая"
        else:
            mark = "</td><td>известная" if extra is not None else ""
        rows.append(
            f"<tr><td>{esc(letter)}</td><td><code>{esc(code)}</code>"
            f"{mark}</td></tr>"
        )
    head = "<thead><tr><th>Буква</th><th>Код"
    if extra is not None:
        head += "</th><th>Откуда"
    head += "</th></tr></thead>"
    return f"<table>{head}<tbody>{''.join(rows)}</tbody></table>"


def answer_p(value) -> str:
    return f"<p><strong>Ответ</strong>: <code>{esc(value)}</code></p>"


def rasterize_svg(svg: str, dest: Path, scale: float = 2.0) -> None:
    import cairosvg

    dest.parent.mkdir(parents=True, exist_ok=True)
    cairosvg.svg2png(
        bytestring=svg.encode("utf-8"),
        write_to=str(dest),
        scale=scale,
        background_color="white",
    )


def decode_bits(bits: str, mapping: dict[str, str]) -> str:
    by_code = sorted(mapping.items(), key=lambda item: -len(item[1]))
    out = []
    index = 0
    while index < len(bits):
        hit = False
        for letter, code in by_code:
            if bits.startswith(code, index):
                out.append(letter)
                index += len(code)
                hit = True
                break
        if not hit:
            raise SystemExit(f"не декодируется: {bits} {mapping}")
    return "".join(out)


def max_extra(known: list[str], max_len: int) -> int:
    total = 0
    for index in range(2**max_len):
        code = f"{index:0{max_len}b}"
        if can_place(code, tuple(known)):
            total += 1
    return total


def best_reverse(known: list[str], need: int) -> list[str]:
    reversed_known = [item[::-1] for item in known]
    got = best_codes(reversed_known, need)
    return [item[::-1] for item in got]


def flip_pairs(pairs) -> list[tuple[str, str]]:
    return [(letter, code[::-1]) for letter, code in pairs]


def card(
    *,
    code: str,
    name: str,
    index: int,
    title: str,
    body: str,
    answer,
    solution: str,
    image: str,
    pairs,
    need=None,
    found_pairs=None,
    found_letters=None,
    caption: str,
) -> dict:
    files = {}
    files[image] = tree_svg(pairs, caption, need=need)
    key = f"ege-n4-3p-{code.replace('.', '')}-{index:02d}"
    return {
        "task": {
            "import_key": key,
            "task_number": 4,
            "prototype_code": code,
            "prototype_name": name,
            "short_title": title,
            "body": body,
            "answer_key": str(answer),
            "solution_text": solution,
            "explanation_html": solution,
            "images": [image],
            "order_index": index,
        },
        "files": files,
        "found_svg": tree_svg(
            found_pairs or pairs,
            caption,
            found=found_letters,
            need=None if found_letters else need,
        )
        if found_pairs or found_letters
        else files[image],
    }


def ordinary_tasks() -> list[dict]:
    name = "Обычные"
    code = "4.1"
    rows = []
    bank_sum = [
        ([("А", "0"), ("Б", "10")], 2),
        ([("А", "11"), ("Б", "011"), ("В", "010")], 2),
        ([("А", "00"), ("Б", "010"), ("В", "011")], 3),
        ([("А", "1"), ("Б", "000")], 3),
        ([("А", "111"), ("Б", "110"), ("В", "10")], 2),
        ([("А", "01"), ("Б", "100"), ("В", "101"), ("Г", "111")], 2),
    ]
    for index, (pairs, need) in enumerate(bank_sum, start=1):
        known = [item for _n, item in pairs]
        got = best_codes(known, need)
        answer = sum(len(item) for item in got)
        new = fresh_letters({letter for letter, _c in pairs}, need)
        found_pairs = list(pairs) + list(zip(new, got))
        image = f"n4-ord-{index:02d}.png"
        shown = ", ".join(
            f"{letter} = {item}" for letter, item in zip(new, got)
        )
        body = (
            f"<p>Для кодирования букв используют неравномерный двоичный код, "
            f"удовлетворяющий <strong>условию Фано</strong>: ни одно кодовое "
            f"слово не является началом другого.</p>"
            f"<p>Уже известны коды: {known_html(pairs)}. Нужно закодировать "
            f"ещё {need} буквы так, чтобы сумма длин <em>новых</em> кодовых "
            f"слов была наименьшей.</p>"
            f'<p><img src="images/{image}" alt="Дерево известных кодов"></p>'
            f"<p>В ответе укажите эту минимальную сумму. Только число.</p>"
        )
        solution = (
            f"<p>Известные коды закрывают свои ветки. Короткие свободные "
            f"коды для новых букв, например: {esc(shown)}.</p>"
            + tree_block(found_pairs, found=set(new))
            + letter_table(dict(found_pairs), extra=set(new))
            + f"<p>Сумма длин новых кодов: "
            + " + ".join(str(len(item)) for item in got)
            + f" = <strong>{answer}</strong>.</p>"
            + answer_p(answer)
        )
        rows.append(
            card(
                code=code,
                name=name,
                index=index,
                title=f"Обычные {index:02d}. Сумма длин новых кодов",
                body=body,
                answer=answer,
                solution=solution,
                image=image,
                pairs=pairs,
                need=need,
                found_pairs=found_pairs,
                found_letters=set(new),
                caption=f"Обычные {index}: известные буквы",
            )
        )

    bank_one = [
        ([("А", "1"), ("Б", "010"), ("В", "000")], "max"),
        ([("А", "0"), ("Б", "111")], "max"),
        ([("А", "10"), ("Б", "110"), ("В", "111")], "min"),
        ([("А", "111"), ("Б", "110"), ("В", "01")], "min"),
    ]
    for offset, (pairs, prefer) in enumerate(bank_one, start=1):
        index = 6 + offset
        known = [item for _n, item in pairs]
        answer = shortest_one(known, prefer)
        new = fresh_letters({letter for letter, _c in pairs}, 1)[0]
        found_pairs = list(pairs) + [(new, answer)]
        image = f"n4-ord-{index:02d}.png"
        rule = "наибольшим" if prefer == "max" else "наименьшим"
        body = (
            f"<p>Буквы кодируют двоичным кодом, который удовлетворяет "
            f"условию Фано.</p>"
            f"<p>Известны коды: {known_html(pairs)}. Найдите самый короткий "
            f"код для новой буквы {esc(new)}. Если таких кодов несколько, "
            f"выберите код с {rule} числовым значением "
            f"(как обычное двоичное число).</p>"
            f'<p><img src="images/{image}" alt="Дерево известных кодов"></p>'
            f"<p>В ответе только нули и единицы.</p>"
        )
        solution = (
            f"<p>Самое короткое свободное место — "
            f"<code>{esc(answer)}</code>.</p>"
            + tree_block(found_pairs, found={new})
            + letter_table(dict(found_pairs), extra={new})
            + answer_p(answer)
        )
        rows.append(
            card(
                code=code,
                name=name,
                index=index,
                title=f"Обычные {index:02d}. Код новой буквы",
                body=body,
                answer=answer,
                solution=solution,
                image=image,
                pairs=pairs,
                need=1,
                found_pairs=found_pairs,
                found_letters={new},
                caption=f"Обычные {index}: куда поставить букву",
            )
        )
    return rows


def word_tasks() -> list[dict]:
    name = "Слово"
    code = "4.3"
    rows = []
    bank = [
        ("МАМА", {"Б": "11"}, "length"),
        ("ТОПОТ", {"А": "00"}, "length"),
        ("КАКАО", {"Н": "11"}, "length"),
        ("БАРАБАН", {"Н": "000"}, "length"),
        ("МОЛОКО", {"К": "10"}, "length"),
        ("АНАНАС", {"К": "111"}, "length"),
        ("ПОПОЛ", {"М": "01"}, "length"),
        ("КОЛОКОЛ", {"Н": "11", "З": "100"}, "length"),
        ("ЛАПА", {"К": "11"}, "set"),
        ("ТРАВА", {"А": "0"}, "set"),
    ]
    for index, (word, known_map, kind) in enumerate(bank, start=1):
        total, assign = encode_length(word, known_map)
        extra = {letter for letter in word if letter not in known_map}
        used_assign = {
            letter: assign[letter]
            for letter in sorted(set(word) | set(known_map))
        }
        freq = Counter(word)
        set_sum = sum(len(assign[letter]) for letter in set(word))
        answer = total if kind == "length" else set_sum
        image = f"n4-word-{index:02d}.png"
        pairs = list(known_map.items())
        found_pairs = list(used_assign.items())
        if kind == "length":
            ask = (
                "Остальные буквы этого слова закодируйте условием Фано так, "
                "чтобы на всё слово ушло как можно меньше двоичных знаков. "
                "В ответе укажите эту длину. Только число."
            )
            title = f"Слово {index:02d}. Длина «{word}»"
            recap = (
                f"<p>Длина закодированного слова: каждая буква добавляет "
                f"длину своего кода столько раз, сколько встретилась. "
                f"Получается <strong>{total}</strong>.</p>"
            )
        else:
            ask = (
                "Остальные буквы этого слова закодируйте условием Фано так, "
                "чтобы набор кодов букв слова был как можно короче "
                "(сумма длин различных кодов минимальна). "
                "В ответе эта сумма. Только число."
            )
            title = f"Слово {index:02d}. Набор кодов «{word}»"
            recap = (
                f"<p>Сумма длин различных кодов букв слова "
                f"<strong>{set_sum}</strong>. Для сравнения: длина самого "
                f"слова при этом наборе равна {total}.</p>"
            )
        freq_rows = "".join(
            f"<tr><td>{esc(letter)}</td><td>{count}</td>"
            f"<td><code>{esc(assign[letter])}</code></td></tr>"
            for letter, count in freq.most_common()
        )
        body = (
            f"<p>Слово «{esc(word)}» кодируют неравномерным двоичным кодом, "
            f"удовлетворяющим условию Фано.</p>"
            f"<p>Уже известны коды: {known_html(list(known_map.items()))}.</p>"
            f'<p><img src="images/{image}" alt="Дерево занятых кодов"></p>'
            f"<p>{ask}</p>"
        )
        solution = (
            f"<p>Частой букве — короткий свободный код.</p>"
            + tree_block(found_pairs, found=extra)
            + "<table><thead><tr><th>Буква</th><th>Сколько раз</th>"
            "<th>Код</th></tr></thead><tbody>"
            + freq_rows
            + "</tbody></table>"
            + recap
            + answer_p(answer)
        )
        rows.append(
            card(
                code=code,
                name=name,
                index=index,
                title=title,
                body=body,
                answer=answer,
                solution=solution,
                image=image,
                pairs=pairs,
                need=len(extra),
                found_pairs=found_pairs,
                found_letters=extra,
                caption=f"Слово {index}: занято до кодирования «{word}»",
            )
        )
    return rows


def authored_tasks() -> list[dict]:
    name = "Авторские"
    code = "4.4"
    rows = []

    def add(index, title, pairs, need, body, answer, solution, found_pairs=None, found_letters=None, caption=None):
        image = f"n4-auth-{index:02d}.png"
        rows.append(
            card(
                code=code,
                name=name,
                index=index,
                title=title,
                body=body + f'<p><img src="images/{image}" alt="Дерево кодов"></p>',
                answer=answer,
                solution=solution,
                image=image,
                pairs=pairs,
                need=need,
                found_pairs=found_pairs,
                found_letters=found_letters,
                caption=caption or f"Авторские {index}",
            )
        )

    # 1 reverse one, max
    pairs = [("А", "100"), ("Б", "110"), ("В", "010")]
    answer = shortest_reverse([c for _n, c in pairs], "max")
    new = "Г"
    found_pairs = flip_pairs(pairs) + [(new, answer[::-1])]
    add(
        1,
        "Авторские 01. Обратное Фано, наибольшее число",
        pairs,
        1,
        (
            "<p>Ни одно кодовое слово не является <strong>окончанием</strong> "
            "другого. Сообщение читают с конца.</p>"
            f"<p>Известны: {known_html(pairs)}. Самый короткий код новой "
            "буквы Г; если таких несколько — с наибольшим числом. "
            "Только нули и единицы.</p>"
        ),
        answer,
        (
            "<p>Переверните известные коды, решите обычное Фано и "
            f"переверните ответ. Получается <code>{esc(answer)}</code>.</p>"
            + tree_block(found_pairs, found={new})
            + answer_p(answer)
        ),
        found_pairs=found_pairs,
        found_letters={new},
    )

    # 2 reverse one, min
    pairs = [("А", "00"), ("Б", "11")]
    answer = shortest_reverse([c for _n, c in pairs], "min")
    new = "В"
    found_pairs = flip_pairs(pairs) + [(new, answer[::-1])]
    add(
        2,
        "Авторские 02. Обратное Фано, наименьшее число",
        pairs,
        1,
        (
            "<p>Обратное условие Фано: ни один код не окончание другого.</p>"
            f"<p>Известны: {known_html(pairs)}. Самый короткий код новой "
            "буквы В; при равенстве длин — с наименьшим числом. "
            "Только нули и единицы.</p>"
        ),
        answer,
        (
            f"<p>После переворота подходит <code>{esc(answer)}</code>.</p>"
            + tree_block(found_pairs, found={new})
            + answer_p(answer)
        ),
        found_pairs=found_pairs,
        found_letters={new},
    )

    # 3 reverse one, max
    pairs = [("А", "101"), ("Б", "011")]
    answer = shortest_reverse([c for _n, c in pairs], "max")
    new = "В"
    found_pairs = flip_pairs(pairs) + [(new, answer[::-1])]
    add(
        3,
        "Авторские 03. Обратное Фано, короткий код",
        pairs,
        1,
        (
            "<p>Код читают справа налево: ни одно слово не окончание "
            "другого.</p>"
            f"<p>Известны: {known_html(pairs)}. Самый короткий код новой "
            "буквы; при равенстве — наибольшее число. Только нули и единицы.</p>"
        ),
        answer,
        (
            f"<p>Ответ <code>{esc(answer)}</code>.</p>"
            + tree_block(found_pairs, found={new})
            + answer_p(answer)
        ),
        found_pairs=found_pairs,
        found_letters={new},
    )

    # 4 reverse, min sum of two new
    pairs = [("А", "100"), ("Б", "010")]
    got = best_reverse([c for _n, c in pairs], 2)
    answer = sum(len(item) for item in got)
    new = fresh_letters({letter for letter, _c in pairs}, 2)
    found_pairs = flip_pairs(pairs) + list(
        zip(new, [item[::-1] for item in got])
    )
    add(
        4,
        "Авторские 04. Обратное Фано, сумма двух кодов",
        pairs,
        2,
        (
            "<p>Ни один код не является окончанием другого.</p>"
            f"<p>Известны: {known_html(pairs)}. Нужны ещё два кода. "
            "Какова минимальная сумма их длин? Только число.</p>"
        ),
        answer,
        (
            "<p>Переверните коды и ищите обычную минимальную сумму. "
            f"Новые коды, например: {esc(', '.join(got))}. "
            f"Сумма <strong>{answer}</strong>.</p>"
            + tree_block(found_pairs, found=set(new))
            + answer_p(answer)
        ),
        found_pairs=found_pairs,
        found_letters=set(new),
    )

    # 5 decode
    mapping = {"А": "0", "Б": "10", "В": "11"}
    pairs = list(mapping.items())
    bits = "10011"
    word = decode_bits(bits, mapping)
    add(
        5,
        "Авторские 05. Декодировать сообщение",
        pairs,
        None,
        (
            "<p>Буквы закодированы условием Фано.</p>"
            f"<p>Коды: {known_html(pairs)}. По каналу передали "
            f"<code>{bits}</code>. Восстановите сообщение — только буквы, "
            "без пробелов.</p>"
        ),
        word,
        (
            "<p>Читаем слева направо уникальными префиксами: "
            f"10 → Б, 0 → А, 11 → В. Сообщение <strong>{esc(word)}</strong>.</p>"
            + tree_block(pairs)
            + answer_p(word)
        ),
        found_pairs=pairs,
    )

    # 6 which extra code breaks Fano
    pairs = [("А", "00"), ("Б", "01"), ("В", "10")]
    options = ["11", "100", "111"]
    known = [c for _n, c in pairs]
    bad = [
        item for item in options if not can_place(item, tuple(known))
    ]
    if bad != ["100"]:
        raise SystemExit(f"ожидали единственный плохой 100, получили {bad}")
    add(
        6,
        "Авторские 06. Какой код ломает Фано",
        pairs,
        1,
        (
            "<p>Уже стоят коды: "
            f"{known_html(pairs)}. Какое из слов <code>11</code>, "
            "<code>100</code>, <code>111</code> "
            "<strong>нельзя</strong> добавить, потому что условие Фано "
            "сломается? В ответе это слово из нулей и единиц.</p>"
        ),
        "100",
        (
            "<p>Код <code>100</code> начинается с кода В (<code>10</code>). "
            "Слова <code>11</code> и <code>111</code> свободны.</p>"
            + tree_block(pairs, need=1)
            + answer_p("100")
        ),
    )

    # 7 max extra letters length <= 3
    pairs = [("А", "00"), ("Б", "01"), ("В", "11")]
    known = [c for _n, c in pairs]
    answer = max_extra(known, 3)
    add(
        7,
        "Авторские 07. Сколько ещё букв длины не больше 3",
        pairs,
        3,
        (
            "<p>Коды удовлетворяют условию Фано. Известны: "
            f"{known_html(pairs)}.</p>"
            "<p>Сколько ещё букв можно закодировать словами длины "
            "<strong>не больше 3</strong>? Только число.</p>"
        ),
        answer,
        (
            "<p>Максимум получают, сажая все новые буквы на глубину 3 "
            "в ещё свободные листья. Свободны ветки от <code>10</code> "
            f"(два листа) — итого <strong>{answer}</strong>.</p>"
            + tree_block(pairs, need=3)
            + answer_p(answer)
        ),
    )

    # 8 read a path
    pairs = [
        ("А", "00"),
        ("Б", "010"),
        ("В", "011"),
        ("Г", "10"),
        ("Д", "11"),
    ]
    target = "Б"
    code_of = dict(pairs)[target]
    steps = " → ".join("вправо" if bit == "1" else "влево" for bit in code_of)
    add(
        8,
        "Авторские 08. Код по пути на дереве",
        pairs,
        None,
        (
            "<p>На дереве уже расставлены все буквы. Влево — 0, вправо — 1.</p>"
            f"<p>Какой код у буквы {esc(target)}? Только нули и единицы.</p>"
        ),
        code_of,
        (
            f"<p>Буква {esc(target)}: путь {esc(steps)}. "
            f"Код <code>{esc(code_of)}</code>.</p>"
            + tree_block(pairs)
            + letter_table(dict(pairs))
            + answer_p(code_of)
        ),
        found_pairs=pairs,
    )

    # 9 how many letters in a bitstream
    mapping = {"К": "11", "О": "0", "Л": "10"}
    pairs = list(mapping.items())
    bits = "11010010"
    decoded = decode_bits(bits, mapping)
    add(
        9,
        "Авторские 09. Сколько букв в посылке",
        pairs,
        None,
        (
            "<p>Коды: "
            f"{known_html(pairs)}. Передали последовательность "
            f"<code>{bits}</code>. Сколько букв в исходном сообщении? "
            "Только число.</p>"
        ),
        len(decoded),
        (
            f"<p>Разбор: <code>{esc(decoded)}</code> — это "
            f"{len(decoded)} букв.</p>"
            + tree_block(pairs)
            + answer_p(len(decoded))
        ),
        found_pairs=pairs,
    )

    # 10 reverse Fano, min
    pairs = [("А", "111"), ("Б", "001"), ("В", "10")]
    answer = shortest_reverse([c for _n, c in pairs], "min")
    new = "Г"
    found_pairs = flip_pairs(pairs) + [(new, answer[::-1])]
    add(
        10,
        "Авторские 10. Обратное Фано ещё раз",
        pairs,
        1,
        (
            "<p>Ни один код не окончание другого.</p>"
            f"<p>Известны: {known_html(pairs)}. Самый короткий код новой "
            "буквы Г; при равенстве — с наименьшим числом. "
            "Только нули и единицы.</p>"
        ),
        answer,
        (
            f"<p>После переворота ответ <code>{esc(answer)}</code>.</p>"
            + tree_block(found_pairs, found={new})
            + answer_p(answer)
        ),
        found_pairs=found_pairs,
        found_letters={new},
    )
    return rows


def build_pack() -> tuple[list[dict], dict[str, str], dict[str, str]]:
    rows = ordinary_tasks() + word_tasks() + authored_tasks()
    if len(rows) != 30:
        raise SystemExit(f"нужно 30 карточек, вышло {len(rows)}")
    tasks = []
    files = {}
    shots = {}
    counts = Counter()
    keys = set()
    for row in rows:
        task = row["task"]
        if task["import_key"] in keys:
            raise SystemExit(f"ключ повторяется: {task['import_key']}")
        keys.add(task["import_key"])
        counts[task["prototype_name"]] += 1
        tasks.append(task)
        files.update(row["files"])
        if task["prototype_name"] not in shots:
            shots[task["prototype_name"]] = (
                row["files"][task["images"][0]],
                row["found_svg"],
            )
    if counts != {"Обычные": 10, "Слово": 10, "Авторские": 10}:
        raise SystemExit(f"счётчики {dict(counts)}")
    return tasks, files, shots


def write_zip(tasks: list[dict], pngs: dict[str, Path], dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    payload = {"pack_id": PACK_ID, "tasks": tasks}
    with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "tasks.json",
            json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        )
        for name in sorted(pngs):
            zf.write(pngs[name], f"images/{name}")


def main() -> None:
    tasks, svgs, shots = build_pack()
    PACK.mkdir(parents=True, exist_ok=True)
    img = PACK / "images"
    img.mkdir(parents=True, exist_ok=True)
    for old in img.glob("n4-*.png"):
        old.unlink()
    pngs = {}
    for name, svg in svgs.items():
        path = img / name
        rasterize_svg(svg, path)
        pngs[name] = path
    (PACK / "tasks.json").write_text(
        json.dumps({"pack_id": PACK_ID, "tasks": tasks}, ensure_ascii=False, indent=2)
        + "\n",
        encoding="utf-8",
    )
    repo_zip = ROOT / "ege-n4-three-prototypes.zip"
    write_zip(tasks, pngs, repo_zip)
    if STORE_ZIP.parent.is_dir():
        STORE_ZIP.write_bytes(repo_zip.read_bytes())
    shot_names = {
        "Обычные": "task4-proto-ordinary",
        "Слово": "task4-proto-word",
        "Авторские": "task4-proto-authored",
    }
    if SHOT_DIR.is_dir():
        for title, (cond, found) in shots.items():
            stem = shot_names[title]
            rasterize_svg(cond, SHOT_DIR / f"{stem}.png")
            rasterize_svg(found, SHOT_DIR / f"{stem}-found.png")
    print("tasks", len(tasks), "images", len(pngs))
    print("zip", repo_zip)
    if STORE_ZIP.parent.is_dir():
        print("store", STORE_ZIP)


if __name__ == "__main__":
    sys.exit(main())
