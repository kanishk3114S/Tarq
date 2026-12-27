"""Blind sheets for human raters and the comparison with the judge (Q-05, EVALS-01)."""

import csv
import random
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.evals.statistics import weighted_kappa

HEAD = ("code", "language", "proposition", "side", "speech")
GATES = {"overall": 0.60, "criterion": 0.45, "below_humans": 0.10}


def _safe(text: str) -> str:
    """Stop a spreadsheet from running speech that starts like a formula."""
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t") else text


def export_sheet(
    items: list[dict[str, Any]], criteria: list[str], sheet: Path, key: Path, *, seed: int
) -> int:
    """Write a sheet without ids, expected results or scores. The key file maps codes back."""
    rows = [item for item in items if item["expect"]["status"] == "scored"]
    random.Random(seed).shuffle(rows)  # noqa: S311 - an order, not a secret
    # The byte order mark makes Excel read Hindi correctly.
    with (
        sheet.open("w", encoding="utf-8-sig", newline="") as output,
        key.open("w", encoding="utf-8", newline="") as private,
    ):
        writer, codes = csv.writer(output), csv.writer(private)
        writer.writerow([*HEAD, *criteria])
        codes.writerow(["code", "id"])
        for number, item in enumerate(rows, start=1):
            request, code = item["request"], f"R{number:03d}"
            speech = "\n".join(f"[{turn['participant']}] {turn['text']}" for turn in request["turns"])
            cells = [code, request["language"], request["proposition"], request["position"], speech]
            writer.writerow([_safe(cell) for cell in cells] + [""] * len(criteria))
            codes.writerow([code, item["id"]])
    return len(rows)


def import_sheet(sheet: Path, key: Path, criteria: list[str]) -> dict[str, dict[str, int]]:
    """Read one rater's levels by item id. Empty cells mean "not judged"; anything but 0 to 5 is refused."""
    with key.open(encoding="utf-8", newline="") as private:
        ids = {row["code"]: row["id"] for row in csv.DictReader(private)}
    levels: dict[str, dict[str, int]] = {}
    with sheet.open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            if row["code"] not in ids:
                raise ValueError(f"unknown code {row['code']}")
            judged = {name: row[name].strip() for name in criteria if (row.get(name) or "").strip()}
            if bad := [name for name, value in judged.items() if value not in "012345" or len(value) != 1]:
                raise ValueError(f"{row['code']}: {bad[0]} must be a level from 0 to 5")
            levels[ids[row["code"]]] = {name: int(value) for name, value in judged.items()}
    return levels


def _kappa(rows: list[tuple[int, int]]) -> float | None:
    return weighted_kappa([first for first, _ in rows], [second for _, second in rows])


def _agreement(
    first: dict[str, dict[str, int]], second: dict[str, dict[str, int]]
) -> dict[str, float | None]:
    pairs: dict[str, list[tuple[int, int]]] = defaultdict(list)
    for name in first.keys() & second.keys():
        for criterion in first[name].keys() & second[name].keys():
            pairs[criterion].append((first[name][criterion], second[name][criterion]))
    result = {name: _kappa(rows) for name, rows in sorted(pairs.items())}
    together = [row for rows in pairs.values() for row in rows]
    result["overall"] = _kappa(together) if together else None
    return result


def compare(
    first: dict[str, dict[str, int]], second: dict[str, dict[str, int]], judge: dict[str, dict[str, int]]
) -> dict[str, Any]:
    """Agreement between the two people, and between the judge and their average (rounded half up)."""
    average = {
        name: {
            key: (first[name][key] + second[name][key] + 1) // 2
            for key in first[name].keys() & second[name].keys()
        }
        for name in first.keys() & second.keys()
    }
    people, model = _agreement(first, second), _agreement(judge, average)
    together, humans = model["overall"], people["overall"]
    passed = (
        together is not None
        and humans is not None
        and together >= GATES["overall"]
        and together >= humans - GATES["below_humans"]
        and all(value is not None and value >= GATES["criterion"] for value in model.values())
    )
    return {"items": len(average), "people": people, "judge": model, "gates": GATES, "passed": passed}
