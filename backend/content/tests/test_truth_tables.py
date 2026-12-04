from django.core.files.base import ContentFile

from content.attachments import serialize_attachment
from content.models import LessonAttachment
from content.truth_tables import parse_truth_table


def _svg(headers, rows):
    cells = "".join(
        f'<text x="{column * 78 + 55}" y="{row * 36 + 72}" '
        f'text-anchor="middle">{cell}</text>'
        for row, values in enumerate([headers, *rows])
        for column, cell in enumerate(values)
    )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg">'
        '<text x="16" y="28">Фрагмент таблицы истинности</text>'
        f"{cells}</svg>"
    ).encode()


def test_extract_exam_grid_from_uploaded_svg(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    content = _svg(
        ["1", "2", "3", "4", "F₁", "F₂"],
        [
            [" ", "0", "1", "?", "0", "1"],
            ["1", " ", "0", "0", "1", "1"],
        ],
    )
    attachment = LessonAttachment(
        original_name="n2-table-2.1-01.svg",
        content_type="image/svg+xml",
        size=len(content),
    )
    attachment.file.save(
        attachment.original_name, ContentFile(content), save=False
    )
    result = serialize_attachment(attachment)
    assert result["truth_table"] == {
        "headers": ["", "", "", "", "F₁", "F₂"],
        "rows": [
            ["", "0", "1", "", "0", "1"],
            ["1", "", "0", "0", "1", "1"],
        ],
    }
    assert result["url"].endswith(".svg")


def test_reject_incomplete_or_unexpected_table():
    assert parse_truth_table(_svg(["1", "2", "3", "4", "F"], [["0"]])) is None
    assert (
        parse_truth_table(
            _svg(["1", "2", "3", "4", "F"], [["0", "1", "2", "0", "1"]])
        )
        is None
    )
    assert parse_truth_table(b"<!DOCTYPE svg><svg />") is None
