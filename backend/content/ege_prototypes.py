"""Один список прототипов ЕГЭ по информатике.

У каждого типа одно название. Старые подписи («1.1», «граф»,
«зеркалка») указывают на эту же запись и не создают вторую.
"""

from __future__ import annotations

import re

# code, task number, title, extra spellings
CATALOG = (
    (
        "1.1",
        1,
        "Графы: два номера",
        ("1.1", "два номера", "граф", "графы", "схема"),
    ),
    (
        "1.2",
        1,
        "Графы: сумма длин дорог",
        ("1.2", "сумма длин", "зеркалка", "зеркальное задание"),
    ),
    ("1.3", 1, "Графы: сосед тупика", ("1.3", "сосед тупика", "тупик")),
    (
        "2",
        2,
        "Таблица истинности",
        ("2", "логика", "таблица истинности"),
    ),
    ("3.1", 3, "Базы данных: сколько строк", ("3.1", "сколько строк")),
    ("3.2", 3, "Базы данных: сумма оценок", ("3.2", "сумма оценок")),
    ("3.3", 3, "Базы данных: одна оценка", ("3.3", "одна оценка")),
    ("4.1", 4, "Код Фано: сумма длин", ("4.1", "сумма длин", "фано")),
    ("4.2", 4, "Код Фано: один код", ("4.2", "один код")),
    ("4.3", 4, "Код Фано: длина слова", ("4.3", "длина слова")),
    (
        "4.4",
        4,
        "Код Фано: обратное условие",
        ("4.4", "обратное фано", "обратное условие"),
    ),
    ("5", 5, "Простой алгоритм", ("5", "простой алгоритм", "алгоритм")),
    ("6", 6, "Черепаха", ("6", "черепаха")),
    (
        "7",
        7,
        "Картинка и звук",
        ("7", "картинка", "звук", "кодирование картинок"),
    ),
    ("8", 8, "Перебор слов", ("8", "перебор слов", "слова")),
    (
        "9",
        9,
        "Электронные таблицы",
        ("9", "электронные таблицы", "таблицы"),
    ),
    ("10", 10, "Поиск в тексте", ("10", "поиск в тексте")),
    (
        "11",
        11,
        "Кодирование паролей",
        ("11", "пароли", "кодирование паролей"),
    ),
    ("12", 12, "Лента исполнителя", ("12", "лента", "тьюринг")),
    ("13", 13, "IP-адреса и маска", ("13", "ip", "адреса", "маска")),
    (
        "14",
        14,
        "Системы счисления",
        ("14", "системы счисления", "перевод"),
    ),
    ("15", 15, "Отрезки на прямой", ("15", "отрезки")),
    ("16", 16, "Рекурсия", ("16", "рекурсия")),
    (
        "17",
        17,
        "Последовательность чисел",
        ("17", "последовательность"),
    ),
    ("18", 18, "Робот на поле", ("18", "робот")),
    (
        "19",
        19,
        "Игра: победа за один ход",
        ("19", "один ход", "игра"),
    ),
    ("20", 20, "Игра: ответный ход", ("20", "ответный ход")),
    ("21", 21, "Игра: второй ход", ("21", "второй ход")),
    (
        "22",
        22,
        "Процессы и ожидание",
        ("22", "процессы", "ожидание"),
    ),
    ("23", 23, "Сколько программ", ("23", "сколько программ", "программы")),
    (
        "24.1",
        24,
        "Строки: кусок от метки",
        ("24.1", "кусок от метки"),
    ),
    ("24.2", 24, "Строки: окно", ("24.2", "окно")),
    ("24.3", 24, "Строки: чётное число", ("24.3", "четное число")),
    (
        "24.4",
        24,
        "Строки: буква и цифра",
        ("24.4", "буква и цифра"),
    ),
    ("24.5", 24, "Строки: пара букв", ("24.5", "пара букв")),
    (
        "24.6",
        24,
        "Строки: правильный пример",
        ("24.6", "правильный пример"),
    ),
    ("25", 25, "Маска числа", ("25", "маска числа", "делители")),
    ("26", 26, "Файлы на диске", ("26", "файлы", "диск")),
    ("27", 27, "Две кучки точек", ("27", "кучки", "кластеры")),
)

_CODE = re.compile(r"(?<!\d)(\d{1,2}\.\d{1,2})(?!\d)")


def _norm(value) -> str:
    text = str(value or "").casefold().replace("ё", "е")
    text = re.sub(r"[^\w\s.+-]", " ", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()


def _group(task_number):
    try:
        number = int(task_number)
    except (TypeError, ValueError):
        return []
    return [row for row in CATALOG if row[1] == number]


def resolve_code(task_number, raw_name="", lesson_title="") -> str | None:
    """Код прототипа. Новую запись не придумывает."""
    group = _group(task_number)
    if not group:
        return None
    known = {row[0] for row in group}
    for text in (lesson_title, raw_name):
        match = _CODE.search(str(text or "").strip())
        if match and match.group(1) in known:
            return match.group(1)
    folded = _norm(raw_name)
    if folded:
        for code, _number, title, aliases in group:
            names = {_norm(title), _norm(code)}
            names.update(_norm(alias) for alias in aliases)
            if folded in names:
                return code
    return group[0][0]


def ensure_ege_prototypes():
    from content.models import EgeInformaticsPrototype

    if EgeInformaticsPrototype.objects.count() == len(CATALOG):
        return
    for order, (code, number, title, aliases) in enumerate(CATALOG, start=1):
        EgeInformaticsPrototype.objects.update_or_create(
            code=code,
            defaults={
                "task_number": number,
                "title": title,
                "aliases": list(aliases),
                "sort_order": order,
            },
        )


def resolve_ege_prototype(task_number, raw_name="", lesson_title=""):
    from content.models import EgeInformaticsPrototype

    code = resolve_code(task_number, raw_name, lesson_title)
    if not code:
        return None
    ensure_ege_prototypes()
    return EgeInformaticsPrototype.objects.filter(code=code).first()
