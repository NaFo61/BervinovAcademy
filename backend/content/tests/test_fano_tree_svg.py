import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MODULE = ROOT / "content-packs" / "fano_tree.py"


def load_fano_tree():
    spec = importlib.util.spec_from_file_location("fano_tree", MODULE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_compact_academy_tree_for_task_four():
    fano = load_fano_tree()
    pairs = [
        ("Г", "11"),
        ("Д", "1000"),
        ("Е", "010"),
        ("Ж", "1001"),
        ("З", "011"),
    ]
    svg = fano.tree_svg(pairs, "Пример: известные буквы", need=3)

    assert "Segoe UI, Arial" not in svg
    assert "#6366f1" not in svg
    assert "#ddd6fe" not in svg
    assert "Inter" in svg
    assert "#1D4ED8" in svg
    assert "#0B1226" in svg
    assert "000" in svg
    assert "101" in svg
    assert "Г" in svg

    width = int(svg.split('width="', 1)[1].split('"', 1)[0])
    assert width < 900

    circles = svg.count("<circle")
    assert 8 <= circles <= 24
    assert svg.endswith("\n")


def test_occupied_leaf_has_no_children():
    fano = load_fano_tree()
    nodes = fano.tree_nodes([("А", "11"), ("Б", "00")], need=1)
    assert nodes["11"]["kind"] == "known"
    assert "110" not in nodes
    assert "111" not in nodes
    assert nodes["01"]["kind"] == "free"
    assert nodes["10"]["kind"] == "free"


def test_found_letters_use_green():
    fano = load_fano_tree()
    svg = fano.tree_svg(
        [("Н", "11"), ("К", "0")],
        found={"К"},
    )
    assert "#047857" in svg
    assert "Найденный код" in svg
    assert svg.endswith("\n")


def test_tree_text_matches_site_parser():
    fano = load_fano_tree()
    text = fano.tree_text([("А", "11"), ("Б", "00")], need=1)
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    assert lines[0] == "корень"
    nodes = {}
    for line in lines[1:]:
        code = line.split()[0]
        if line.endswith("свободная ветвь"):
            nodes[code] = "free"
        elif "буква" in line:
            nodes[code] = "letter"
        else:
            nodes[code] = "junction"
    assert nodes["00"] == "letter"
    assert nodes["11"] == "letter"
    assert "free" in nodes.values()
    for code, kind in nodes.items():
        if code:
            parent = code[:-1]
            assert parent == "" or parent in nodes
        if kind == "junction":
            assert code + "0" in nodes
            assert code + "1" in nodes
