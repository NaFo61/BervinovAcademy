from django.db import migrations


def delete_obvious_check_students(apps, schema_editor):
    from users.check_student_cleanup import delete_obvious_check_students as run

    run()


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0022_student_mentor_helptext"),
    ]

    operations = [
        migrations.RunPython(
            delete_obvious_check_students,
            migrations.RunPython.noop,
        ),
    ]
