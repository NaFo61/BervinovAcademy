"""Архив заданий: полка, выдача нескольким ученикам, снимок ответа."""

from io import BytesIO
import json
import zipfile

from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
import pytest
from rest_framework.test import APIClient

from communication.models import UserNotification
from content.ege_prototypes import CATALOG
from content.models import (
    EgeInformaticsPrototype,
    LessonShortAnswer,
    LessonTheory,
    TaskArchiveItem,
)
from content.task_archive import (
    DEFAULT_ARCHIVE_PAGE_SIZE,
    ensure_course_archive,
    shelf_label,
)
from education.models import Enrollment
from users.models import User


@pytest.fixture(autouse=True)
def ege_catalog(db):
    EgeInformaticsPrototype.objects.bulk_create(
        [
            EgeInformaticsPrototype(
                code=code,
                task_number=number,
                title=title,
                aliases=list(aliases),
                sort_order=order,
            )
            for order, (code, number, title, aliases) in enumerate(CATALOG, 1)
        ],
        ignore_conflicts=True,
    )


def _student(email, phone, first_name):
    return User.objects.create_user(
        email=email,
        phone=phone,
        password="password",
        first_name=first_name,
        last_name="Ученик",
        role="student",
    )


def _enroll(user, course):
    return Enrollment.objects.create(user=user, course=course)


@pytest.fixture
def graph_lessons(module):
    LessonTheory.objects.create(
        module=module,
        title="1.2 Теория. Зеркальное задание",
        content="<p>Зеркало</p>",
        order_index=1,
    )
    LessonTheory.objects.create(
        module=module,
        title="1.1 Теория. Обычное задание",
        content="<p>Обычное</p>",
        order_index=2,
    )
    mirror = LessonShortAnswer.objects.create(
        module=module,
        title="1.2 Вопрос 1",
        question_text="Сколько дорог у зеркала?",
        correct_answer="4",
        order_index=3,
    )
    plain = LessonShortAnswer.objects.create(
        module=module,
        title="1.1 Вопрос 1",
        question_text="Обычный вопрос",
        correct_answer="2",
        order_index=4,
    )
    return mirror, plain


@pytest.fixture
def classmates(course, student_user):
    second = _student("second-archive@academy.com", "+79007000002", "Второй")
    third = _student("third-archive@academy.com", "+79007000003", "Третий")
    _enroll(student_user, course)
    _enroll(second, course)
    _enroll(third, course)
    return student_user, second, third


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.mark.django_db
def test_archive_lists_course_tasks_and_keeps_edits(course, graph_lessons):
    created = ensure_course_archive(course)
    assert created == 2
    assert ensure_course_archive(course) == 0
    mirror = course.task_archive_items.get(prototype__code="1.2")
    assert mirror.prototype_name == "Графы: сумма длин дорог"
    assert mirror.short_title == "Вопрос 1"
    assert mirror.body == "Сколько дорог у зеркала?"
    assert shelf_label(mirror.task_number, mirror.prototype_name) == (
        "1 задание Графы: сумма длин дорог"
    )
    plain = course.task_archive_items.get(prototype__code="1.1")
    assert plain.task_number == 1
    mirror.body = "Новый текст зеркалки"
    mirror.save(update_fields=["body"])
    ensure_course_archive(course)
    mirror.refresh_from_db()
    assert mirror.body == "Новый текст зеркалки"


@pytest.mark.django_db
def test_course_archive_does_not_guess_prototype(
    course, module, graph_lessons
):
    LessonShortAnswer.objects.create(
        module=module,
        title="1.99 Неизвестный тип",
        question_text="Вопрос",
        correct_answer="1",
    )
    LessonShortAnswer.objects.create(
        module=module,
        title="Задание без номера и типа",
        question_text="Другой вопрос",
        correct_answer="2",
    )
    assert ensure_course_archive(course) == 2
    assert set(
        course.task_archive_items.values_list("prototype__code", flat=True)
    ) == {"1.1", "1.2"}


@pytest.mark.django_db
def test_assign_two_students_and_freeze_submitted_attempt(
    course, mentor_user, graph_lessons, classmates
):
    first, second, third = classmates
    mentor = _client(mentor_user)
    archive_url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    listed = mentor.get(archive_url)
    assert listed.status_code == 200
    mirror = next(
        row for row in listed.json() if row["prototype_code"] == "1.2"
    )
    assert mirror["shelf_label"] == "1 задание Графы: сумма длин дорог"
    assert mirror["prototype_title"] == "Графы: сумма длин дорог"

    denied = _client(first).get(archive_url)
    assert denied.status_code == 403

    edited = mentor.patch(
        f"{archive_url}{mirror['public_id']}/",
        {"body": "Текст до сдачи"},
        format="json",
    )
    assert edited.status_code == 200
    assert edited.json()["body"] == "Текст до сдачи"

    everyone = mentor.post(
        f"{archive_url}assign/",
        {
            "item_public_id": mirror["public_id"],
            "student_public_ids": [
                str(first.public_id),
                str(second.public_id),
                str(third.public_id),
            ],
        },
        format="json",
    )
    assert everyone.status_code == 400

    assigned = mentor.post(
        f"{archive_url}assign/",
        {
            "item_public_id": mirror["public_id"],
            "student_public_ids": [
                str(first.public_id),
                str(second.public_id),
            ],
        },
        format="json",
    )
    assert assigned.status_code == 201
    assert assigned.json()["created"] == 2
    notes = UserNotification.objects.filter(
        kind=UserNotification.Kind.TASK_ASSIGNED
    )
    assert notes.count() == 2
    assert set(notes.values_list("user_id", flat=True)) == {
        first.id,
        second.id,
    }
    assert all(note.action_path.startswith("/learn?") for note in notes)
    assert "given=" in notes.first().action_path

    given = _client(first).get(
        f"/api/mentoring/given-tasks/?course={course.public_id}"
    )
    assert given.status_code == 200
    assert len(given.json()) == 1
    assert given.json()[0]["shelf_label"] == (
        "1 задание Графы: сумма длин дорог"
    )
    assert given.json()[0]["body"] == "Текст до сдачи"
    assignment_id = given.json()[0]["public_id"]

    hidden = _client(third).get(f"/api/mentoring/given-tasks/{assignment_id}/")
    assert hidden.status_code == 404

    mentor.patch(
        f"{archive_url}{mirror['public_id']}/",
        {"body": "Текст после правки"},
        format="json",
    )
    open_detail = _client(second).get(
        f"/api/mentoring/given-tasks/{_open_id(second)}/"
    )
    assert open_detail.status_code == 200
    assert open_detail.json()["body"] == "Текст после правки"

    submitted = _client(first).post(
        f"/api/mentoring/given-tasks/{assignment_id}/submit/",
        {"answer": "4"},
        format="json",
    )
    assert submitted.status_code == 200
    assert submitted.json()["status"] == "submitted"
    assert submitted.json()["body"] == "Текст после правки"

    mentor.patch(
        f"{archive_url}{mirror['public_id']}/",
        {"body": "Уже после сдачи"},
        format="json",
    )
    frozen = _client(first).get(f"/api/mentoring/given-tasks/{assignment_id}/")
    assert frozen.json()["body"] == "Текст после правки"
    assert frozen.json()["answer"] == "4"
    still_open = _client(second).get(
        f"/api/mentoring/given-tasks/{_open_id(second)}/"
    )
    assert still_open.json()["body"] == "Уже после сдачи"

    again = _client(first).post(
        f"/api/mentoring/given-tasks/{assignment_id}/submit/",
        {"answer": "9"},
        format="json",
    )
    assert again.status_code == 400


def _open_id(student):
    from content.models import StudentTaskAssignment

    return str(StudentTaskAssignment.objects.get(student=student).public_id)


@pytest.mark.django_db
def test_kege_archive_card_links_course_and_assigns_one_student(
    course, module, mentor_user, student_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    _enroll(student_user, course)
    mentor = _client(mentor_user)
    learner = _client(student_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    data = {
        "task_number": 2,
        "prototype_name": "Таблица истинности",
        "short_title": "Найти путь",
        "body": "Условие",
        "answer_key": "27",
        "solution_text": "<p>Разбор</p>",
        "kege_number": "#000123",
    }
    created = mentor.post(url, data, format="json")
    assert created.status_code == 201
    assert created.json()["kege_number"] == "123"
    item_id = created.json()["public_id"]
    item_url = f"{url}{item_id}/"
    assert (
        mentor.post(
            url, {**data, "kege_number": "123"}, format="json"
        ).status_code
        == 409
    )

    buffer = BytesIO()
    Image.new("RGB", (4, 4), "white").save(buffer, format="PNG")
    image = mentor.post(
        item_url + "attachments/",
        {
            "file": SimpleUploadedFile(
                "graph.png", buffer.getvalue(), content_type="image/png"
            )
        },
        format="multipart",
    )
    assert image.status_code == 201
    assert mentor.get(item_url).json()["attachments"] == [image.json()]

    linked = mentor.post(item_url, {"module": module.public_id}, format="json")
    assert linked.status_code == 201
    lesson_id = linked.json()["public_id"]
    assert (
        mentor.post(
            item_url, {"module": module.public_id}, format="json"
        ).json()["public_id"]
        == lesson_id
    )
    assert len(mentor.get(url).json()) == 1

    assigned = mentor.post(
        url + "assign/",
        {
            "item_public_id": item_id,
            "student_public_ids": [str(student_user.public_id)],
        },
        format="json",
    )
    assert assigned.status_code == 201
    assignment_id = assigned.json()["assignments"][0]["public_id"]
    assignment_url = f"/api/mentoring/given-tasks/{assignment_id}/"
    assert (
        mentor.patch(
            item_url,
            {"body": "Обновлённое условие", "answer_key": "42"},
            format="json",
        ).status_code
        == 200
    )
    lesson = learner.get(f"/api/content/short-answers/{lesson_id}/").json()
    homework = learner.get(assignment_url).json()
    assert lesson["question_text"] == homework["body"] == "Обновлённое условие"
    assert (
        homework["attachments"][0]["name"]
        == lesson["attachments"][0]["name"]
        == "graph.png"
    )
    assert "reference_solution" not in homework
    assert lesson["reference_solution"] is None

    for attempt in range(1, 4):
        wrong = learner.post(
            assignment_url + "submit/", {"answer": "27"}, format="json"
        ).json()
        assert wrong["status"] == "open"
        assert wrong["wrong_attempts"] == attempt
        assert ("reference_solution" in wrong) == (attempt == 3)
    right = learner.post(
        assignment_url + "submit/", {"answer": "42"}, format="json"
    ).json()
    assert right["status"] == "submitted"
    assert right["reference_solution"] == {
        "answer": "42",
        "text": "<p>Разбор</p>",
    }
    checked = learner.post(
        "/api/progress/short-answer/",
        {"question": lesson_id, "answer": "42"},
        format="json",
    )
    assert checked.json()["is_correct"]


@pytest.mark.django_db
def test_teacher_can_add_archive_card(course, mentor_user):
    client = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    created = client.post(
        url,
        {
            "task_number": 1,
            "prototype_name": "зеркалка",
            "short_title": "Своя карточка",
            "body": "Условие",
            "answer_key": "7",
        },
        format="json",
    )
    assert created.status_code == 201
    assert created.json()["prototype_code"] == "1.2"
    assert created.json()["shelf_label"] == (
        "1 задание Графы: сумма длин дорог"
    )
    assert created.json()["answer_key"] == "7"


def _png_bytes():
    buffer = BytesIO()
    Image.new("RGB", (4, 4), "blue").save(buffer, format="PNG")
    return buffer.getvalue()


@pytest.mark.django_db
def test_explanation_page_keeps_text_and_picture(
    course, module, mentor_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    mentor = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    created = mentor.post(
        url,
        {
            "task_number": 4,
            "prototype_name": "Код Фано: сумма длин",
            "short_title": "Разбор",
            "body": "<p>Условие со <strong>схемой</strong></p>",
            "answer_key": "15",
            "solution_text": "<p>Ответ 15</p>",
            "explanation_html": "<p>Сначала считаем степени.</p>",
        },
        format="json",
    )
    assert created.status_code == 201
    item_id = created.json()["public_id"]
    assert created.json()["explanation_blocks"][0]["type"] == "text"
    assert "степени" in created.json()["explanation_blocks"][0]["html"]
    item_url = f"{url}{item_id}/"
    image = mentor.post(
        item_url + "attachments/",
        {
            "file": SimpleUploadedFile(
                "scheme.png", _png_bytes(), content_type="image/png"
            )
        },
        format="multipart",
    )
    assert image.status_code == 201
    picture = image.json()["public_id"]
    saved = mentor.patch(
        item_url,
        {
            "explanation_blocks": [
                {
                    "type": "text",
                    "html": "<p>Сначала считаем степени.</p>",
                },
                {"type": "image", "attachment_id": picture, "caption": "Граф"},
            ]
        },
        format="json",
    )
    assert saved.status_code == 200
    blocks = saved.json()["explanation_blocks"]
    assert blocks[1]["caption"] == "Граф"
    assert blocks[1]["url"]
    foreign = mentor.patch(
        item_url,
        {
            "explanation_blocks": [
                {"type": "image", "attachment_id": course.public_id}
            ]
        },
        format="json",
    )
    assert foreign.status_code == 400

    linked = mentor.post(item_url, {"module": module.public_id}, format="json")
    assert linked.status_code == 201
    assert linked.json()["module_title"] == module.title
    lesson = mentor.get(
        f"/api/content/short-answers/{linked.json()['public_id']}/"
    ).json()
    assert lesson["question_text"].startswith("<p>Условие")
    assert lesson["explanation_blocks"][1]["caption"] == "Граф"


@pytest.mark.django_db
def test_import_batch_lands_in_archive_not_in_course(
    course, mentor_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    mentor = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/import/"
    questions = {
        "lessons": [
            {
                "type": "theory",
                "title": "1.1 Теория. Два номера",
                "content": "<p>Якорь</p>",
            },
            {
                "type": "short_answer",
                "title": "1.1 Вопрос 1",
                "question_text": "Какие номера?",
                "correct_answer": "12",
                "solution_text": "<p>12</p>",
            },
        ]
    }
    manifest = {
        "pack_id": "demo-pack",
        "course_slug": "another-course",
        "module_title": "Задание 1",
    }
    archive = tmp_path / "pack.zip"
    with zipfile.ZipFile(archive, "w") as bundle:
        bundle.writestr("manifest.json", json.dumps(manifest))
        bundle.writestr("questions.json", json.dumps(questions))
    before = LessonShortAnswer.objects.count()
    uploaded = mentor.post(
        url,
        {"archive": SimpleUploadedFile("pack.zip", archive.read_bytes())},
        format="multipart",
    )
    assert uploaded.status_code == 200, uploaded.json()
    assert uploaded.json()["created"] == 2
    assert LessonShortAnswer.objects.count() == before
    again = mentor.post(
        url,
        {"archive": SimpleUploadedFile("pack.zip", archive.read_bytes())},
        format="multipart",
    )
    assert again.status_code == 200
    assert again.json()["created"] == 0
    assert again.json()["updated"] == 2
    rows = mentor.get(url.replace("import/", "")).json()
    question = next(row for row in rows if row["short_title"] == "Вопрос 1")
    assert question["task_number"] == 1
    assert question["prototype_code"] == "1.1"
    assert question["prototype_name"] == "Графы: два номера"
    assert question["answer_key"] == "12"
    assert question["solution_text"] == "<p>12</p>"
    theory = next(row for row in rows if "Два номера" in row["short_title"])
    assert "Якорь" in theory["explanation_blocks"][0]["html"]


@pytest.mark.django_db
def test_import_tasks_file_with_picture(
    course, mentor_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    image = tmp_path / "graph.png"
    image.write_bytes(_png_bytes())
    tasks = {
        "tasks": [
            {
                "import_key": "roads",
                "task_number": 3,
                "prototype_name": "сколько строк",
                "short_title": "Дороги",
                "body": "<p>Условие</p>",
                "answer_key": "8",
                "solution_text": "<p>Восемь</p>",
                "explanation_html": '<p>Схема</p><img src="images/graph.png">',
                "images": ["graph.png"],
            }
        ]
    }
    archive = tmp_path / "tasks.zip"
    with zipfile.ZipFile(archive, "w") as bundle:
        bundle.writestr("tasks.json", json.dumps(tasks))
        bundle.write(image, "images/graph.png")
    mentor = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/import/"
    uploaded = mentor.post(
        url,
        {"archive": SimpleUploadedFile("tasks.zip", archive.read_bytes())},
        format="multipart",
    )
    assert uploaded.status_code == 200, uploaded.json()
    item = mentor.get(
        f"/api/mentoring/courses/{course.public_id}/task-archive/"
    ).json()[0]
    assert item["short_title"] == "Дороги"
    assert item["solution_text"] == "<p>Восемь</p>"
    html = item["explanation_blocks"][0]["html"]
    picture = item["attachments"][0]
    assert picture["name"] == "graph.png"
    assert picture["url"].split("/media/", 1)[-1] in html
    assert item["prototype_code"] == "3.1"
    assert item["prototype_title"] == "Базы данных: сколько строк"


def _practice_zip(tmp_path, rows):
    archive = tmp_path / "practice.zip"
    tasks = []
    for index, row in enumerate(rows, start=1):
        card = {
            "import_key": row.get("import_key") or f"card-{index:02d}",
            "task_number": row["task_number"],
            "short_title": row["short_title"],
            "body": row.get("body") or f"<p>{row['short_title']}</p>",
            "answer_key": row.get("answer_key") or "1",
            "solution_text": "",
            "explanation_html": "",
            "images": [],
            "order_index": index,
        }
        if "prototype_code" in row:
            card["prototype_code"] = row["prototype_code"]
        if "prototype_name" in row:
            card["prototype_name"] = row["prototype_name"]
        tasks.append(card)
    with zipfile.ZipFile(archive, "w") as bundle:
        bundle.writestr("tasks.json", json.dumps({"tasks": tasks}))
    return archive


@pytest.mark.django_db
def test_import_keeps_zip_prototypes_apart(
    course, mentor_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    archive = _practice_zip(
        tmp_path,
        [
            {
                "import_key": "ege-authored-202612-1-1-01",
                "task_number": 1,
                "prototype_code": "1.1",
                "prototype_name": "Обычное задание",
                "short_title": "Практика 01. Номера пунктов",
            },
            {
                "import_key": "ege-authored-202612-1-2-01",
                "task_number": 1,
                "prototype_code": "1.2",
                "prototype_name": "Зеркальное задание",
                "short_title": "Практика 01. Длина между пунктами",
            },
            {
                "import_key": "ege-authored-202612-1-3-01",
                "task_number": 1,
                "prototype_code": "1.2",
                "prototype_name": "Сумма длин дорог",
                "short_title": "Практика 01. Две дороги",
            },
            {
                "import_key": "ege-authored-202612-1-4-01",
                "task_number": 1,
                "prototype_code": "1.4",
                "prototype_name": "Сравнение сумм",
                "short_title": "Практика 01. Длина после сравнения",
            },
            {
                "import_key": "ege-authored-202612-2-1-01",
                "task_number": 2,
                "prototype_code": "2.1",
                "prototype_name": "Одинаковые значения F",
                "short_title": "Практика 01. Порядок столбцов",
            },
            {
                "import_key": "ege-authored-202612-2-2-01",
                "task_number": 2,
                "prototype_code": "2.2",
                "prototype_name": "Разные значения F",
                "short_title": "Практика 02. Порядок столбцов",
            },
            {
                "import_key": "ege-authored-202612-2-3-01",
                "task_number": 2,
                "prototype_code": "2.3",
                "prototype_name": "Две функции",
                "short_title": "Практика 03. Порядок столбцов",
            },
            {
                "import_key": "ege-authored-202612-4-1-01",
                "task_number": 4,
                "prototype_code": "4.2",
                "prototype_name": "Кратчайшее кодовое слово",
                "short_title": "Практика 01. Кратчайшее кодовое слово",
            },
            {
                "import_key": "ege-authored-202612-4-2-01",
                "task_number": 4,
                "prototype_code": "4.1",
                "prototype_name": "Минимальная сумма длин кодов",
                "short_title": "Практика 01. Минимальная сумма длин кодов",
            },
            {
                "import_key": "ege-authored-202612-25-1-01",
                "task_number": 25,
                "prototype_code": "25.1",
                "prototype_name": "Маска и кратность",
                "short_title": "Практика 01. Маска и кратность",
            },
            {
                "import_key": "ege-authored-202612-25-7-01",
                "task_number": 25,
                "prototype_code": "25.7",
                "prototype_name": "Сумма со степенью",
                "short_title": "Практика 01. Сумма со степенью",
            },
        ],
    )
    mentor = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/import/"
    uploaded = mentor.post(
        url,
        {"archive": SimpleUploadedFile("practice.zip", archive.read_bytes())},
        format="multipart",
    )
    assert uploaded.status_code == 200, uploaded.json()
    assert uploaded.json()["created"] == 11
    rows = mentor.get(url.replace("import/", "")).json()

    def groups(number):
        keys = []
        for item in rows:
            if item["task_number"] != number:
                continue
            key = item["prototype_code"] or item["prototype_name"]
            if key not in keys:
                keys.append(key)
        return keys

    one = groups(1)
    assert len(one) == 3
    assert "1.1" in one
    assert "1.2" in one
    assert "1.4" in one
    assert set(groups(2)) == {"2.1", "2.2", "2.3"}
    assert set(groups(4)) == {"4.1", "4.2"}
    assert set(groups(25)) == {"25.1", "25.7"}
    assert all(item["prototype_code"] != "25" for item in rows)
    assert all(
        item["prototype_title"] != "Маска числа"
        for item in rows
        if item["task_number"] == 25
    )
    assert all(
        item["prototype_title"] != "Таблица истинности"
        for item in rows
        if item["task_number"] == 2
    )


@pytest.mark.django_db
def test_import_does_not_guess_prototype_from_import_key(
    course, mentor_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    archive = _practice_zip(
        tmp_path,
        [
            {
                "import_key": "ege-authored-202612-25-3-01",
                "task_number": 25,
                "short_title": "Практика 01. Делители",
            },
            {
                "import_key": "ege-authored-202612-25-4-01",
                "task_number": 25,
                "short_title": "Практика 02. Количество",
            },
        ],
    )
    mentor = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/import/"
    uploaded = mentor.post(
        url,
        {"archive": SimpleUploadedFile("keys.zip", archive.read_bytes())},
        format="multipart",
    )
    assert uploaded.status_code == 400
    assert "прототип" in uploaded.json()["detail"]
    assert mentor.get(url.replace("import/", "")).json() == []


@pytest.mark.django_db
def test_variant_spellings_share_one_prototype(course, mentor_user):
    client = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    catalog = client.get("/api/mentoring/ege-informatics-prototypes/")
    assert catalog.status_code == 200
    rows = catalog.json()
    assert len(rows) == len(CATALOG)
    assert len({row["title"] for row in rows}) == len(rows)
    assert len({row["code"] for row in rows}) == len(rows)

    codes = []
    for name in ("1.1", "два номера", "Графы: два номера", "граф"):
        created = client.post(
            url,
            {
                "task_number": 1,
                "prototype_name": name,
                "short_title": name,
                "body": "Условие",
                "answer_key": "1",
            },
            format="json",
        )
        assert created.status_code == 201, created.json()
        codes.append(created.json()["prototype_code"])
        assert created.json()["prototype_title"] == "Графы: два номера"
    assert codes == ["1.1", "1.1", "1.1", "1.1"]

    roads = client.post(
        url,
        {
            "task_number": 1,
            "prototype_name": "сумма длин",
            "short_title": "Дороги",
            "body": "Условие",
            "answer_key": "2",
        },
        format="json",
    )
    codes_fano = client.post(
        url,
        {
            "task_number": 4,
            "prototype_name": "сумма длин",
            "short_title": "Коды",
            "body": "Условие",
            "answer_key": "3",
        },
        format="json",
    )
    assert roads.json()["prototype_code"] == "1.2"
    assert codes_fano.json()["prototype_code"] == "4.1"
    assert EgeInformaticsPrototype.objects.count() == len(CATALOG)


def _zip_bytes(response):
    if getattr(response, "streaming", False):
        return b"".join(response.streaming_content)
    return response.content


@pytest.mark.django_db
def test_export_zip_round_trip_keeps_text_solution_and_photo(
    course, module, mentor_user, student_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    mentor = _client(mentor_user)
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    empty = mentor.get(base + "export/")
    assert empty.status_code == 400

    first = mentor.post(
        base,
        {
            "task_number": 4,
            "prototype_name": "Код Фано: сумма длин",
            "short_title": "Разбор",
            "body": "<p>Условие со схемой</p>",
            "answer_key": "15",
            "solution_text": "<p>Решение: 15</p>",
            "explanation_html": "<p>Сначала считаем степени.</p>",
        },
        format="json",
    )
    assert first.status_code == 201, first.json()
    first_id = first.json()["public_id"]
    image = mentor.post(
        f"{base}{first_id}/attachments/",
        {
            "file": SimpleUploadedFile(
                "scheme.png", _png_bytes(), content_type="image/png"
            )
        },
        format="multipart",
    )
    assert image.status_code == 201
    picture = image.json()["public_id"]
    saved = mentor.patch(
        f"{base}{first_id}/",
        {
            "explanation_blocks": [
                {"type": "text", "html": "<p>Сначала считаем степени.</p>"},
                {"type": "image", "attachment_id": picture, "caption": "Граф"},
            ]
        },
        format="json",
    )
    assert saved.status_code == 200
    second = mentor.post(
        base,
        {
            "task_number": 2,
            "prototype_name": "таблица",
            "short_title": "Другое",
            "body": "<p>Второе условие</p>",
            "answer_key": "0",
            "solution_text": "<p>Ноль</p>",
        },
        format="json",
    )
    assert second.status_code == 201, second.json()

    denied = _client(student_user).get(base + "export/")
    assert denied.status_code == 403

    exported = mentor.get(base + "export/")
    assert exported.status_code == 200
    assert exported["Content-Type"].startswith("application/zip")
    assert "attachment" in exported["Content-Disposition"]
    assert "archive-tasks.zip" in exported["Content-Disposition"]
    assert "filename*=UTF-8''" in exported["Content-Disposition"]
    payload = _zip_bytes(exported)
    bundle = zipfile.ZipFile(BytesIO(payload))
    names = bundle.namelist()
    assert "tasks.json" in names
    tasks = json.loads(bundle.read("tasks.json"))["tasks"]
    assert {row["short_title"] for row in tasks} == {"Разбор", "Другое"}
    card = next(row for row in tasks if row["short_title"] == "Разбор")
    assert "Условие" in card["body"]
    assert "Решение" in card["solution_text"]
    assert card["answer_key"] == "15"
    assert "степени" in card["explanation_html"]
    assert "Граф" in card["explanation_html"]
    assert card["images"]
    image_name = card["images"][0]
    assert f"images/{image_name}" in names
    assert image_name in card["explanation_html"]
    assert bundle.read(f"images/{image_name}").startswith(b"\x89PNG")

    one = mentor.get(base + "export/", {"item": first_id})
    assert one.status_code == 200
    only = json.loads(
        zipfile.ZipFile(BytesIO(_zip_bytes(one))).read("tasks.json")
    )["tasks"]
    assert [row["short_title"] for row in only] == ["Разбор"]
    missing = mentor.get(base + "export/", {"item": "not-a-task"})
    assert missing.status_code == 404

    again = mentor.post(
        base + "import/",
        {"archive": SimpleUploadedFile("back.zip", payload)},
        format="multipart",
    )
    assert again.status_code == 200, again.json()
    assert again.json()["created"] == 0
    assert again.json()["updated"] == 2
    rows = mentor.get(base).json()
    assert len(rows) == 2
    restored = next(row for row in rows if row["short_title"] == "Разбор")
    assert restored["source_kind"] == ""
    assert "Условие" in restored["body"]
    assert "Решение" in restored["solution_text"]
    assert restored["answer_key"] == "15"
    html = "".join(
        block.get("html", "") for block in restored["explanation_blocks"]
    )
    assert "степени" in html
    assert restored["attachments"]
    assert restored["attachments"][0]["url"].split("/media/", 1)[-1] in html

    linked = mentor.post(
        f"{base}{restored['public_id']}/",
        {"module": module.public_id},
        format="json",
    )
    assert linked.status_code == 201, linked.json()


@pytest.mark.django_db
def test_reimport_keeps_short_answer_link(
    course, module, mentor_user, graph_lessons, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    mentor = _client(mentor_user)
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    listed = mentor.get(base)
    assert listed.status_code == 200
    mirror = next(
        row for row in listed.json() if row["prototype_code"] == "1.2"
    )
    assert mirror["source_kind"] == "short_answer"
    exported = mentor.get(base + "export/", {"item": mirror["public_id"]})
    assert exported.status_code == 200
    again = mentor.post(
        base + "import/",
        {"archive": SimpleUploadedFile("one.zip", _zip_bytes(exported))},
        format="multipart",
    )
    assert again.status_code == 200, again.json()
    assert again.json()["created"] == 0
    assert again.json()["updated"] == 1
    fresh = mentor.get(base).json()
    restored = next(
        row for row in fresh if row["public_id"] == mirror["public_id"]
    )
    assert restored["source_kind"] == "short_answer"
    assert "дорог" in restored["body"]
    linked = mentor.post(
        f"{base}{restored['public_id']}/",
        {"module": module.public_id},
        format="json",
    )
    assert linked.status_code in (200, 201), linked.json()


def _add_archive_card(mentor, url, **fields):
    payload = {
        "task_number": 1,
        "prototype_name": "зеркалка",
        "short_title": "Карточка",
        "body": "Условие",
        "answer_key": "7",
        **fields,
    }
    created = mentor.post(url, payload, format="json")
    assert created.status_code == 201, created.json()
    return created.json()


def _make_card(mentor, url, number, title):
    created = mentor.post(
        url,
        {
            "task_number": number,
            "prototype_name": next(
                row[2] for row in CATALOG if row[1] == number
            ),
            "short_title": title,
            "body": f"Текст {title}: дано и что найти.",
            "answer_key": "1",
        },
        format="json",
    )
    assert created.status_code == 201, created.json()
    return created.json()


@pytest.mark.django_db
def test_clear_archive_needs_confirm_and_hides_cards(
    course, module, mentor_user, student_user, graph_lessons
):
    mentor = _client(mentor_user)
    learner = _client(student_user)
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    listed = mentor.get(base)
    assert listed.status_code == 200
    assert len(listed.json()) == 2
    mirror = next(
        row for row in listed.json() if row["prototype_code"] == "1.2"
    )
    linked = mentor.post(
        f"{base}{mirror['public_id']}/",
        {"module": module.public_id},
        format="json",
    )
    assert linked.status_code in (200, 201)

    denied = learner.post(base + "clear/", {"confirm": True}, format="json")
    assert denied.status_code == 403
    missing = mentor.post(base + "clear/", {}, format="json")
    assert missing.status_code == 400
    assert "Подтвердите" in missing.json()["detail"]

    cleared = mentor.post(
        base + "clear/",
        {"confirm": True, "prototype_code": "1.2"},
        format="json",
    )
    assert cleared.status_code == 200, cleared.json()
    assert cleared.json()["deleted"] == 1
    left = mentor.get(base).json()
    assert [row["prototype_code"] for row in left] == ["1.1"]
    assert LessonShortAnswer.objects.filter(
        public_id=linked.json()["public_id"]
    ).exists()

    emptied = mentor.post(base + "clear/", {"confirm": True}, format="json")
    assert emptied.status_code == 200
    assert emptied.json()["deleted"] == 1
    assert mentor.get(base).json() == []
    again = mentor.post(base + "clear/", {"confirm": True}, format="json")
    assert again.status_code == 400
    assert LessonShortAnswer.objects.filter(module=module).count() >= 2


@pytest.mark.django_db
def test_clear_prototype_keeps_other_cards_and_import_restores(
    course, mentor_user
):
    mentor = _client(mentor_user)
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    mirror = _add_archive_card(
        mentor, base, short_title="Зеркало", prototype_name="зеркалка"
    )
    _add_archive_card(
        mentor,
        base,
        task_number=1,
        prototype_code="1.1",
        prototype_name="Графы: два номера",
        short_title="Обычное",
    )
    cleared = mentor.post(
        base + "clear/",
        {"confirm": True, "prototype_code": mirror["prototype_code"]},
        format="json",
    )
    assert cleared.status_code == 200
    assert cleared.json()["deleted"] == 1
    left = mentor.get(base).json()
    assert [row["short_title"] for row in left] == ["Обычное"]

    emptied = mentor.post(base + "clear/", {"confirm": True}, format="json")
    assert emptied.status_code == 200
    assert mentor.get(base).json() == []
    restored = _add_archive_card(
        mentor, base, short_title="Новая", prototype_name="зеркалка"
    )
    assert restored["short_title"] == "Новая"
    assert len(mentor.get(base).json()) == 1


@pytest.mark.django_db
def test_delete_one_archive_card_keeps_the_rest(
    course, mentor_user, student_user
):
    mentor = _client(mentor_user)
    learner = _client(student_user)
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    first = _add_archive_card(mentor, base, short_title="Удалить меня")
    kept = _add_archive_card(
        mentor,
        base,
        short_title="Оставить",
        prototype_code="1.1",
        prototype_name="Графы: два номера",
    )
    denied = learner.delete(f"{base}{first['public_id']}/")
    assert denied.status_code == 403
    gone = mentor.delete(f"{base}{first['public_id']}/")
    assert gone.status_code == 204
    left = mentor.get(base).json()
    assert [row["short_title"] for row in left] == [kept["short_title"]]
    missing = mentor.delete(f"{base}{first['public_id']}/")
    assert missing.status_code == 404


@pytest.mark.django_db
def test_archive_pages_filter_ege_groups(course, mentor_user):
    mentor = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    firsts = [
        _make_card(mentor, url, 1, f"Первое {index}") for index in range(3)
    ]
    _make_card(mentor, url, 2, "Второе")
    _make_card(mentor, url, 5, "Пятое")
    _make_card(mentor, url, 8, "Восьмое")

    whole = mentor.get(url)
    assert whole.status_code == 200
    assert isinstance(whole.json(), list)
    assert len(whole.json()) == 6

    page = mentor.get(url, {"page": 1, "page_size": 2, "ege_group": "1"})
    assert page.status_code == 200
    data = page.json()
    assert data["page_size"] == 2
    assert data["count"] == 3
    assert data["pages"] == 2
    assert data["ege_group"] == "1"
    assert data["group_counts"]["1"] == 3
    assert data["group_counts"]["2"] == 1
    assert data["group_counts"]["5"] == 1
    assert data["group_counts"]["7"] == 0
    assert data["group_counts"]["other"] == 1
    assert len(data["results"]) == 2
    assert {row["short_title"] for row in data["results"]} <= {
        card["short_title"] for card in firsts
    }
    for row in data["results"]:
        assert row["task_number"] == 1
        assert "Текст" in row["body"]
        assert row["prototype_title"]

    others = mentor.get(url, {"ege_group": "other", "page": 1})
    assert others.json()["count"] == 1
    assert others.json()["page_size"] == DEFAULT_ARCHIVE_PAGE_SIZE
    assert others.json()["results"][0]["task_number"] == 8
    assert others.json()["results"][0]["short_title"] == "Восьмое"

    fifths = mentor.get(url, {"ege_group": "5", "page": 1, "page_size": 10})
    assert fifths.json()["count"] == 1
    assert fifths.json()["results"][0]["task_number"] == 5

    bad_size = mentor.get(url, {"page": 1, "page_size": 200, "ege_group": "1"})
    assert bad_size.json()["page_size"] == DEFAULT_ARCHIVE_PAGE_SIZE


@pytest.mark.django_db
def test_mentor_edits_prototype_list_without_python(mentor_user, student_user):
    mentor = _client(mentor_user)
    learner = _client(student_user)
    url = "/api/mentoring/ege-informatics-prototypes/"
    listed = mentor.get(url)
    assert listed.status_code == 200
    start = [row for row in listed.json() if row["task_number"] == 25]
    assert any(row["title"] == "Маска и кратность" for row in start)

    denied = learner.post(
        url, {"task_number": 25, "title": "Секрет"}, format="json"
    )
    assert denied.status_code == 403

    created = mentor.post(
        url, {"task_number": 25, "title": "Свой тип 25"}, format="json"
    )
    assert created.status_code == 201, created.json()
    code = created.json()["code"]
    assert code.startswith("25.")
    assert created.json()["title"] == "Свой тип 25"

    renamed = mentor.patch(
        f"{url}{code}/", {"title": "Свой тип 25б"}, format="json"
    )
    assert renamed.status_code == 200, renamed.json()
    assert renamed.json()["title"] == "Свой тип 25б"

    original_order = [row["code"] for row in start] + [code]
    moved = mentor.patch(f"{url}{code}/", {"move": "up"}, format="json")
    assert moved.status_code == 200
    after = [
        row["code"]
        for row in mentor.get(url).json()
        if row["task_number"] == 25
    ]
    assert after == [*original_order[:-2], code, original_order[-2]]

    deleted = mentor.delete(f"{url}{code}/")
    assert deleted.status_code == 200
    left = {row["code"] for row in mentor.get(url).json()}
    assert code not in left


@pytest.mark.django_db
def test_rename_prototype_allows_aliases_and_other_numbers(mentor_user):
    mentor = _client(mentor_user)
    url = "/api/mentoring/ege-informatics-prototypes/"
    created = mentor.post(
        url, {"task_number": 1, "title": "Свой тип 1"}, format="json"
    )
    assert created.status_code == 201, created.json()
    code = created.json()["code"]

    as_alias = mentor.patch(f"{url}{code}/", {"title": "граф"}, format="json")
    assert as_alias.status_code == 200, as_alias.json()
    assert as_alias.json()["title"] == "граф"

    as_old = mentor.patch(
        f"{url}{code}/", {"title": "два номера"}, format="json"
    )
    assert as_old.status_code == 200, as_old.json()

    other_number = mentor.patch(
        f"{url}{code}/",
        {"title": "Таблица истинности"},
        format="json",
    )
    assert other_number.status_code == 200, other_number.json()
    assert other_number.json()["title"] == "Таблица истинности"

    duplicate = mentor.patch(
        f"{url}{code}/",
        {"title": "Графы: два номера"},
        format="json",
    )
    assert duplicate.status_code == 400
    assert duplicate.json()["detail"] == (
        "Такое название уже есть у этого задания."
    )
    folded = mentor.patch(
        f"{url}{code}/",
        {"title": "графы: два номера"},
        format="json",
    )
    assert folded.status_code == 400
    assert "уже есть у этого задания" in folded.json()["detail"]


@pytest.mark.django_db
def test_delete_prototype_hides_live_cards(course, mentor_user):
    mentor = _client(mentor_user)
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    card = _add_archive_card(
        mentor, base, short_title="Зеркало", prototype_name="зеркалка"
    )
    kept = _add_archive_card(
        mentor,
        base,
        short_title="Обычное",
        prototype_code="1.1",
        prototype_name="Графы: два номера",
    )
    gone = mentor.delete(
        f"/api/mentoring/ege-informatics-prototypes/{card['prototype_code']}/"
    )
    assert gone.status_code == 200, gone.json()
    assert gone.json()["hidden_cards"] == 1
    left = mentor.get(base).json()
    assert [row["short_title"] for row in left] == [kept["short_title"]]
    listed = mentor.get("/api/mentoring/ege-informatics-prototypes/")
    catalog = {row["code"] for row in listed.json()}
    assert card["prototype_code"] not in catalog
    leftover = TaskArchiveItem.objects.get(public_id=card["public_id"])
    assert leftover.prototype_id is None
    assert leftover.removed_at is not None


@pytest.mark.django_db
def test_delete_empty_prototype_with_removed_cards(course, mentor_user):
    mentor = _client(mentor_user)
    proto_url = "/api/mentoring/ege-informatics-prototypes/"
    created = mentor.post(
        proto_url,
        {"task_number": 25, "title": "Пустой для удаления"},
        format="json",
    )
    assert created.status_code == 201, created.json()
    code = created.json()["code"]
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    card = _add_archive_card(
        mentor,
        base,
        task_number=25,
        prototype_code=code,
        prototype_name="Пустой для удаления",
        short_title="Временно",
    )
    hidden = mentor.delete(f"{base}{card['public_id']}/")
    assert hidden.status_code == 204
    catalog = mentor.get(proto_url).json()
    row = next(item for item in catalog if item["code"] == code)
    assert row["card_count"] == 0
    assert row["has_history"] is True
    deleted = mentor.delete(f"{proto_url}{code}/")
    assert deleted.status_code == 200, deleted.json()
    assert deleted.json()["hidden_cards"] == 0
    left = {item["code"] for item in mentor.get(proto_url).json()}
    assert code not in left
    leftover = TaskArchiveItem.objects.get(public_id=card["public_id"])
    assert leftover.prototype_id is None
    assert leftover.removed_at is not None


@pytest.mark.django_db
def test_imported_name_follows_mentor_rename(
    course, mentor_user, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    mentor = _client(mentor_user)
    proto_url = "/api/mentoring/ege-informatics-prototypes/"
    created = mentor.post(
        proto_url,
        {"task_number": 26, "title": "Коробки на складе"},
        format="json",
    )
    assert created.status_code == 201, created.json()
    archive = _practice_zip(
        tmp_path,
        [
            {
                "import_key": "box-01",
                "task_number": 26,
                "prototype_name": "Коробки на складе",
                "short_title": "Практика 01. Коробки",
            }
        ],
    )
    uploaded = mentor.post(
        f"/api/mentoring/courses/{course.public_id}/task-archive/import/",
        {"archive": SimpleUploadedFile("boxes.zip", archive.read_bytes())},
        format="multipart",
    )
    assert uploaded.status_code == 200, uploaded.json()
    item = mentor.get(
        f"/api/mentoring/courses/{course.public_id}/task-archive/"
    ).json()[0]
    assert item["prototype_code"] == created.json()["code"]
    assert item["prototype_title"] == "Коробки на складе"


@pytest.mark.django_db
@pytest.mark.parametrize(
    "number,code,name",
    [
        (1, "1.3", "Сумма длин дорог"),
        (4, "4.1", "Кратчайшее кодовое слово"),
        (2, "4.1", "Код Фано: сумма длин"),
        (4, "4.99", "Несуществующий тип"),
    ],
)
def test_import_rejects_mismatched_prototypes_atomically(
    course, mentor_user, tmp_path, number, code, name
):
    archive = _practice_zip(
        tmp_path,
        [
            {
                "task_number": 1,
                "prototype_code": "1.1",
                "prototype_name": "Графы: два номера",
                "short_title": "Верная",
            },
            {
                "task_number": number,
                "prototype_code": code,
                "prototype_name": name,
                "short_title": "Ошибка",
            },
        ],
    )
    client = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/import/"
    for preview in (True, False):
        response = client.post(
            url,
            {
                "archive": SimpleUploadedFile(
                    "tasks.zip", archive.read_bytes()
                ),
                "dry_run": "1" if preview else "0",
            },
            format="multipart",
        )
        assert response.status_code == 400
        assert "Ошибка" in response.json()["detail"]
        assert not course.task_archive_items.exists()


@pytest.mark.django_db
def test_prototype_count_excludes_removed_cards(course, mentor_user):
    client = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    created = client.post(
        url,
        {
            "task_number": 4,
            "prototype_code": "4.2",
            "short_title": "Пример",
            "body": "Условие",
            "answer_key": "1",
        },
        format="json",
    )
    assert created.status_code == 201
    item = course.task_archive_items.get(public_id=created.json()["public_id"])
    from django.utils import timezone

    item.removed_at = timezone.now()
    item.save(update_fields=["removed_at"])
    catalog = client.get("/api/mentoring/ege-informatics-prototypes/").json()
    row = next(item for item in catalog if item["code"] == "4.2")
    assert row["card_count"] == 0
    assert row["has_history"] is True


@pytest.mark.django_db
def test_manual_card_does_not_fall_back_to_first_prototype(
    course, mentor_user
):
    client = _client(mentor_user)
    url = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    response = client.post(
        url,
        {
            "task_number": 4,
            "prototype_name": "Неизвестный тип",
            "short_title": "Карточка",
            "body": "Условие",
            "answer_key": "1",
        },
        format="json",
    )
    assert response.status_code == 400
    assert not course.task_archive_items.exists()


@pytest.mark.django_db
def test_catalog_keeps_deleted_defaults_deleted(mentor_user):
    client = _client(mentor_user)
    url = "/api/mentoring/ege-informatics-prototypes/"
    rows = client.get(url).json()
    assert {row["task_number"] for row in rows} == set(range(1, 28))
    assert client.delete(f"{url}4.4/").status_code == 200
    assert "4.4" not in {row["code"] for row in client.get(url).json()}
    conflict = client.post(
        url,
        {"task_number": 4, "title": "Код Фано: один код"},
        format="json",
    )
    assert conflict.status_code == 400
    assert "уже есть у этого задания" in conflict.json()["detail"]
    alias = client.post(
        url,
        {"task_number": 4, "title": "Кратчайшее кодовое слово"},
        format="json",
    )
    assert alias.status_code == 201, alias.json()


@pytest.mark.django_db
def test_place_prototype_by_index(mentor_user, student_user):
    mentor = _client(mentor_user)
    learner = _client(student_user)
    url = "/api/mentoring/ege-informatics-prototypes/"
    created = mentor.post(
        url,
        {"task_number": 25, "title": "Свой тип для порядка"},
        format="json",
    )
    assert created.status_code == 201, created.json()
    code = created.json()["code"]
    denied = learner.patch(f"{url}{code}/", {"index": 0}, format="json")
    assert denied.status_code == 403

    moved = mentor.patch(f"{url}{code}/", {"index": 0}, format="json")
    assert moved.status_code == 200, moved.json()
    after = [
        row["code"]
        for row in mentor.get(url).json()
        if row["task_number"] == 25
    ]
    assert after[0] == code
    assert after[-1] != code

    same = mentor.patch(f"{url}{code}/", {"index": 0}, format="json")
    assert same.status_code == 200
    far = mentor.patch(f"{url}{code}/", {"index": 99}, format="json")
    assert far.status_code == 400
    assert "нет места" in far.json()["detail"]
    bad = mentor.patch(f"{url}{code}/", {"index": "нет"}, format="json")
    assert bad.status_code == 400


@pytest.mark.django_db
def test_clear_prototypes_for_task_number(course, mentor_user, student_user):
    mentor = _client(mentor_user)
    learner = _client(student_user)
    url = "/api/mentoring/ege-informatics-prototypes/"
    clear_url = f"{url}clear/"
    extra = mentor.post(
        url, {"task_number": 26, "title": "Свой тип 26"}, format="json"
    )
    assert extra.status_code == 201, extra.json()
    base = f"/api/mentoring/courses/{course.public_id}/task-archive/"
    card = _add_archive_card(
        mentor,
        base,
        task_number=26,
        prototype_code=extra.json()["code"],
        prototype_name="Свой тип 26",
        short_title="Карточка 26",
    )
    kept = _add_archive_card(
        mentor,
        base,
        short_title="Оставить",
        prototype_code="1.1",
        prototype_name="Графы: два номера",
    )
    before = {row["code"] for row in mentor.get(url).json()}
    assert extra.json()["code"] in before
    assert "26" in before

    denied = learner.post(
        clear_url, {"confirm": True, "task_number": 26}, format="json"
    )
    assert denied.status_code == 403
    missing = mentor.post(clear_url, {"task_number": 26}, format="json")
    assert missing.status_code == 400
    assert "Подтвердите" in missing.json()["detail"]

    cleared = mentor.post(
        clear_url, {"confirm": True, "task_number": 26}, format="json"
    )
    assert cleared.status_code == 200, cleared.json()
    assert cleared.json()["deleted"] >= 2
    assert cleared.json()["hidden_cards"] == 1
    assert cleared.json()["task_number"] == 26
    left = {row["code"] for row in mentor.get(url).json()}
    assert extra.json()["code"] not in left
    assert "26" not in left
    assert not any(row["task_number"] == 26 for row in mentor.get(url).json())
    assert "1.1" in left
    shelf = mentor.get(base).json()
    assert [row["short_title"] for row in shelf] == [kept["short_title"]]
    leftover = TaskArchiveItem.objects.get(public_id=card["public_id"])
    assert leftover.prototype_id is None
    assert leftover.removed_at is not None

    again = mentor.post(
        clear_url, {"confirm": True, "task_number": 26}, format="json"
    )
    assert again.status_code == 400
    assert "нет прототипов" in again.json()["detail"]
    empty_number = mentor.post(
        clear_url, {"confirm": True, "task_number": 0}, format="json"
    )
    assert empty_number.status_code == 400
