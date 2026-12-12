"""Один список прототипов ЕГЭ по информатике.

У каждого типа одно название. Старые подписи («1.1», «граф»,
«зеркалка») указывают на эту же запись и не создают вторую.
"""

from __future__ import annotations

import re

from django.db import transaction

# code, task number, title, extra spellings
CATALOG = (
    (
        "1.1",
        1,
        "Графы: два номера",
        ("1.1", "два номера", "граф", "графы", "схема", "обычное задание"),
    ),
    (
        "1.2",
        1,
        "Графы: сумма длин дорог",
        (
            "1.2",
            "сумма длин",
            "сумма длин дорог",
            "зеркалка",
            "зеркальное задание",
        ),
    ),
    ("1.3", 1, "Графы: сосед тупика", ("1.3", "сосед тупика", "тупик")),
    ("1.4", 1, "Сравнение сумм", ("1.4", "сравнение сумм")),
    (
        "1.5",
        1,
        "Графы: длина одной дороги",
        ("Длина между симметричными пунктами",),
    ),
    (
        "2",
        2,
        "Таблица истинности",
        ("2", "логика", "таблица", "таблица истинности"),
    ),
    ("2.1", 2, "Одинаковые значения F", ("2.1",)),
    ("2.2", 2, "Разные значения F", ("2.2",)),
    ("2.3", 2, "Две функции", ("2.3",)),
    ("3.1", 3, "Базы данных: сколько строк", ("3.1", "сколько строк")),
    ("3.2", 3, "Базы данных: сумма оценок", ("3.2", "сумма оценок")),
    ("3.3", 3, "Базы данных: одна оценка", ("3.3", "одна оценка")),
    (
        "4.1",
        4,
        "Обычные",
        (
            "4.1",
            "сумма длин",
            "фано",
            "Минимальная сумма длин кодов",
            "Код Фано: сумма длин",
            "обычные",
        ),
    ),
    (
        "4.2",
        4,
        "Код Фано: один код",
        ("4.2", "один код", "Кратчайшее кодовое слово"),
    ),
    (
        "4.3",
        4,
        "Слово",
        (
            "4.3",
            "длина слова",
            "Минимальная длина закодированного слова",
            "Код Фано: длина слова",
            "слово",
        ),
    ),
    (
        "4.4",
        4,
        "Авторские",
        (
            "4.4",
            "обратное фано",
            "обратное условие",
            "Код Фано: обратное условие",
            "авторские",
        ),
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
    ("25.1", 25, "Маска и кратность", ("25.1",)),
    ("25.2", 25, "Вычисления по делителям", ("25.2",)),
    (
        "25.3",
        25,
        "Делители с нужным признаком",
        ("25.3",),
    ),
    ("25.4", 25, "Количество делителей", ("25.4",)),
    ("25.5", 25, "Простые делители", ("25.5",)),
    (
        "25.6",
        25,
        "Произведение простых множителей",
        ("25.6",),
    ),
    ("25.7", 25, "Сумма со степенью", ("25.7",)),
    ("26", 26, "Файлы на диске", ("26", "файлы", "диск")),
    ("27", 27, "Две кучки точек", ("27", "кучки", "кластеры")),
)

_CODE = re.compile(r"(?<!\d)(\d{1,2}\.\d{1,2})(?!\d)")


def _norm(value) -> str:
    text = str(value or "").casefold().replace("ё", "е")
    text = re.sub(r"[^\w\s.+-]", " ", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()


def _catalog_group(task_number):
    try:
        number = int(task_number)
    except (TypeError, ValueError):
        return []
    return [row for row in CATALOG if row[1] == number]


def _db_group(task_number):
    """Живой список с сайта, включая намеренно пустые группы."""
    try:
        from django.apps import apps
        from django.db.utils import OperationalError, ProgrammingError

        if not apps.ready:
            return None
        from content.models import EgeInformaticsPrototype

        number = int(task_number)
        rows = list(
            EgeInformaticsPrototype.objects.filter(
                task_number=number
            ).order_by("sort_order", "code")
        )
    except (
        LookupError,
        OperationalError,
        ProgrammingError,
        TypeError,
        ValueError,
    ):
        return None
    return [
        (row.code, row.task_number, row.title, tuple(row.aliases or ()))
        for row in rows
    ]


def _group(task_number, *, use_db=False):
    if use_db:
        live = _db_group(task_number)
        if live is not None:
            return live
    return _catalog_group(task_number)


def _names_of(row) -> set[str]:
    code, _number, title, aliases = row
    names = {_norm(title), _norm(code)}
    names.update(_norm(alias) for alias in aliases or ())
    return names


def resolve_code(
    task_number,
    raw_name="",
    lesson_title="",
    *,
    prototype_code="",
    fallback=True,
    use_db=False,
) -> str | None:
    """Код прототипа. Новую запись не придумывает.

    fallback=True — старое поведение полки: неизвестное имя садится
    на первый тип этого номера. Импорту так нельзя: иначе все
    варианты 25-го задания слипаются в одну кучу.
    """
    group = _group(task_number, use_db=use_db)
    if not group:
        return None
    known = {row[0]: row for row in group}
    folded = _norm(raw_name)
    explicit = str(prototype_code or "").strip()
    if explicit:
        if explicit in known and (
            not folded or folded in _names_of(known[explicit])
        ):
            return explicit
        return None
    for text in (lesson_title, raw_name):
        match = _CODE.search(str(text or "").strip())
        if match and match.group(1) in known:
            return match.group(1)
    if folded:
        for row in group:
            if folded in _names_of(row):
                return row[0]
    if fallback:
        return group[0][0]
    return None


def archive_prototype_from_catalog(group, *, name="", code=""):
    """Match an explicitly named prototype within a single EGE number."""
    folded = _norm(name)
    matches = [
        row
        for row in group
        if folded
        and folded
        in _names_of((row.code, row.task_number, row.title, row.aliases))
    ]
    if code:
        selected = next((row for row in group if row.code == code), None)
        if not folded or selected in matches:
            return selected
        return None
    if len(matches) == 1:
        return matches[0]
    return None


def resolve_ege_prototype(
    task_number,
    raw_name="",
    lesson_title="",
    *,
    prototype_code="",
    fallback=True,
):
    from content.models import EgeInformaticsPrototype

    code = resolve_code(
        task_number,
        raw_name,
        lesson_title,
        prototype_code=prototype_code,
        fallback=fallback,
        use_db=True,
    )
    if not code:
        return None
    return EgeInformaticsPrototype.objects.filter(code=code).first()


def _clean_title(raw) -> str:
    from content.task_archive import TaskArchiveError

    text = str(raw or "").strip()
    if not _norm(text) or _CODE.fullmatch(text):
        raise TaskArchiveError("Напишите название прототипа словами.")
    return text[:80]


def _row_by_code(code, *, lock=False):
    from content.models import EgeInformaticsPrototype
    from content.task_archive import TaskArchiveError

    key = str(code or "").strip()
    if not key:
        raise TaskArchiveError("Выберите прототип.")
    rows = EgeInformaticsPrototype.objects.filter(code=key)
    if lock:
        rows = rows.select_for_update()
    row = rows.first()
    if row is None:
        raise TaskArchiveError("Прототип не найден.", status=404)
    return row


def next_prototype_code(task_number) -> str:
    from content.models import EgeInformaticsPrototype
    from content.task_archive import TaskArchiveError

    try:
        number = int(task_number)
    except (TypeError, ValueError):
        raise TaskArchiveError("Номер задания начинается с 1.") from None
    if number < 1 or number > 27:
        raise TaskArchiveError("Номер задания ЕГЭ — от 1 до 27.")
    used = set(
        EgeInformaticsPrototype.objects.filter(task_number=number).values_list(
            "code", flat=True
        )
    )
    for index in range(1, 100):
        candidate = f"{number}.{index}"
        if candidate not in used and len(candidate) <= 8:
            return candidate
    raise TaskArchiveError("Слишком много прототипов у этого задания.")


def serialize_ege_prototype(row, *, card_count=None) -> dict:
    if card_count is None:
        card_count = row.archive_items.filter(removed_at__isnull=True).count()
    return {
        "code": row.code,
        "task_number": row.task_number,
        "title": row.title,
        "sort_order": row.sort_order,
        "card_count": card_count,
    }


def _validate_live_title(number, title, *, exclude=None):
    """Одинаковые живые названия на одном номере ЕГЭ нельзя.

    Старые подписи, код и шаблон каталога не считаются занятыми.
    На другом номере то же имя можно.
    """
    from content.models import EgeInformaticsPrototype
    from content.task_archive import TaskArchiveError

    rows = EgeInformaticsPrototype.objects.filter(task_number=number)
    if exclude is not None:
        rows = rows.exclude(pk=exclude)
    folded = _norm(title)
    for row in rows:
        if _norm(row.title) == folded:
            raise TaskArchiveError("Такое название уже есть у этого задания.")


def create_ege_prototype(task_number, title):
    from django.db import IntegrityError

    from content.models import EgeInformaticsPrototype
    from content.task_archive import TaskArchiveError

    try:
        number = int(task_number)
    except (TypeError, ValueError):
        raise TaskArchiveError("Номер задания начинается с 1.") from None
    if number < 1 or number > 27:
        raise TaskArchiveError("Номер задания ЕГЭ — от 1 до 27.")
    name = _clean_title(title)
    _validate_live_title(number, name)
    last = (
        EgeInformaticsPrototype.objects.filter(task_number=number)
        .order_by("-sort_order")
        .first()
    )
    order = (last.sort_order + 1) if last else number * 10
    code = next_prototype_code(number)
    try:
        return EgeInformaticsPrototype.objects.create(
            code=code,
            task_number=number,
            title=name,
            aliases=[],
            sort_order=order,
        )
    except IntegrityError as exc:
        raise TaskArchiveError(
            "Такое название уже есть у этого задания."
        ) from exc


@transaction.atomic
def rename_ege_prototype(code, title):
    from django.db import IntegrityError

    from content.models import TaskArchiveItem
    from content.task_archive import TaskArchiveError

    row = _row_by_code(code, lock=True)
    name = _clean_title(title)
    _validate_live_title(row.task_number, name, exclude=row.pk)
    old = row.title
    if old == name:
        return row
    aliases = [str(item) for item in (row.aliases or [])]
    if old not in aliases:
        aliases.append(old)
    row.title = name
    row.aliases = aliases
    try:
        row.save(update_fields=["title", "aliases"])
    except IntegrityError as exc:
        raise TaskArchiveError(
            "Такое название уже есть у этого задания."
        ) from exc
    TaskArchiveItem.objects.filter(prototype=row).update(prototype_name=name)
    return row


def _rewrite_prototype_order(siblings):
    for order, item in enumerate(siblings, start=1):
        if item.sort_order != order:
            item.sort_order = order
            item.save(update_fields=["sort_order"])


def move_ege_prototype(code, direction: str):
    from content.models import EgeInformaticsPrototype
    from content.task_archive import TaskArchiveError

    row = _row_by_code(code)
    step = str(direction or "").strip().lower()
    if step not in ("up", "down"):
        raise TaskArchiveError("Сдвиг только вверх или вниз.")
    siblings = list(
        EgeInformaticsPrototype.objects.filter(
            task_number=row.task_number
        ).order_by("sort_order", "code")
    )
    index = next(idx for idx, item in enumerate(siblings) if item.pk == row.pk)
    other_index = index - 1 if step == "up" else index + 1
    if 0 <= other_index < len(siblings):
        siblings[index], siblings[other_index] = (
            siblings[other_index],
            siblings[index],
        )
    _rewrite_prototype_order(siblings)
    return _row_by_code(row.code)


@transaction.atomic
def place_ege_prototype(code, index):
    """Поставить прототип на место index среди типов того же номера."""
    from content.models import EgeInformaticsPrototype
    from content.task_archive import TaskArchiveError

    row = _row_by_code(code, lock=True)
    try:
        target = int(index)
    except (TypeError, ValueError):
        raise TaskArchiveError("Укажите место в списке.") from None
    siblings = list(
        EgeInformaticsPrototype.objects.select_for_update()
        .filter(task_number=row.task_number)
        .order_by("sort_order", "code")
    )
    current = next(
        idx for idx, item in enumerate(siblings) if item.pk == row.pk
    )
    if target < 0 or target >= len(siblings):
        raise TaskArchiveError("Так далеко в списке нет места.")
    if current != target:
        item = siblings.pop(current)
        siblings.insert(target, item)
        _rewrite_prototype_order(siblings)
    return _row_by_code(row.code)


@transaction.atomic
def delete_ege_prototype(code):
    from content.models import TaskArchiveItem
    from content.task_archive import hide_archive_items

    row = _row_by_code(code, lock=True)
    linked = TaskArchiveItem.objects.filter(prototype=row)
    hidden = hide_archive_items(linked)
    # PROTECT on TaskArchiveItem.prototype: unlink first, keep the name.
    TaskArchiveItem.objects.filter(prototype=row).update(prototype=None)
    title = row.title
    row.delete()
    return {"ok": True, "hidden_cards": hidden, "title": title}


@transaction.atomic
def clear_ege_prototypes(task_number):
    """Убрать все прототипы выбранного номера ЕГЭ."""
    from content.models import EgeInformaticsPrototype, TaskArchiveItem
    from content.task_archive import TaskArchiveError, hide_archive_items

    try:
        number = int(task_number)
    except (TypeError, ValueError):
        raise TaskArchiveError("Номер задания начинается с 1.") from None
    if number < 1 or number > 27:
        raise TaskArchiveError("Номер задания ЕГЭ — от 1 до 27.")
    rows = list(
        EgeInformaticsPrototype.objects.select_for_update()
        .filter(task_number=number)
        .order_by("sort_order", "code")
    )
    if not rows:
        raise TaskArchiveError("У этого номера нет прототипов.")
    ids = [row.pk for row in rows]
    linked = TaskArchiveItem.objects.filter(prototype_id__in=ids)
    hidden = hide_archive_items(linked)
    TaskArchiveItem.objects.filter(prototype_id__in=ids).update(prototype=None)
    EgeInformaticsPrototype.objects.filter(pk__in=ids).delete()
    return {
        "ok": True,
        "deleted": len(rows),
        "hidden_cards": hidden,
        "task_number": number,
    }
