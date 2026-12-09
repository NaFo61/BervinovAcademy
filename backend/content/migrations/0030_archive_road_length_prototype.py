from django.db import migrations
from django.db.models import Max

TITLE = "Графы: длина одной дороги"
ALIAS = "Длина между симметричными пунктами"


def separate_road_lengths(apps, schema_editor):
    Prototype = apps.get_model("content", "EgeInformaticsPrototype")
    Item = apps.get_model("content", "TaskArchiveItem")
    db = schema_editor.connection.alias
    prototypes = Prototype.objects.using(db)
    truth_table = prototypes.filter(code="2", task_number=2).first()
    if truth_table is not None and "таблица" not in truth_table.aliases:
        truth_table.aliases = [*truth_table.aliases, "таблица"]
        truth_table.save(update_fields=["aliases"])

    group = prototypes.filter(task_number=1)
    target = group.filter(title=TITLE).first()
    if target is None:
        used = set(group.values_list("code", flat=True))
        code = next(
            f"1.{index}" for index in range(5, 100) if f"1.{index}" not in used
        )
        target = prototypes.create(
            code=code,
            task_number=1,
            title=TITLE,
            aliases=[ALIAS],
            sort_order=(group.aggregate(last=Max("sort_order"))["last"] or 0)
            + 1,
        )

    keys = [f"ege-authored-202612-1-2-{number:02d}" for number in range(1, 11)]
    Item.objects.using(db).filter(
        task_number=1,
        prototype__code="1.2",
        import_key__in=keys,
        removed_at__isnull=True,
        short_title__endswith=ALIAS,
        body__contains="Найдите длину дороги",
    ).update(prototype=target, prototype_name=target.title)


class Migration(migrations.Migration):
    dependencies = [("content", "0029_taskarchiveitem_removed_at")]

    operations = [
        migrations.RunPython(separate_road_lengths, migrations.RunPython.noop)
    ]
