from collections import Counter
import importlib.util
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
PACKS = ROOT / "content-packs"
MODULE = PACKS / "build_ege_n4_archive.py"
if str(PACKS) not in sys.path:
    sys.path.insert(0, str(PACKS))


def load_builder():
    spec = importlib.util.spec_from_file_location("n4_archive", MODULE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_three_prototypes_ten_each():
    pack = load_builder()
    tasks, files, shots = pack.build_pack()
    assert len(tasks) == 30
    counts = Counter(row["prototype_name"] for row in tasks)
    assert counts == {"Обычные": 10, "Слово": 10, "Авторские": 10}
    by_code = Counter(row["prototype_code"] for row in tasks)
    assert by_code == {"4.1": 10, "4.3": 10, "4.4": 10}
    keys = [row["import_key"] for row in tasks]
    assert len(keys) == len(set(keys))
    titles = [row["short_title"] for row in tasks]
    assert len(titles) == len(set(titles))
    answers = [row["answer_key"] for row in tasks]
    assert all(str(item).strip() for item in answers)
    assert len(files) == 30
    assert set(shots) == {"Обычные", "Слово", "Авторские"}
    for row in tasks:
        name = row["images"][0]
        assert name in files
        assert f"images/{name}" in row["body"]
        assert "Inter" in files[name] or "#1D4ED8" in files[name]
        assert "#6366f1" not in files[name]
        assert "<pre><code>корень" in row["solution_text"]


def test_ordinary_sum_and_one_code_answers():
    pack = load_builder()
    from build_ege_n4 import best_codes, shortest_one

    tasks, _files, _shots = pack.build_pack()
    ordinary = [row for row in tasks if row["prototype_code"] == "4.1"]
    assert ordinary[0]["answer_key"] == str(
        sum(len(item) for item in best_codes(["0", "10"], 2))
    )
    assert ordinary[6]["answer_key"] == shortest_one(
        ["1", "010", "000"], "max"
    )


def test_word_and_authored_spot_checks():
    pack = load_builder()
    tasks, _files, _shots = pack.build_pack()
    words = [row for row in tasks if row["prototype_code"] == "4.3"]
    authored = [row for row in tasks if row["prototype_code"] == "4.4"]
    assert words[0]["answer_key"] == "6"
    assert "МАМА" in words[0]["body"]
    assert authored[4]["answer_key"] == "БАВ"
    assert authored[5]["answer_key"] == "100"
    assert authored[8]["answer_key"] == "5"
