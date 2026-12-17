"""Build the original EGE archive supplement as a ZIP for the standard importer."""

import argparse
import ipaddress
import json
import random
from collections import Counter
from html import escape
from itertools import permutations, product
from math import prod
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

PACK = "academy-practice-20261217"
COUNTS = {
    "1.1": 15, "1.2": 15, "1.3": 5, "1.4": 15,
    "2.1": 23, "2": 24, "2.2": 23,
    "4.1": 18, "4.2": 18, "4.3": 18, "4.4": 18,
    "13.1": 15, "13.2": 20, "13.3": 25,
    "25": 9, "25.1": 3, "25.2": 3, "25.3": 3,
    "25.4": 3, "25.5": 3, "25.6": 3, "25.7": 3,
}


def table(headers, rows):
    head = "".join(f"<th>{escape(str(value))}</th>" for value in headers)
    body = "".join(
        "<tr>" + "".join(f"<td>{escape(str(value))}</td>" for value in row) + "</tr>"
        for row in rows
    )
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


def code_block(source):
    return f"<pre><code>{escape(source)}</code></pre>"


def graph(rng, mode, key, pack):
    names = "АБВГДЕЖ"
    positions = [(75, 35), (185, 35), (255, 115), (210, 205),
                 (85, 205), (30, 115), (140, 115)]
    # A cycle with optional spokes and one leaf that can attach to any cycle node.
    cycle = {(i, i + 1) for i in range(5)} | {(0, 5)}
    chords = [(0, 2), (0, 3), (0, 4)]
    while True:
        edges = sorted(cycle | set(rng.sample(chords, rng.choice((2, 3))))
                       | {(rng.randrange(6), 6)})
        degrees = [sum(i in edge for edge in edges) for i in range(7)]
        edge_set = set(edges)
        mappings = [
            p for p in permutations(range(7))
            if all(degrees[i] == degrees[p[i]] for i in range(7))
            and all(tuple(sorted((p[i], p[j]))) in edge_set for i, j in edges)
        ]
        if len(mappings) == 1:
            break

    # Place Ж outside the cycle, extending the radius through its neighbour.
    leaf_parent = next(i for i, j in edges if j == 6)
    x, y = positions[leaf_parent]
    positions[6] = (round(140 + 1.65 * (x - 140)), round(115 + 1.65 * (y - 115)))
    weights = dict(zip(edges, rng.sample(range(3, 70), len(edges))))
    numbers = rng.sample(range(1, 8), 7)
    by_number = sorted(range(7), key=numbers.__getitem__)
    matrix = [
        [numbers[i], *[weights.get(tuple(sorted((i, j))), "—") for j in by_number]]
        for i in by_number
    ]
    lines = []
    for i, j in edges:
        x1, y1 = positions[i]
        x2, y2 = positions[j]
        lines.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}"/>')
    nodes = []
    for name, (x, y) in zip(names, positions):
        nodes.append(f'<circle cx="{x}" cy="{y}" r="15"/>')
        nodes.append(f'<text x="{x}" y="{y + 5}">{name}</text>')
    picture = f"images/{key}.svg"
    pack.writestr(
        picture,
        '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="600" viewBox="-70 -50 420 340">'
        '<rect x="-70" y="-50" width="420" height="340" fill="#ffffff"/>'
        f'<g stroke="#64748b" stroke-width="2">{"".join(lines)}</g>'
        '<g fill="#eaf2ff" stroke="#1d4ed8" stroke-width="1.5" '
        f'text-anchor="middle" font-family="sans-serif" font-size="15">{"".join(nodes)}</g></svg>',
    )
    i, j = rng.choice(edges)
    operation = ""
    if mode == "1.1":
        question = "Какой номер в таблице соответствует населённому пункту Ж?"
        answer = numbers[6]
    elif mode == "1.2":
        question = f"Укажите номера пунктов {names[i]} и {names[j]} в порядке возрастания, без разделителя."
        answer = "".join(map(str, sorted((numbers[i], numbers[j]))))
    elif mode == "1.3":
        a, b = rng.sample(edges, 2)
        question = f"Чему равна сумма длин дорог {names[a[0]]}–{names[a[1]]} и {names[b[0]]}–{names[b[1]]} в км?"
        answer = weights[a] + weights[b]
        operation = f"<p>Берём из таблицы {weights[a]} и {weights[b]} км. Складываем: {weights[a]} + {weights[b]} = {answer} км.</p>"
    else:
        question = f"Сколько километров составляет длина дороги {names[i]}–{names[j]}?"
        answer = weights[i, j]
        operation = f"<p>Читаем длину дороги в клетке на пересечении строки {numbers[i]} и столбца {numbers[j]}.</p>"
    body = (
        "<p>На схеме показаны дороги между населёнными пунктами. В таблице приведены длины дорог "
        "в километрах. Номера в таблице соответствуют буквам на схеме. Прочерк означает, что прямой дороги нет.</p>"
        "<p>Схема приложена к заданию. Те же дороги перечислены здесь: "
        + ", ".join(f"{names[i]}–{names[j]}" for i, j in edges)
        + ".</p>"
        + table(["Пункт", *range(1, 8)], matrix) + f"<p>{question}</p>"
    )
    correspondence = [
        (names[i], degrees[i], ", ".join(names[b if a == i else a] for a, b in edges if i in (a, b)), numbers[i])
        for i in range(7)
    ]
    solution = (
        f"<p>Начинаем с Ж: у него одна дорога, в таблице это строка {numbers[6]}. "
        f"Его единственный сосед {names[leaf_parent]} записан под номером {numbers[leaf_parent]}. "
        "Среди остальных строк сопоставляем число дорог и соседей. Проверяем каждую пару вершин: "
        "клетка заполнена ровно тогда, когда между вершинами есть ребро.</p>"
        + table(["Пункт", "Число дорог", "Соседи на схеме", "Номер"], correspondence)
        + operation
    )
    return "Дороги и номера пунктов", body, answer, solution, [picture]


def logic(rng, mode, _key, _pack):
    variables = "xyzw"
    values = list(product((0, 1), repeat=4))
    while True:
        a, b, c, d = rng.sample(range(4), 4)
        flip_a, flip_d = (rng.randrange(2) for _ in range(2))
        left = ("¬" if flip_a else "") + variables[a]
        right = ("¬" if flip_d else "") + variables[d]
        formula = f"(({left} → {variables[b]}) ∧ {variables[c]}) ∨ {right}"
        outputs = {
            v: int(((not (v[a] ^ flip_a) or v[b]) and v[c]) or (v[d] ^ flip_d))
            for v in values
        }
        permutation = tuple(rng.sample(range(4), 4))
        pool = values
        if mode == "2.1":
            output = rng.choice((0, 1))
            pool = [v for v in values if outputs[v] == output]
        if len(pool) < 4:
            continue
        selected = rng.sample(pool, rng.choice((4, 5)) if len(pool) >= 5 else 4)
        if mode == "2" and len({outputs[v] for v in selected}) < 2:
            continue
        shown = [(tuple(v[i] for i in permutation), outputs[v]) for v in selected]
        valid = []
        for candidate in permutations(range(4)):
            reverse = [candidate.index(i) for i in range(4)]
            if all(outputs[tuple(row[i] for i in reverse)] == result for row, result in shown):
                valid.append(candidate)
        if valid == [permutation]:
            break
    answer = "".join(variables[i] for i in permutation)
    body = (
        f"<p>Дана функция F = {formula}. В таблице показан фрагмент её таблицы истинности. "
        "Определите, какой переменной соответствует каждый из четырёх столбцов, и запишите "
        "буквы слева направо без разделителей.</p>"
        + table(["1", "2", "3", "4", "F"], [(*row, f) for row, f in shown])
    )
    solution = (
        "<p>Импликация равна нулю только при значениях 1 → 0. Для каждой из 24 перестановок "
        "столбцов вычисляем F по формуле. Перестановку отбрасываем, как только в одной строке "
        "вычисленное значение отличается от указанного. Остаётся один порядок столбцов.</p>"
        + table([*answer, "F"], [(*row, f) for row, f in shown])
    )
    return "Столбцы таблицы истинности", body, answer, solution, []


def fano(rng, mode, _key, _pack):
    labels = "АБВГДЕЖИКЛ"
    leaves = ["0", "1"]
    for _ in range(rng.randint(3, 6)):
        leaf = rng.choice([leaf for leaf in leaves if len(leaf) < 5])
        leaves.remove(leaf)
        leaves.extend((leaf + "0", leaf + "1"))
    known = rng.sample(leaves, len(leaves) - rng.choice((1, 2)))
    letters = labels[:len(known)]
    alphabet = [
        "".join(bits) for size in range(1, 7) for bits in product("01", repeat=size)
    ]

    def compatible(candidate, codes):
        return all(not (candidate.startswith(old) or old.startswith(candidate)) for old in codes)

    free = sorted((word for word in alphabet if compatible(word, known)), key=lambda word: (len(word), word))
    best = free[0]
    target = labels[len(known)]
    question = f"Укажите кратчайший код для буквы {target}. Если таких кодов несколько, выберите наименьший двоичный код."
    answer = best
    detail = f"Первый допустимый код в порядке длины и числового значения — {best}."
    assigned = {**dict(zip(known, letters)), best: target}
    if mode == "4.2":
        second_target = labels[len(known) + 1]
        pairs = [(a, b) for a in free for b in free if compatible(a, [b])]
        first, second = min(pairs, key=lambda pair: (sum(map(len, pair)), pair))
        answer = len(first) + len(second)
        question = f"Добавьте коды для букв {target} и {second_target}. Какова минимальная сумма длин двух новых кодов?"
        detail = (
            "Если есть хотя бы два кратчайших свободных кода, берём их. Иначе сравниваем два случая: "
            "сохранить единственный кратчайший код и выбрать кратчайший совместимый с ним либо "
            f"разделить его ветвь на два дочерних кода. Оптимальная пара: {first} и {second}."
        )
        assigned = {**dict(zip(known, letters)), first: target, second: second_target}
    elif mode == "4.3":
        word = "".join(rng.choices(letters + target, k=rng.randint(4, 8))) + target
        question = f"Какова минимальная длина кода слова {word} в битах, если для буквы {target} нужно выбрать код?"
        lengths = {letter: len(bits) for bits, letter in assigned.items()}
        answer = sum(lengths[letter] for letter in word)
        summands = " + ".join(str(lengths[letter]) for letter in word)
        detail = f"Кратчайший код для {target} — {best}. Складываем длины всех букв слова: {summands}."
    elif mode == "4.4":
        question = f"Сколько различных кодов длины 5 подходят для новой буквы {target}?"
        candidates = [word for word in free if len(word) == 5]
        answer = len(candidates)
        detail = "На глубине 5 остаются следующие листья: " + ", ".join(candidates) + "."
        assigned = dict(zip(known, letters))

    def tree(path="", depth=0):
        name = path or "корень"
        if path in assigned:
            suffix = "  буква " + assigned[path]
        elif any(bits.startswith(path) for bits in assigned):
            return "\n".join(["  " * depth + name, tree(path + "0", depth + 1), tree(path + "1", depth + 1)])
        else:
            suffix = "  свободная ветвь"
        return "  " * depth + name + suffix

    body = (
        "<p>Для кодирования букв используют двоичные коды, удовлетворяющие условию Фано: "
        "ни одно кодовое слово не является началом другого. Известны следующие коды.</p>"
        + table(["Буква", "Код"], zip(letters, known)) + f"<p>{question}</p>"
    )
    solution = (
        "<p>Помещаем известные коды в двоичное дерево. Нельзя брать ни их предков, ни их потомков. "
        "Допустимые коды лежат в свободных ветвях.</p>"
        f"<p>{detail}</p>" + code_block(tree())
    )
    return "Двоичные коды и условие Фано", body, answer, solution, []


def network(rng, mode, _key, _pack):
    prefix = rng.randint(17, 29)
    ip = ipaddress.IPv4Address(bytes((rng.randint(11, 222), rng.randrange(256),
                                     rng.randrange(256), rng.randrange(256))))
    net = ipaddress.IPv4Network((ip, prefix), strict=False)
    if mode == "13.1":
        question = (
            f"Для узла {ip} задана маска {net.netmask}. Найдите адрес сети. "
            "Запишите его в виде четырёх десятичных октетов через точки."
        )
        answer = net.network_address
        explanation = (
            "Адрес сети равен побитовому И адреса узла и маски. "
            "В таблице показана операция отдельно для каждого октета."
        )
        details = table(
            ["Октет", "IP в двоичном виде", "Маска в двоичном виде", "Результат"],
            [(i, f"{a:08b}", f"{b:08b}", a & b)
             for i, (a, b) in enumerate(zip(ip.packed, net.netmask.packed), 1)],
        )
    elif mode == "13.2":
        base = int(net.network_address)
        mid = net.num_addresses // 2
        a = ipaddress.IPv4Address(base + rng.randrange(mid))
        b = ipaddress.IPv4Address(base + mid + rng.randrange(mid))
        question = (
            f"Узлы с адресами {a} и {b} находятся в одной IPv4-сети. "
            "Какое наибольшее число единиц может содержать маска этой сети?"
        )
        answer = prefix
        explanation = (
            "Оба адреса должны совпадать во всех битах, покрытых единицами маски. "
            "Записываем адреса в двоичном виде и сравниваем слева направо. "
            f"Бит №{prefix + 1} уже различается, предыдущие {prefix} совпадают."
        )
        details = table(["Адрес", "Двоичная запись"], [
            (addr, ".".join(f"{n:08b}" for n in addr.packed)) for addr in (a, b)
        ])
    else:
        modulus = rng.choice((3, 4, 5))
        residue = rng.randrange(modulus)
        first = int(net.network_address)
        matching = [n for n in range(first, first + net.num_addresses)
                    if n.bit_count() % modulus == residue]
        question = (
            f"Для IPv4-адреса {ip} задана маска /{prefix}. Для скольких адресов этой сети "
            f"число единиц в двоичной записи при делении на {modulus} даёт остаток {residue}? "
            "Учитывайте все адреса, включая адрес сети и широковещательный адрес."
        )
        answer = len(matching)
        explanation = (
            f"В сети {net.num_addresses} адресов от {net.network_address} до {net.broadcast_address} включительно. "
            "Перебираем каждый адрес и проверяем остаток от числа единичных битов."
        )
        details = code_block(
            "from ipaddress import ip_network\n\n"
            f"net = ip_network('{net}')\n"
            f"print(sum(int(ip).bit_count() % {modulus} == {residue} for ip in net))"
        )
    return "IPv4 и маска сети", f"<p>{question}</p>", answer, f"<p>{explanation}</p>" + details, []


def number_search(rng, mode, _key, _pack):
    if mode in ("25", "25.1"):
        leading = rng.randrange(12, 97)
        digit = rng.randrange(10)
        tail = rng.randrange(10, 100)
        pattern = f"{leading}?{digit}?{tail}"
        low, high = leading * 100000, (leading + 1) * 100000 - 1
        divisor = rng.choice((3, 7, 9, 11, 13))
        matches = [
            int(f"{leading}{a}{digit}{b}{tail}")
            for a, b in product(range(10), repeat=2)
            if mode == "25" or int(f"{leading}{a}{digit}{b}{tail}") % divisor == 0
        ]
        if not matches:
            return number_search(rng, mode, _key, _pack)
        question = (
            f"Знак ? означает одну произвольную цифру. Среди чисел от {low} до {high} "
            f"найдите пять наименьших чисел, подходящих под маску {pattern}"
            + (f" и кратных {divisor}" if mode == "25.1" else "")
            + ". Если чисел меньше пяти, выпишите все. Запишите числа через пробел по возрастанию."
        )
        code = (
            "from itertools import product\n\n"
            f"matches = [int(f'{leading}{{a}}{digit}{{b}}{tail}')\n"
            "           for a, b in product(range(10), repeat=2)]\n"
        )
        if mode == "25.1":
            code += f"matches = [n for n in matches if n % {divisor} == 0]\n"
        code += "print(*matches[:5])"
        answer = matches[:5]
        explanation = "Перебираем две неизвестные цифры от 0 до 9. Такой порядок уже даёт числа по возрастанию."
    else:
        low = rng.randrange(700, 2500)
        high = low + 210
        parameter = rng.choice((3, 5, 7, 11))
        conditions = {
            "25.2": ("у которых сумма собственных делителей больше самого числа",
                     "sum(ds) > n"),
            "25.3": (f"у которых хотя бы два собственных делителя кратны {parameter}",
                     f"sum(d % {parameter} == 0 for d in ds) >= 2"),
            "25.4": ("у которых ровно шесть собственных делителей", "len(ds) == 6"),
            "25.5": ("у которых ровно два различных простых делителя", "len(ps) == 2"),
            "25.6": (f"у которых произведение различных простых делителей меньше n / {parameter}",
                     f"{parameter} * prod(ps) < n"),
            "25.7": (f"у которых сумма квадратов собственных делителей кратна {parameter}",
                     f"sum(d ** 2 for d in ds) % {parameter} == 0 and bool(ds)"),
        }
        wording, expression = conditions[mode]
        intro = "" if mode in ("25.5", "25.6") else "Собственными здесь считаются делители, отличные от 1 и самого числа. "
        if mode == "25.7":
            wording += " и есть хотя бы один собственный делитель"
        question = (
            f"{intro}В диапазоне от {low} до {high} включительно найдите пять наименьших чисел, "
            f"{wording}. Если чисел меньше пяти, выпишите все. Запишите числа через пробел по возрастанию."
        )
        if mode == "25.6":
            question = question.replace(f"n / {parameter}", f"самого числа, делённого на {parameter}")
        code = (
            "from math import isqrt, prod\n\n"
            "def divisors(n):\n"
            "    result = set()\n"
            "    for d in range(2, isqrt(n) + 1):\n"
            "        if n % d == 0:\n"
            "            result.update((d, n // d))\n"
            "    return result\n\n"
            "matches = []\n"
            f"for n in range({low}, {high + 1}):\n"
            "    ds = divisors(n)\n"
        )
        if mode in ("25.5", "25.6"):
            code += "    ps = [d for d in ds or {n} if not divisors(d)]\n"
        code += f"    if {expression}:\n        matches.append(n)\nprint(*matches[:5])"
        env = {}
        # Check the displayed program against trial division without paired divisors.
        exec(code.replace("print(*matches[:5])", ""), env)
        answer = env["matches"][:5]
        independent = []
        for n in range(low, high + 1):
            ds = [d for d in range(2, n) if n % d == 0]
            ps = [p for p in ds or [n] if all(p % d for d in range(2, p))]
            if eval(expression, {"prod": prod}, {"n": n, "ds": ds, "ps": ps}):
                independent.append(n)
        assert answer == independent[:5]
        if len(answer) < 3:
            return number_search(rng, mode, _key, _pack)
        explanation = (
            "Ищем делители парами: если d делит n, то n // d тоже делитель. "
            "Поэтому достаточно пройти до целой части квадратного корня. "
            "Множество убирает повтор у точных квадратов. Затем проверяем условие для каждого числа."
        )
        if mode in ("25.5", "25.6"):
            explanation += (
                " Простым делителем считаем делитель без собственных делителей. "
                "Если само n простое, у него один простой делитель — само n."
            )
    solution = (
        f"<p>{explanation}</p>" + code_block(code)
        + table(["Позиция", "Число"], enumerate(answer, 1))
    )
    return "Маски и делители", f"<p>{question}</p>", " ".join(map(str, answer)), solution, []


GENERATORS = {1: graph, 2: logic, 4: fano, 13: network, 25: number_search}


def build_archive(output):
    rng = random.Random(20261217)
    tasks = []
    used_bodies = set()
    with ZipFile(output, "w", ZIP_DEFLATED) as pack:
        for mode, count in COUNTS.items():
            number = int(mode.split(".")[0])
            for index in range(1, count + 1):
                key = f"{PACK}-{mode.replace('.', '-')}-{index:02}"
                while True:
                    title, body, answer, solution, images = GENERATORS[number](rng, mode, key, pack)
                    if body not in used_bodies:
                        break
                used_bodies.add(body)
                tasks.append({
                    "task_number": number,
                    "prototype_code": mode,
                    "short_title": f"{title} · {mode}/{index:02}",
                    "body": body,
                    "answer_key": str(answer),
                    "solution_text": solution + f"<p><strong>Ответ:</strong> {escape(str(answer))}.</p>",
                    "import_key": key,
                    "images": images,
                })
        pack.writestr("tasks.json", json.dumps({"pack_id": PACK, "tasks": tasks}, ensure_ascii=False))
    return dict(Counter(task["task_number"] for task in tasks))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Path to the archive import ZIP")
    args = parser.parse_args()
    print(build_archive(args.output))
