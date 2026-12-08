from django.db import migrations


def delete_seed_academy_students(apps, schema_editor):
    from users.check_student_cleanup import (
        delete_seed_academy_students as run,
    )

    run()


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0023_delete_obvious_check_students"),
    ]

    operations = [
        migrations.RunPython(
            delete_seed_academy_students,
            migrations.RunPython.noop,
        ),
    ]
