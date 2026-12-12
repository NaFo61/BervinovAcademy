from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("content", "0030_archive_road_length_prototype"),
    ]

    operations = [
        migrations.AlterField(
            model_name="egeinformaticsprototype",
            name="title",
            field=models.CharField(max_length=80, verbose_name="Название"),
        ),
        migrations.AddConstraint(
            model_name="egeinformaticsprototype",
            constraint=models.UniqueConstraint(
                fields=("task_number", "title"),
                name="content_ege_proto_number_title_uniq",
            ),
        ),
    ]
