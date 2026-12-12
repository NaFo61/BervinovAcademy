from django.db import migrations

RENAME = (
    (
        "4.1",
        "Обычные",
        (
            "Код Фано: сумма длин",
            "Минимальная сумма длин кодов",
            "сумма длин",
            "фано",
            "обычные",
        ),
    ),
    (
        "4.3",
        "Слово",
        (
            "Код Фано: длина слова",
            "Минимальная длина закодированного слова",
            "длина слова",
            "слово",
        ),
    ),
    (
        "4.4",
        "Авторские",
        (
            "Код Фано: обратное условие",
            "обратное фано",
            "обратное условие",
            "авторские",
        ),
    ),
)


def rename_task4_groups(apps, schema_editor):
    Prototype = apps.get_model("content", "EgeInformaticsPrototype")
    Item = apps.get_model("content", "TaskArchiveItem")
    db = schema_editor.connection.alias
    prototypes = Prototype.objects.using(db)
    items = Item.objects.using(db)
    for code, title, extras in RENAME:
        row = prototypes.filter(code=code, task_number=4).first()
        if row is None:
            continue
        aliases = list(row.aliases or [])
        for extra in extras:
            if extra not in aliases:
                aliases.append(extra)
        clash = (
            prototypes.filter(task_number=4, title=title)
            .exclude(pk=row.pk)
            .first()
        )
        if clash is None:
            if row.title != title and row.title not in aliases:
                aliases.append(row.title)
            row.title = title
            row.aliases = aliases
            row.save(update_fields=["title", "aliases"])
            items.filter(prototype=row).update(prototype_name=title)
        else:
            if title not in aliases:
                aliases.append(title)
            row.aliases = aliases
            row.save(update_fields=["aliases"])


class Migration(migrations.Migration):
    dependencies = [("content", "0031_ege_prototype_title_per_task")]

    operations = [
        migrations.RunPython(rename_task4_groups, migrations.RunPython.noop)
    ]
