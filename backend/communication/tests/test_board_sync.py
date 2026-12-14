"""Общая доска: снимок и живые штрихи двоих людей."""

from urllib.parse import quote

from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import override_settings
import pytest
from rest_framework import status
from rest_framework_simplejwt.tokens import AccessToken
from school_platform.asgi import application

from communication.board_document import BoardDocumentError, validate_item
from communication.models import UserBoard


def _ws_path(owner, actor):
    token = str(AccessToken.for_user(actor))
    return f"/ws/whiteboard/{owner.public_id}/?token={quote(token, safe='')}"


def _run(coro):
    return async_to_sync(coro)()


def _stroke(item_id="stroke01"):
    return {
        "id": item_id,
        "type": "stroke",
        "color": "#0B1226",
        "size": 5,
        "points": [[10, 10], [40, 30]],
    }


@override_settings(WHITEBOARD_ENABLED=True)
def test_two_people_see_the_same_stroke(mentor_user, student_user):
    async def run():
        student = WebsocketCommunicator(
            application, _ws_path(student_user, student_user)
        )
        mentor = WebsocketCommunicator(
            application, _ws_path(student_user, mentor_user)
        )
        student_ok, _ = await student.connect()
        mentor_ok, _ = await mentor.connect()
        assert student_ok
        assert mentor_ok
        hello = await student.receive_json_from()
        await mentor.receive_json_from()
        assert hello["event"] == "hello"
        assert hello["payload"]["document"]["kind"] == "academy-board"

        await student.send_json_to(
            {
                "event": "commit",
                "payload": {"client": "tab-student", "item": _stroke()},
            }
        )
        own = await student.receive_json_from()
        peer = await mentor.receive_json_from()
        assert own["event"] == "commit"
        assert peer["event"] == "commit"
        assert peer["payload"]["item"]["id"] == "stroke01"
        assert peer["payload"]["revision"] == 1

        await mentor.send_json_to(
            {
                "event": "remove",
                "payload": {"client": "tab-mentor", "ids": ["stroke01"]},
            }
        )
        removed_for_student = await student.receive_json_from()
        await mentor.receive_json_from()
        assert removed_for_student["event"] == "remove"
        assert removed_for_student["payload"]["ids"] == ["stroke01"]

        board = await sync_to_async(UserBoard.objects.get)(owner=student_user)
        assert board.snapshot_json["items"] == []
        assert board.snapshot_json["revision"] == 2

        await student.disconnect()
        await mentor.disconnect()

    _run(run)


@override_settings(WHITEBOARD_ENABLED=True)
def test_student_cannot_join_other_board(mentor_user, student_user):
    async def run():
        communicator = WebsocketCommunicator(
            application, _ws_path(mentor_user, student_user)
        )
        connected, _ = await communicator.connect()
        assert not connected

    _run(run)


@override_settings(WHITEBOARD_ENABLED=True)
def test_snapshot_put_keeps_both_formats(
    student_client, student_user, mentor_client
):
    tldraw = {"document": {"store": {"shape:1": {}}}, "session": {}}
    snap_url = (
        "/api/communication/whiteboard/users/"
        f"{student_user.public_id}/snapshot/"
    )
    saved = student_client.put(snap_url, {"snapshot": tldraw}, format="json")
    assert saved.status_code == status.HTTP_200_OK

    academy = {
        "kind": "academy-board",
        "version": 1,
        "revision": 0,
        "items": [_stroke("stroke99")],
    }
    drawn = student_client.put(
        snap_url,
        {"snapshot": academy, "base_revision": 0},
        format="json",
    )
    assert drawn.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    assert board.snapshot_json["document"]["store"]["shape:1"] == {}
    assert board.snapshot_json["academy_board"]["items"][0]["id"] == "stroke99"

    overwritten = student_client.put(
        snap_url, {"snapshot": tldraw}, format="json"
    )
    assert overwritten.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    assert board.snapshot_json["academy_board"]["items"][0]["id"] == "stroke99"
    assert board.snapshot_json["document"]["store"]["shape:1"] == {}

    token_url = (
        "/api/communication/whiteboard/users/"
        f"{student_user.public_id}/token/"
    )
    opened = mentor_client.post(token_url)
    assert opened.status_code == status.HTTP_200_OK
    assert (
        opened.data["snapshot"]["academy_board"]["items"][0]["id"]
        == "stroke99"
    )


@override_settings(WHITEBOARD_ENABLED=True)
def test_stale_put_does_not_drop_newer_stroke(student_client, student_user):
    snap_url = (
        "/api/communication/whiteboard/users/"
        f"{student_user.public_id}/snapshot/"
    )
    first = {
        "kind": "academy-board",
        "version": 1,
        "revision": 0,
        "items": [_stroke("stroke-a")],
    }
    assert (
        student_client.put(
            snap_url,
            {"snapshot": first, "base_revision": 0},
            format="json",
        ).status_code
        == status.HTTP_200_OK
    )
    stale = {
        "kind": "academy-board",
        "version": 1,
        "revision": 0,
        "items": [_stroke("stroke-b")],
    }
    resp = student_client.put(
        snap_url,
        {"snapshot": stale, "base_revision": 0},
        format="json",
    )
    assert resp.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    ids = [item["id"] for item in board.snapshot_json["items"]]
    assert ids == ["stroke-a", "stroke-b"]


def _snap_url(user):
    return "/api/communication/whiteboard/users/" f"{user.public_id}/snapshot/"


def _put_board(client, user, items, base, removed=None):
    body = {
        "snapshot": {
            "kind": "academy-board",
            "version": 1,
            "revision": base,
            "items": items,
        },
        "base_revision": base,
        "removed_ids": removed or [],
    }
    return client.put(_snap_url(user), body, format="json")


@override_settings(WHITEBOARD_ENABLED=True)
def test_put_keeps_stroke_the_client_never_saw(student_client, student_user):
    """Копия с той же версией не должна стирать чужой штрих."""
    first = _put_board(student_client, student_user, [_stroke("stroke-a")], 0)
    assert first.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    revision = board.snapshot_json["revision"]
    second = _put_board(
        student_client,
        student_user,
        [_stroke("stroke-b")],
        revision,
    )
    assert second.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    ids = [item["id"] for item in board.snapshot_json["items"]]
    assert ids == ["stroke-a", "stroke-b"]


@override_settings(WHITEBOARD_ENABLED=True)
def test_removed_ids_do_not_come_back(student_client, student_user):
    saved = _put_board(
        student_client,
        student_user,
        [_stroke("stroke-a"), _stroke("stroke-b")],
        0,
    )
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    revision = board.snapshot_json["revision"]
    erased = _put_board(
        student_client,
        student_user,
        [_stroke("stroke-a")],
        revision,
        removed=["stroke-b"],
    )
    assert erased.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    ids = [item["id"] for item in board.snapshot_json["items"]]
    assert ids == ["stroke-a"]

    stale = _put_board(
        student_client,
        student_user,
        [_stroke("stroke-a"), _stroke("stroke-b")],
        0,
    )
    assert stale.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    ids = [item["id"] for item in board.snapshot_json["items"]]
    assert ids == ["stroke-a"]


@override_settings(WHITEBOARD_ENABLED=True)
def test_erased_stroke_is_not_drawn_again(student_user):
    async def run():
        student = WebsocketCommunicator(
            application, _ws_path(student_user, student_user)
        )
        connected, _ = await student.connect()
        assert connected
        await student.receive_json_from()
        await student.send_json_to(
            {
                "event": "remove",
                "payload": {"client": "tab-student", "ids": ["stroke01"]},
            }
        )
        removed = await student.receive_json_from()
        assert removed["event"] == "remove"
        await student.send_json_to(
            {
                "event": "commit",
                "payload": {"client": "tab-student", "item": _stroke()},
            }
        )
        again = await student.receive_json_from()
        assert again["event"] == "remove"
        assert again["payload"]["ids"] == ["stroke01"]
        board = await sync_to_async(UserBoard.objects.get)(owner=student_user)
        assert board.snapshot_json["items"] == []
        await student.send_json_to(
            {
                "event": "commit",
                "payload": {
                    "client": "tab-student",
                    "item": _stroke(),
                    "restore": True,
                },
            }
        )
        restored = await student.receive_json_from()
        assert restored["event"] == "commit"
        assert restored["payload"]["item"]["id"] == "stroke01"
        board = await sync_to_async(UserBoard.objects.get)(owner=student_user)
        ids = [item["id"] for item in board.snapshot_json["items"]]
        assert ids == ["stroke01"]
        assert "stroke01" not in board.snapshot_json["removed"]
        await student.disconnect()

    _run(run)


@override_settings(WHITEBOARD_ENABLED=True)
def test_far_stroke_and_picture_fit_on_the_canvas(
    student_client, student_user
):
    stroke = _stroke("strokefar")
    stroke["points"] = [[-40000, 250000], [80000, -10]]
    picture = {
        "id": "imagefar01",
        "type": "image",
        "src": "/media/board.png",
        "x": -12000,
        "y": 90000,
        "w": 320,
        "h": 180,
    }
    saved = _put_board(student_client, student_user, [stroke, picture], 0)
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    stored = {item["id"]: item for item in board.snapshot_json["items"]}
    assert stored["strokefar"]["points"][0] == [-40000, 250000]
    assert stored["imagefar01"]["x"] == -12000

    outside = _stroke("strokeout")
    outside["points"] = [[10_000_000, 0], [0, 0]]
    rejected = _put_board(
        student_client,
        student_user,
        [outside],
        board.snapshot_json["revision"],
    )
    assert rejected.status_code == status.HTTP_400_BAD_REQUEST


@override_settings(WHITEBOARD_ENABLED=True)
def test_layer_is_saved_and_strokes_stay(student_client, student_user):
    back = _stroke("backline1")
    back["z"] = 2
    front = _note("frontnote")
    front["z"] = 9
    saved = _put_board(student_client, student_user, [back, front], 0)
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    by_id = {row["id"]: row for row in board.snapshot_json["items"]}
    assert by_id["backline1"]["z"] == 2
    assert by_id["frontnote"]["z"] == 9
    assert by_id["backline1"]["points"] == [[10, 10], [40, 30]]

    plain = _stroke("plainline")
    again = _put_board(
        student_client,
        student_user,
        [plain],
        board.snapshot_json["revision"],
    )
    assert again.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    stored = {row["id"]: row for row in board.snapshot_json["items"]}
    assert "z" not in stored["plainline"]
    assert stored["backline1"]["z"] == 2
    assert stored["frontnote"]["text"] == "Привет"


def _note(item_id="textnote1"):
    return {
        "id": item_id,
        "type": "text",
        "text": "Привет",
        "x": 12,
        "y": 40,
        "w": 140,
        "h": 40,
        "color": "#E11D48",
        "font": "hand",
        "size": 28,
    }


@pytest.mark.parametrize("mode", ["text", "code"])
def test_board_font_size_limits(mode):
    for size in (8, 12, 72):
        note = dict(_note(), mode=mode, size=size)
        assert validate_item(note)["size"] == size
    for size in (7, 73):
        with pytest.raises(BoardDocumentError):
            validate_item(dict(_note(), mode=mode, size=size))


@override_settings(WHITEBOARD_ENABLED=True)
def test_text_keeps_font_and_color(student_client, student_user):
    saved = _put_board(student_client, student_user, [_note()], 0)
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    item = board.snapshot_json["items"][0]
    assert item["text"] == "Привет"
    assert item["font"] == "hand"
    assert item["color"] == "#E11D48"
    assert item["size"] == 28

    bad = _note("textnote2")
    bad["font"] = "arbitrary-css"
    rejected = _put_board(
        student_client,
        student_user,
        [bad],
        board.snapshot_json["revision"],
    )
    assert rejected.status_code == status.HTTP_400_BAD_REQUEST
    board.refresh_from_db()
    assert [row["id"] for row in board.snapshot_json["items"]] == ["textnote1"]
    assert board.snapshot_json["items"][0]["mode"] == "text"


@override_settings(WHITEBOARD_ENABLED=True)
def test_code_on_the_board_keeps_its_text(student_client, student_user):
    source = "print(1)\n" * 80
    assert len(source.strip()) > 500
    note = _note("codenote1")
    note["mode"] = "code"
    note["font"] = "mono"
    note["text"] = source
    saved = _put_board(student_client, student_user, [note], 0)
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    item = board.snapshot_json["items"][0]
    assert item["mode"] == "code"
    assert item["text"].startswith("print(1)")
    assert len(item["text"]) > 500

    indented = _note("codenote2")
    indented["mode"] = "code"
    indented["font"] = "mono"
    indented["text"] = "for i in range(4):\n    forward(100)\n"
    saved = _put_board(
        student_client,
        student_user,
        [indented],
        board.snapshot_json["revision"],
    )
    assert saved.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    stored = {row["id"]: row["text"] for row in board.snapshot_json["items"]}
    assert stored["codenote2"] == "for i in range(4):\n    forward(100)"

    long_plain = _note("longnote1")
    long_plain["text"] = "а" * 501
    saved = _put_board(
        student_client,
        student_user,
        [long_plain],
        board.snapshot_json["revision"],
    )
    assert saved.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    stored = {row["id"]: row["text"] for row in board.snapshot_json["items"]}
    assert len(stored["longnote1"]) == 501

    huge = _note("hugenote1")
    huge["text"] = "а" * 50_001
    rejected = _put_board(
        student_client,
        student_user,
        [huge],
        board.snapshot_json["revision"],
    )
    assert rejected.status_code == status.HTTP_400_BAD_REQUEST

    bad = _note("badmode01")
    bad["mode"] = "html"
    rejected = _put_board(
        student_client,
        student_user,
        [bad],
        board.snapshot_json["revision"],
    )
    assert rejected.status_code == status.HTTP_400_BAD_REQUEST
    board.refresh_from_db()
    assert [row["id"] for row in board.snapshot_json["items"]] == [
        "codenote1",
        "codenote2",
        "longnote1",
    ]


@override_settings(WHITEBOARD_ENABLED=True)
def test_two_people_see_the_same_text(mentor_user, student_user):
    async def run():
        student = WebsocketCommunicator(
            application, _ws_path(student_user, student_user)
        )
        mentor = WebsocketCommunicator(
            application, _ws_path(student_user, mentor_user)
        )
        student_ok, _ = await student.connect()
        mentor_ok, _ = await mentor.connect()
        assert student_ok
        assert mentor_ok
        await student.receive_json_from()
        await mentor.receive_json_from()
        await student.send_json_to(
            {
                "event": "commit",
                "payload": {"client": "tab-student", "item": _note()},
            }
        )
        own = await student.receive_json_from()
        peer = await mentor.receive_json_from()
        assert own["event"] == "commit"
        assert peer["payload"]["item"]["text"] == "Привет"
        assert peer["payload"]["item"]["font"] == "hand"
        assert peer["payload"]["item"]["color"] == "#E11D48"
        board = await sync_to_async(UserBoard.objects.get)(owner=student_user)
        stored = board.snapshot_json["items"][0]
        assert stored["text"] == "Привет"
        assert stored["font"] == "hand"
        await student.disconnect()
        await mentor.disconnect()

    _run(run)


@override_settings(WHITEBOARD_ENABLED=True)
def test_cursors_are_seen_and_strokes_stay(mentor_user, student_user):
    async def run():
        student = WebsocketCommunicator(
            application, _ws_path(student_user, student_user)
        )
        mentor = WebsocketCommunicator(
            application, _ws_path(student_user, mentor_user)
        )
        student_ok, _ = await student.connect()
        mentor_ok, _ = await mentor.connect()
        assert student_ok
        assert mentor_ok
        await student.receive_json_from()
        await mentor.receive_json_from()
        await student.send_json_to(
            {
                "event": "cursor",
                "payload": {
                    "client": "tab-student",
                    "x": 12.26,
                    "y": -4,
                },
            }
        )
        own = await student.receive_json_from()
        peer = await mentor.receive_json_from()
        assert own["event"] == "cursor"
        assert peer["event"] == "cursor"
        assert peer["payload"]["x"] == 12.3
        assert peer["payload"]["y"] == -4.0
        assert peer["payload"]["name"] == "Студент"
        assert peer["payload"]["author"] == str(student_user.public_id)
        assert "gone" not in peer["payload"]
        exists = await sync_to_async(
            lambda: UserBoard.objects.filter(owner=student_user).exists()
        )()
        assert exists is False

        await mentor.send_json_to(
            {
                "event": "cursor",
                "payload": {"client": "tab-mentor", "x": 40, "y": 8},
            }
        )
        seen = await student.receive_json_from()
        await mentor.receive_json_from()
        assert seen["payload"]["name"] == "Ментор"
        assert seen["payload"]["x"] == 40

        await student.send_json_to(
            {
                "event": "cursor",
                "payload": {"client": "tab-student", "x": "нет"},
            }
        )
        await student.send_json_to(
            {
                "event": "commit",
                "payload": {"client": "tab-student", "item": _stroke()},
            }
        )
        own_stroke = await student.receive_json_from()
        peer_stroke = await mentor.receive_json_from()
        assert own_stroke["event"] == "commit"
        assert peer_stroke["event"] == "commit"
        assert peer_stroke["payload"]["item"]["id"] == "stroke01"
        board = await sync_to_async(UserBoard.objects.get)(owner=student_user)
        stored = [row["id"] for row in board.snapshot_json["items"]]
        assert stored == ["stroke01"]

        await student.disconnect()
        left = await mentor.receive_json_from()
        assert left["event"] == "cursor"
        assert left["payload"]["gone"] is True
        assert left["payload"]["author"] == str(student_user.public_id)
        await mentor.disconnect()

    _run(run)


@override_settings(WHITEBOARD_ENABLED=True)
def test_palette_color_is_saved(student_client, student_user):
    stroke = _stroke("orangeline")
    stroke["color"] = "#F97316"
    saved = _put_board(student_client, student_user, [stroke], 0)
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    assert board.snapshot_json["items"][0]["color"] == "#F97316"

    bad = _stroke("badcolor1")
    bad["color"] = "#123456"
    rejected = _put_board(
        student_client,
        student_user,
        [bad],
        board.snapshot_json["revision"],
    )
    assert rejected.status_code == status.HTTP_400_BAD_REQUEST


def _signed_storage_url(file_name):
    return (
        "https://s3.example/bervinov-academy-videos/media/"
        f"{file_name}?X-Amz-Algorithm=AWS4-HMAC-SHA256"
        "&X-Amz-Expires=86400&X-Amz-Signature=expired"
    )


@override_settings(WHITEBOARD_ENABLED=True)
def test_photo_stays_after_signed_link_expires(student_client, student_user):
    """Вчерашняя подпись S3 протухает. Картинка остаётся в документе доски."""
    from django.core.files.uploadedfile import SimpleUploadedFile
    from rest_framework.test import APIClient

    from communication.models import BoardAsset

    png = b"\x89PNG\r\n\x1a\nphoto-on-board"
    asset = BoardAsset.objects.create(
        uploaded_by=student_user,
        file=SimpleUploadedFile("photo.png", png, content_type="image/png"),
        original_name="photo.png",
        content_type="image/png",
        size=len(png),
    )
    UserBoard.objects.create(
        owner=student_user,
        updated_by=student_user,
        snapshot_json={
            "kind": "academy-board",
            "version": 1,
            "revision": 3,
            "items": [
                _stroke("stroke-a"),
                {
                    "id": "photo0001",
                    "type": "image",
                    "src": _signed_storage_url(asset.file.name),
                    "x": 40,
                    "y": 50,
                    "w": 320,
                    "h": 180,
                },
            ],
            "removed": ["erased001"],
        },
    )

    opened = student_client.post(
        "/api/communication/whiteboard/studio/token/",
        {},
        format="json",
    )
    assert opened.status_code == status.HTTP_200_OK
    snap = opened.data["snapshot"]
    by_id = {item["id"]: item for item in snap["items"]}
    stable = f"/api/communication/board-assets/{asset.public_id}/file/"
    assert by_id["stroke-a"]["type"] == "stroke"
    assert by_id["photo0001"]["src"] == stable
    assert "X-Amz" not in by_id["photo0001"]["src"]
    assert snap["removed"] == ["erased001"]

    board = UserBoard.objects.get(owner=student_user)
    stored = {row["id"]: row for row in board.snapshot_json["items"]}
    assert stored["photo0001"]["src"] == stable
    assert stored["stroke-a"]["points"][0] == [10, 10]

    anon = APIClient()
    fetched = anon.get(stable)
    assert fetched.status_code == status.HTTP_200_OK
    assert b"".join(fetched.streaming_content) == png

    again = student_client.post(
        "/api/communication/whiteboard/studio/token/",
        {},
        format="json",
    )
    again_ids = [item["id"] for item in again.data["snapshot"]["items"]]
    assert again_ids == ["stroke-a", "photo0001"]

    put = _put_board(
        student_client,
        student_user,
        [_stroke("stroke-b")],
        board.snapshot_json["revision"],
    )
    assert put.status_code == status.HTTP_200_OK
    board.refresh_from_db()
    ids = [item["id"] for item in board.snapshot_json["items"]]
    assert ids == ["stroke-a", "photo0001", "stroke-b"]
    photo = next(
        item
        for item in board.snapshot_json["items"]
        if item["id"] == "photo0001"
    )
    assert photo["src"] == stable
    assert board.snapshot_json["removed"] == ["erased001"]


@override_settings(WHITEBOARD_ENABLED=True)
def test_new_photo_is_stored_without_a_signed_url(
    student_client, student_user
):
    from django.core.files.uploadedfile import SimpleUploadedFile

    from communication.models import BoardAsset

    png = b"\x89PNG\r\n\x1a\nfresh-photo"
    uploaded = student_client.post(
        "/api/communication/board-assets/",
        {
            "file": SimpleUploadedFile(
                "fresh.png", png, content_type="image/png"
            )
        },
        format="multipart",
    )
    assert uploaded.status_code == status.HTTP_201_CREATED
    url = uploaded.data["url"]
    assert url.startswith("/api/communication/board-assets/")
    assert url.endswith("/file/")
    assert "X-Amz" not in url
    asset = BoardAsset.objects.get(uploaded_by=student_user)
    assert str(asset.public_id) in url

    saved = _put_board(
        student_client,
        student_user,
        [
            _stroke("stroke-a"),
            {
                "id": "photo0002",
                "type": "image",
                "src": _signed_storage_url(asset.file.name),
                "x": 8,
                "y": 12,
                "w": 200,
                "h": 120,
            },
        ],
        0,
    )
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    photo = next(
        item
        for item in board.snapshot_json["items"]
        if item["id"] == "photo0002"
    )
    assert photo["src"] == url
    assert [item["id"] for item in board.snapshot_json["items"]] == [
        "stroke-a",
        "photo0002",
    ]


@override_settings(WHITEBOARD_ENABLED=True)
def test_lesson_picture_on_the_board_keeps_a_stable_src(
    student_client, student_user
):
    from django.core.files.uploadedfile import SimpleUploadedFile

    from content.models import LessonAttachment

    png = b"\x89PNG\r\n\x1a\nlesson-sheet"
    row = LessonAttachment.objects.create(
        file=SimpleUploadedFile("sheet.png", png, content_type="image/png"),
        original_name="sheet.png",
        content_type="image/png",
        size=len(png),
        uploaded_by=student_user,
    )
    saved = _put_board(
        student_client,
        student_user,
        [
            {
                "id": "lessonpic1",
                "type": "image",
                "src": _signed_storage_url(row.file.name),
                "x": 10,
                "y": 20,
                "w": 400,
                "h": 220,
            }
        ],
        0,
    )
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    src = board.snapshot_json["items"][0]["src"]
    assert src == (f"/api/communication/lesson-images/{row.public_id}/file/")
    fetched = student_client.get(src)
    assert fetched.status_code == status.HTTP_200_OK
    assert b"".join(fetched.streaming_content) == png


@override_settings(WHITEBOARD_ENABLED=True)
def test_board_keeps_more_than_old_800_item_cap(student_client, student_user):
    items = [_stroke(f"stroke{index:03d}") for index in range(801)]
    saved = _put_board(student_client, student_user, items, 0)
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    assert len(board.snapshot_json["items"]) == 801


@override_settings(WHITEBOARD_ENABLED=True)
def test_long_stroke_is_not_cut_at_2500_points(student_client, student_user):
    stroke = _stroke("longline1")
    stroke["points"] = [[index, index % 40] for index in range(3000)]
    saved = _put_board(student_client, student_user, [stroke], 0)
    assert saved.status_code == status.HTTP_200_OK
    board = UserBoard.objects.get(owner=student_user)
    assert len(board.snapshot_json["items"][0]["points"]) == 3000
