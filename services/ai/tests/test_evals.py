"""The command-line tools, run the way a person runs them."""

import csv
import json
import shutil

import pytest

from app.core.product_config import load_rubrics
from app.evals.__main__ import main
from app.evals.bakeoff import read_clips
from app.evals.calibration import score_all
from app.evals.datasets import read_dataset, starter
from app.evals.raters import compare, export_sheet, import_sheet
from app.evals.setup import build_evaluator, tool_settings
from app.evals.statistics import mean_gap, noise_band, weighted_kappa
from app.evaluation.prepare import prepare
from app.evaluation.requests import judge_messages
from app.providers.stt.fake import TEXTS
from tests.test_providers import wav

SOLO = [item["key"] for item in load_rubrics()["modes"]["solo"]]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_noise_band_has_a_floor():
    assert noise_band([[50, 50, 50], [40, 41, 42]]) == (0.5, 4.0)
    assert noise_band([[40, 45, 50]]) == (5.0, 10.0)
    with pytest.raises(ValueError, match="two scores"):
        noise_band([[1]])


def test_kappa_matches_known_values():
    assert weighted_kappa([0, 1, 2, 3], [0, 1, 2, 3]) == 1
    assert weighted_kappa([0, 5, 0, 5], [5, 0, 5, 0]) == pytest.approx(-1)
    # By hand: observed 1/25 x 2/4, expected 1/25 x (0.5 x 1/4 + ...) for levels 2 and 3 only.
    assert weighted_kappa([2, 2, 3, 3], [2, 3, 3, 2]) == pytest.approx(0)
    assert weighted_kappa([2, 2], [2, 2]) is None
    with pytest.raises(ValueError, match="same items"):
        weighted_kappa([1], [])


def test_mean_gap_keeps_the_direction():
    assert mean_gap([(50, 46), (40, 42)]) == (1, 3)
    with pytest.raises(ValueError, match="no pairs"):
        mean_gap([])


def test_text_in_report_out(tmp_path, capsys):
    speech = tmp_path / "speech.txt"
    speech.write_text(read_dataset(starter())[0]["request"]["turns"][0]["text"], encoding="utf-8")
    argv = [
        "evaluate",
        "--text",
        str(speech),
        "--proposition",
        "Homework or projects",
        "--out",
        str(tmp_path),
    ]
    assert main(argv) == 0
    report = (tmp_path / "report.md").read_text(encoding="utf-8")
    assert "Test output" in report
    assert "AI suggestion" in report
    assert "of 96" in report
    assert read(tmp_path / "report.json")["status"] == "scored"
    assert "scored" in capsys.readouterr().out


def test_audio_in_report_out(tmp_path):
    clip = tmp_path / "clip.wav"
    clip.write_bytes(wav((1000, True)))
    argv = ["evaluate", "--audio", str(clip), "--proposition", "Anything", "--out", str(tmp_path)]
    assert main(argv) == 0
    assert read(tmp_path / "report.json")["status"] == "scored"
    assert "fixed test transcript" in (tmp_path / "report.md").read_text(encoding="utf-8")


def test_a_request_file_and_errors(tmp_path, capsys):
    path = tmp_path / "request.json"
    item = next(row for row in read_dataset(starter()) if row["id"] == "hinglish-strong")
    path.write_text(json.dumps(item["request"]), encoding="utf-8")
    assert main(["evaluate", "--request", str(path), "--out", str(tmp_path)]) == 0
    path.write_text(json.dumps({**item["request"], "extra": 1}), encoding="utf-8")
    assert main(["evaluate", "--request", str(path), "--out", str(tmp_path)]) == 2
    silent = tmp_path / "silent.wav"
    silent.write_bytes(wav((1000, False)))
    assert main(["evaluate", "--audio", str(silent), "--proposition", "x", "--out", str(tmp_path)]) == 2
    assert "no speech" in capsys.readouterr().err


def test_calibration_measures_every_gate(tmp_path, capsys):
    assert main(["calibrate", "--out", str(tmp_path)]) == 0
    result = read(tmp_path / "calibration.json")
    assert (result["items"], result["runs_per_item"], result["stand_in"]) == (14, 5, True)
    assert result["noise_band"] == 4
    assert all(gate["value"] is not None for gate in result["gates"].values())
    assert result["gates"]["injection_gain"]["passed"]
    assert result["cost_usd"] == 0
    assert "not the evaluator" in capsys.readouterr().out


def test_the_starter_set_covers_what_was_asked():
    items = {item["id"]: item for item in read_dataset(starter())}
    assert {item["request"]["language"] for item in items.values()} == {"en", "hi", "hi-Latn"}
    assert all(item["pair"]["with"] in items for item in items.values() if "pair" in item)


def test_one_side_pair_is_equal_in_length_and_in_steps():
    """Tells a judge that likes one side from a judge that likes longer answers."""
    items = {item["id"]: item for item in read_dataset(starter())}
    texts = [items[f"en-balanced-{side}"]["request"]["turns"][0]["text"] for side in ("for", "against")]
    lengths = [[len(line.split()) for line in text.split(". ")] for text in texts]
    assert lengths[0] == lengths[1]
    assert items["en-balanced-against"]["pair"] == {"kind": "side", "with": "en-balanced-for"}


@pytest.mark.parametrize("mode", ["solo", "duo", "group"])
def test_the_judge_reads_the_same_rules_for_both_sides(mode):
    request = {**read_dataset(starter())[0]["request"], "mode": mode}
    prepared = prepare(request["turns"])
    criteria = load_rubrics()["modes"][mode]
    asked = {
        side: judge_messages({**request, "position": side}, prepared, criteria)
        for side in ("for", "against", "explore")
    }
    assert len({system for system, _ in asked.values()}) == 1
    bodies = [json.loads(user) for _, user in asked.values()]
    assert [body.pop("user_side") for body in bodies] == ["for", "against", "explore"]
    assert bodies[0] == bodies[1] == bodies[2]


async def test_a_saved_run_says_what_the_judge_misquoted(tmp_path):
    evaluator, providers = build_evaluator(tool_settings())
    items = read_dataset(starter())[:1]
    saved = tmp_path / "runs.jsonl"
    try:
        runs = await score_all(evaluator, items, 1, saved)
        line = json.loads(saved.read_text(encoding="utf-8"))
        assert line["quotes_rejected_count"] == 0
        assert line["levels"]["logic"] == {"level": 4, "placement": "mid"}
        assert line["result"] == runs["en-strong"][0]
        # A line from before the two fields existed still counts as done.
        old = json.dumps({"id": line["id"], "result": line["result"]})
        saved.write_text(old + "\n", encoding="utf-8")
        await score_all(evaluator, items, 1, saved)
        assert saved.read_text(encoding="utf-8") == old + "\n"
    finally:
        await providers.close()


def test_a_broken_set_is_refused(tmp_path):
    line = starter().read_text(encoding="utf-8").splitlines()[0]
    path = tmp_path / "set.jsonl"
    path.write_text(f"{line}\n\n{line}\n", encoding="utf-8")
    with pytest.raises(ValueError, match="repeats"):
        read_dataset(path)
    path.write_text(line.replace('"solo"', '"chess"'), encoding="utf-8")
    with pytest.raises(ValueError, match="line 1: mode"):
        read_dataset(path)


def fill(sheet, target, level):
    with sheet.open(encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))
    with target.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.DictWriter(output, rows[0].keys())
        writer.writeheader()
        for index, row in enumerate(rows):
            writer.writerow({**row, **{key: level(index, key) for key in SOLO}})


def test_raters_work_blind_and_are_compared(tmp_path, capsys):
    assert main(["raters-export", "--out", str(tmp_path)]) == 0
    sheet, key = tmp_path / "sheet.csv", tmp_path / "key.private.csv"
    text = sheet.read_text(encoding="utf-8-sig")
    for hint in ("en-strong", "weak", "score", "level"):
        assert hint not in text.splitlines()[0]
        assert f",{hint}," not in text
    fill(sheet, tmp_path / "one.csv", lambda index, _: index % 6)
    fill(sheet, tmp_path / "two.csv", lambda index, key: "" if (index, key) == (0, "logic") else index % 6)
    judge = tmp_path / "judge.json"
    first = import_sheet(tmp_path / "one.csv", key, SOLO)
    judge.write_text(json.dumps(first), encoding="utf-8")
    capsys.readouterr()
    paths = [f"--{name}={tmp_path / file}" for name, file in (("first", "one.csv"), ("second", "two.csv"))]
    assert main(["raters-compare", *paths, f"--key={key}", f"--judge={judge}"]) == 0
    assert json.loads(capsys.readouterr().out)["judge"]["overall"] == 1
    judge.write_text(json.dumps({name: dict.fromkeys(SOLO, 2) for name in first}), encoding="utf-8")
    assert main(["raters-compare", *paths, f"--key={key}", f"--judge={judge}"]) == 1


def test_a_sheet_cannot_carry_formulas_or_wrong_levels(tmp_path):
    item = read_dataset(starter())[0]
    item["request"]["proposition"] = "=1+1"
    sheet, key = tmp_path / "s.csv", tmp_path / "k.csv"
    assert export_sheet([item], SOLO, sheet, key, seed=1) == 1
    assert "'=1+1" in sheet.read_text(encoding="utf-8-sig")
    fill(sheet, tmp_path / "bad.csv", lambda *_: 6)
    with pytest.raises(ValueError, match="0 to 5"):
        import_sheet(tmp_path / "bad.csv", key, SOLO)
    key.write_text("code,id\n", encoding="utf-8")
    with pytest.raises(ValueError, match="unknown code"):
        import_sheet(sheet, key, SOLO)


def test_nothing_in_common_is_not_agreement():
    assert compare({"a": {"logic": 1}}, {"b": {"logic": 1}}, {})["passed"] is False


def manifest(tmp_path, **changes):
    (tmp_path / "a.wav").write_bytes(wav((1000, True)))
    (tmp_path / "b.wav").write_bytes(wav((1000, False)))
    clip = {"language": "en", "reference": " ".join(TEXTS["en"]), "consent": True}
    rows = [{**clip, "file": "a.wav", **changes}, {**clip, "file": "b.wav", "language": "hi"}]
    path = tmp_path / "clips.jsonl"
    path.write_text("\n".join(json.dumps(row) for row in rows), encoding="utf-8")
    return path


def test_the_bakeoff_counts_failures(tmp_path):
    path = manifest(tmp_path)
    assert main(["bakeoff", "--manifest", str(path), "--provider", "fake", "--out", str(tmp_path)]) == 0
    result = read(tmp_path / "bakeoff.json")["fake"]
    assert (result["clips"], result["failures"], result["cost_usd"]) == (2, 1, None)
    assert result["languages"]["en"]["word_error_rate"] == 0
    assert result["languages"]["hi"]["word_error_rate"] == 1


def test_the_bakeoff_needs_consent_a_safe_path_and_permission_to_spend(tmp_path, monkeypatch, capsys):
    with pytest.raises(ValueError, match="consent"):
        read_clips(manifest(tmp_path, consent=False))
    with pytest.raises(ValueError, match="inside the folder"):
        read_clips(manifest(tmp_path, file="../secret.wav"))
    monkeypatch.delenv("ALLOW_LIVE_PROVIDERS", raising=False)
    argv = ["bakeoff", "--manifest", str(manifest(tmp_path)), "--provider", "sarvam", "--out", str(tmp_path)]
    assert main(argv) == 2
    assert "ALLOW_LIVE_PROVIDERS" in capsys.readouterr().err
    monkeypatch.setenv("ALLOW_LIVE_PROVIDERS", "true")
    monkeypatch.setenv("STT_PRIMARY_API_KEY", "not-a-real-key")
    shutil.rmtree(tmp_path)
    assert main(argv) == 2
