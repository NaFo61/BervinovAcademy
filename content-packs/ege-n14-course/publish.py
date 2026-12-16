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
from fixture.content_pack import import_content_pack, pack_marker


def publish():
    root = Path(__file__).resolve().parent
    manifest = json.loads((root / "manifest.json").read_text())
    lessons = json.loads((root / "questions.json").read_text())["lessons"]
    tasks = [lesson for lesson in lessons if lesson["type"] == "short_answer"]
    dry_run = os.environ.get("EGE14_DRY_RUN") == "1"
    with TemporaryDirectory() as temp_dir, transaction.atomic():
        work = Path(temp_dir)
        course_query = Course.objects.all()
        if not dry_run:
            course_query = course_query.select_for_update()
        course = course_query.get(slug=manifest["course_slug"])
        archive_path = work / "tasks.json"
        archive_path.write_text(json.dumps({"tasks": tasks}, ensure_ascii=False))
        course_path = work / "course.zip"
        with ZipFile(course_path, "w") as bundle:
            for name in ("manifest.json", "questions.json"):
                bundle.write(root / name, name)

        archive_result = import_archive_file(course, archive_path, dry_run=dry_run)
        result = import_content_pack(archive=course_path, dry_run=dry_run)
        if not dry_run:
            module = Module.objects.get(pk=result.module_id)
            next_module = course.modules.filter(
                description__contains=pack_marker("ege-n25-questions")
            ).first()
            if next_module and module.order_index > next_module.order_index:
                _move_module_order(module, next_module.order_index)

            cards = {
                card.import_key: card
                for card in course.task_archive_items.filter(
                    import_key__in=[task["import_key"] for task in tasks]
                )
            }
            for task in tasks:
                lesson = LessonShortAnswer.objects.get(module=module, title=task["title"])
                card = cards[task["import_key"]]
                if lesson.archive_task_id != card.pk:
                    lesson.archive_task = card
                    lesson.save(update_fields=["archive_task"])
            print(f"Модуль {module.public_id}, позиция {module.order_index}")
        print(archive_result["message"])
        print(f"Уроки курса: новых {result.stats.created}, обновлений {result.stats.updated}")


publish()
