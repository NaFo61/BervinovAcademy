import pytest

from users.check_student_cleanup import (
    delete_obvious_check_students,
    delete_seed_academy_students,
    is_obvious_check_student,
    is_seed_academy_student,
)
from users.models import User

from .conftest import make_user


def _person(**kwargs):
    data = {
        "role": "student",
        "is_staff": False,
        "is_superuser": False,
        "email": "",
        "phone": "",
        "first_name": "",
        "last_name": "",
    }
    data.update(kwargs)

    class Person:
        pass

    person = Person()
    for key, value in data.items():
        setattr(person, key, value)
    return person


def test_example_com_student_is_obvious():
    person = _person(
        email="boardcheck.8491332f@example.com",
        first_name="Проверка",
        last_name="Фото",
    )
    assert is_obvious_check_student(person) is True


def test_other_example_com_student_is_obvious():
    person = _person(
        email="scratch@example.com",
        first_name="Тест",
        last_name="Ящик",
    )
    assert is_obvious_check_student(person) is True


def test_check_name_without_email_is_obvious():
    person = _person(first_name="Проверка", last_name="Доски")
    assert is_obvious_check_student(person) is True


def test_picture_check_name_is_obvious_only_without_live_email():
    nameless = _person(first_name="Picture", last_name="Check")
    live = _person(
        email="photo@gmail.com",
        first_name="Picture",
        last_name="Check",
    )
    assert is_obvious_check_student(nameless) is True
    assert is_obvious_check_student(live) is False


def test_real_people_and_seed_names_stay():
    cases = [
        _person(
            email="levaspal@yandex.ru",
            first_name="Лев",
            last_name="Макаров",
        ),
        _person(
            email="arinabueva6@gmail.com",
            first_name="Арина",
            last_name="Буева",
        ),
        _person(
            email="student9@academy.com",
            first_name="Кирилл",
            last_name="Павлов",
        ),
        _person(
            email="student10@academy.com",
            first_name="Вика",
            last_name="Зайцева",
        ),
        _person(first_name="Захар", last_name="Галас"),
        _person(first_name="Егор", last_name="Старцев"),
        _person(
            email="kirill@example.com",
            first_name="Кирилл",
            last_name="Павлов",
        ),
        _person(
            role="mentor",
            email="boardcheck.mentor@example.com",
            first_name="Проверка",
            last_name="Ментор",
        ),
    ]
    assert all(is_obvious_check_student(person) is False for person in cases)


@pytest.mark.django_db
def test_cleanup_deletes_only_obvious_students():
    make_user(
        email="boardcheck.8491332f@example.com",
        first_name="Проверка",
        last_name="Фото",
        phone="+79001000001",
    )
    make_user(
        email="picture-check-59fa59@example.com",
        first_name="Picture",
        last_name="Check",
        phone="+79001000002",
    )
    make_user(
        email="scratch@example.com",
        first_name="Тест",
        last_name="Ящик",
        phone="+79001000003",
    )
    User.objects.create_user(
        email=None,
        phone=None,
        password="password",
        first_name="Проверка",
        last_name="Доски",
        vk_id=91001,
        role="student",
    )
    make_user(
        email="levaspal@yandex.ru",
        first_name="Лев",
        last_name="Макаров",
        phone="+79001000011",
    )
    make_user(
        email="arinabueva6@gmail.com",
        first_name="Арина",
        last_name="Буева",
        phone="+79001000012",
    )
    make_user(
        email="student9@academy.com",
        first_name="Кирилл",
        last_name="Павлов",
        phone="+79001000013",
    )
    make_user(
        email="photo@gmail.com",
        first_name="Проверка",
        last_name="Фото",
        phone="+79001000014",
    )
    User.objects.create_user(
        email=None,
        phone=None,
        password="password",
        first_name="Захар",
        last_name="Галас",
        yandex_id="ya-zahar-keep",
        role="student",
    )
    make_user(
        email="boardcheck.mentor@example.com",
        first_name="Проверка",
        last_name="Ментор",
        phone="+79001000021",
        role="mentor",
    )

    first = delete_obvious_check_students()
    second = delete_obvious_check_students()

    emails = set(User.objects.values_list("email", flat=True))
    assert "boardcheck.8491332f@example.com" not in emails
    assert "picture-check-59fa59@example.com" not in emails
    assert "scratch@example.com" not in emails
    assert not User.objects.filter(
        first_name="Проверка", last_name="Доски"
    ).exists()
    assert "levaspal@yandex.ru" in emails
    assert "arinabueva6@gmail.com" in emails
    assert "student9@academy.com" in emails
    assert "photo@gmail.com" in emails
    assert "boardcheck.mentor@example.com" in emails
    assert User.objects.filter(first_name="Захар", last_name="Галас").exists()
    assert len(first["deleted"]) == 4
    assert second["deleted"] == []
    assert any("Захар Галас" in row for row in first["kept_no_contact"])


SEED_ROWS = (
    ("Артём", "Белов", "student1@academy.com"),
    ("Дарья", "Козлова", "student2@academy.com"),
    ("Илья", "Морозов", "student3@academy.com"),
    ("Софья", "Новикова", "student4@academy.com"),
    ("Егор", "Савельев", "student5@academy.com"),
    ("Алина", "Фролова", "student6@academy.com"),
    ("Максим", "Гусев", "student7@academy.com"),
    ("Полина", "Ершова", "student8@academy.com"),
    ("Кирилл", "Павлов", "student9@academy.com"),
    ("Вика", "Зайцева", "student10@academy.com"),
)


def test_ten_seed_emails_are_selected():
    for first_name, last_name, email in SEED_ROWS:
        person = _person(
            email=email,
            first_name=first_name,
            last_name=last_name,
        )
        assert is_seed_academy_student(person) is True


def test_seed_email_match_ignores_case():
    person = _person(
        email="Student3@Academy.com",
        first_name="Илья",
        last_name="Морозов",
    )
    assert is_seed_academy_student(person) is True


def test_seed_cleanup_does_not_select_anyone_else():
    cases = [
        _person(
            email="levaspal@yandex.ru",
            first_name="Лев",
            last_name="Макаров",
        ),
        _person(
            email="arinabueva6@gmail.com",
            first_name="Арина",
            last_name="Буева",
        ),
        _person(first_name="Захар", last_name="Галас"),
        _person(first_name="Егор", last_name="Старцев"),
        _person(
            email="student5@academy.com",
            first_name="Егор",
            last_name="Старцев",
        ),
        _person(
            email="student1@academy.com",
            first_name="Лев",
            last_name="Макаров",
        ),
        _person(
            email="egor.savelyev@gmail.com",
            first_name="Егор",
            last_name="Савельев",
        ),
        _person(
            email="kirill.pavlov@gmail.com",
            first_name="Кирилл",
            last_name="Павлов",
        ),
        _person(
            email="zoya@gmail.com",
            first_name="Зоя",
            last_name="Зайцева",
        ),
        _person(
            email="student11@academy.com",
            first_name="Лишний",
            last_name="Посев",
        ),
        _person(
            email="student1@academy.com",
            first_name="Артём",
            last_name="Белов",
            role="mentor",
        ),
        _person(
            email="student2@academy.com",
            first_name="Дарья",
            last_name="Козлова",
            is_staff=True,
        ),
        _person(
            email="not-a-student@academy.com",
            first_name="Свой",
            last_name="Человек",
        ),
    ]
    assert all(is_seed_academy_student(person) is False for person in cases)


@pytest.mark.django_db
def test_seed_cleanup_deletes_only_the_ten_emails():
    for index, (first_name, last_name, email) in enumerate(SEED_ROWS, start=1):
        make_user(
            email=email,
            first_name=first_name,
            last_name=last_name,
            phone=f"+790030000{index:02d}",
        )
    make_user(
        email="levaspal@yandex.ru",
        first_name="Лев",
        last_name="Макаров",
        phone="+79003000101",
    )
    make_user(
        email="arinabueva6@gmail.com",
        first_name="Арина",
        last_name="Буева",
        phone="+79003000102",
    )
    User.objects.create_user(
        email=None,
        phone=None,
        password="password",
        first_name="Захар",
        last_name="Галас",
        yandex_id="ya-zahar-seed-keep",
        role="student",
    )
    User.objects.create_user(
        email=None,
        phone=None,
        password="password",
        first_name="Егор",
        last_name="Старцев",
        vk_id=91011,
        role="student",
    )
    make_user(
        email="student11@academy.com",
        first_name="Лишний",
        last_name="Посев",
        phone="+79003000111",
    )
    make_user(
        email="egor.savelyev@gmail.com",
        first_name="Егор",
        last_name="Савельев",
        phone="+79003000112",
    )
    make_user(
        email="kirill.pavlov@gmail.com",
        first_name="Кирилл",
        last_name="Павлов",
        phone="+79003000113",
    )
    make_user(
        email="mentor1@academy.com",
        first_name="Ментор",
        last_name="Курса",
        phone="+79003000121",
        role="mentor",
    )

    first = delete_seed_academy_students()
    second = delete_seed_academy_students()

    emails = set(User.objects.values_list("email", flat=True))
    for _, _, email in SEED_ROWS:
        assert email not in emails
    assert "levaspal@yandex.ru" in emails
    assert "arinabueva6@gmail.com" in emails
    assert "student11@academy.com" in emails
    assert "egor.savelyev@gmail.com" in emails
    assert "kirill.pavlov@gmail.com" in emails
    assert "mentor1@academy.com" in emails
    assert User.objects.filter(first_name="Захар", last_name="Галас").exists()
    assert User.objects.filter(first_name="Егор", last_name="Старцев").exists()
    assert len(first["deleted"]) == 10
    assert first["blocked"] == []
    assert first["skipped"] == []
    assert second["deleted"] == []


@pytest.mark.django_db
def test_seed_cleanup_skips_real_name_and_non_student():
    make_user(
        email="student1@academy.com",
        first_name="Лев",
        last_name="Макаров",
        phone="+79003000201",
    )
    make_user(
        email="student2@academy.com",
        first_name="Дарья",
        last_name="Козлова",
        phone="+79003000202",
        role="mentor",
    )

    result = delete_seed_academy_students()

    emails = set(User.objects.values_list("email", flat=True))
    assert "student1@academy.com" in emails
    assert "student2@academy.com" in emails
    assert result["deleted"] == []
    assert len(result["skipped"]) == 2
