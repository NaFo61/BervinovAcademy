"""Разбор номера ЕГЭ и названия прототипа без сваливания в первый тип."""

from content.ege_prototypes import resolve_code


def test_known_alias_still_maps():
    assert resolve_code(1, "зеркалка") == "1.2"
    assert resolve_code(1, "Обычное задание") == "1.1"
    assert resolve_code(1, "граф") == "1.1"
    assert resolve_code(4, "фано") == "4.1"
    assert resolve_code(4, "Обычные") == "4.1"
    assert resolve_code(4, "Слово") == "4.3"
    assert resolve_code(4, "Авторские") == "4.4"
    assert resolve_code(4, "Код Фано: сумма длин") == "4.1"
    assert resolve_code(4, "Код Фано: длина слова") == "4.3"
    assert resolve_code(4, "Код Фано: обратное условие") == "4.4"


def test_code_in_title_maps():
    assert resolve_code(1, "вопрос", lesson_title="1.2 Вопрос 1") == "1.2"


def test_zip_names_map_when_catalog_has_them():
    assert (
        resolve_code(
            25,
            "Маска и кратность",
            prototype_code="25.1",
            fallback=False,
        )
        == "25.1"
    )
    assert (
        resolve_code(
            2,
            "Одинаковые значения F",
            prototype_code="2.1",
            fallback=False,
        )
        == "2.1"
    )
    assert (
        resolve_code(
            1,
            "Сравнение сумм",
            prototype_code="1.4",
            fallback=False,
        )
        == "1.4"
    )
    assert (
        resolve_code(
            1,
            "Сумма длин дорог",
            prototype_code="1.3",
            fallback=False,
        )
        is None
    )


def test_catalog_fallback_still_used_outside_import():
    assert resolve_code(25, "неизвестный тип") == "25"
    assert resolve_code(2, "что угодно") == "2"


def test_matching_code_and_name_bind():
    assert (
        resolve_code(
            1,
            "Зеркальное задание",
            prototype_code="1.2",
            fallback=False,
        )
        == "1.2"
    )
    assert (
        resolve_code(
            1,
            "",
            prototype_code="1.1",
            fallback=False,
        )
        == "1.1"
    )
