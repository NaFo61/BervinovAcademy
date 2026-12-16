"""Publish with Django's manage.py shell: runpy.run_path(path_to_this_file).

Run with EGE14_DRY_RUN=1 to check both imports without writing.
"""

import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from django.db import transaction

from content.archive_import import import_archive_file
from content.editor_views import _move_module_order
from content.models import Course, LessonShortAnswer, Module
from fixture.content_pack import (
    _find_lesson,
    ensure_pack_marker,
    import_content_pack,
    pack_marker,
    resolve_module,
)


def publish():
    root = Path(__file__).resolve().parent
    manifest = json.loads((root / "manifest.json").read_text())
    lessons = json.loads((root / "questions.json").read_text())["lessons"]
    tasks = [lesson for lesson in lessons if lesson["type"] == "short_answer"]
    archive_tasks = tasks + [
        {**lesson["archive"], "solution_text": lesson["solution_text"]}
        for lesson in lessons
        if lesson["type"] == "coding"
    ]
    dry_run = os.environ.get("EGE14_DRY_RUN") == "1"
    with TemporaryDirectory() as temp_dir, transaction.atomic():
        work = Path(temp_dir)
        course_query = Course.objects.all()
        if not dry_run:
            course_query = course_query.select_for_update()
        course = course_query.get(slug=manifest["course_slug"])
        module = resolve_module(course=course, manifest=manifest, dry_run=True)
        to_import = []
        for lesson in lessons:
            kind, title = lesson["type"], lesson["title"]
            existing = _find_lesson(module, kind, title)
            if not existing and lesson.get("previous_title"):
                existing = _find_lesson(module, kind, lesson["previous_title"])
                if existing and not dry_run:
                    existing.title = title
                    existing.save(update_fields=["title"])
            # The generic importer replaces answer options. Keep existing
            # options here because submitted answers reference their IDs.
            if not (existing and kind == "radio"):
                to_import.append(lesson)

        archive_path = work / "tasks.json"
        archive_path.write_text(json.dumps({"tasks": archive_tasks}, ensure_ascii=False))
        course_path = work / "course.zip"
        with ZipFile(course_path, "w") as bundle:
            bundle.write(root / "manifest.json", "manifest.json")
            bundle.writestr(
                "questions.json",
                json.dumps({"lessons": to_import}, ensure_ascii=False),
            )

        archive_result = import_archive_file(course, archive_path, dry_run=dry_run)
        result = import_content_pack(archive=course_path, dry_run=dry_run)
        if not dry_run:
            module = Module.objects.get(pk=result.module_id)
            description = ensure_pack_marker(
                manifest["module_description"], manifest["pack_id"]
            )
            if module.description != description:
                module.description = description
                module.save(update_fields=["description"])
            for index, row in enumerate(lessons, start=1):
                lesson = _find_lesson(module, row["type"], row["title"])
                if lesson.order_index != index:
                    lesson.order_index = index
                    lesson.save(update_fields=["order_index"])

            next_module = course.modules.filter(
                description__contains=pack_marker("ege-n25-questions")
            ).first()
            if next_module and module.order_index > next_module.order_index:
                _move_module_order(module, next_module.order_index)

            cards = {
                card.import_key: card
                for card in course.task_archive_items.filter(
                    import_key__in=[task["import_key"] for task in archive_tasks]
                )
            }
            for task in tasks:
                lesson = LessonShortAnswer.objects.get(module=module, title=task["title"])
                card = cards[task["import_key"]]
                if lesson.archive_task_id != card.pk:
                    lesson.archive_task = card
                    lesson.save(update_fields=["archive_task"])
            for row in lessons:
                if row["type"] != "coding":
                    continue
                lesson = _find_lesson(module, "coding", row["title"])
                card = cards[row["archive"]["import_key"]]
                if card.source_kind != "coding" or card.source_public_id != lesson.public_id:
                    card.source_kind = "coding"
                    card.source_public_id = lesson.public_id
                    card.save(update_fields=["source_kind", "source_public_id"])
            print(f"Модуль {module.public_id}, позиция {module.order_index}")
        print(archive_result["message"])
        print(f"Уроки курса: новых {result.stats.created}, обновлений {result.stats.updated}")


publish()
