"""TARQ evaluation tools. Run ``python -m app.evals --help``."""

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any

from pydantic import SecretStr

from app.core.config import ConfigError, Settings
from app.core.logging import configure_logging
from app.core.product_config import load_rubrics
from app.evals.bakeoff import MIME, read_clips, run_bakeoff
from app.evals.calibration import Paused, score_all, summarise
from app.evals.datasets import read_dataset, starter
from app.evals.raters import compare, export_sheet, import_sheet
from app.evals.report_text import as_markdown
from app.evals.setup import build_evaluator, is_stand_in, tool_settings
from app.providers.base import ProviderError, STTProvider, STTRequest
from app.providers.http import ProviderHttp
from app.providers.registry import STT, live_key, stt_key
from app.providers.stt.fake import FakeSTTProvider
from app.providers.stt.routing import NoSpeech, transcribe

STT_MODELS = {"sarvam": "saaras:v4", "deepgram": "nova-3", "groq": "whisper-large-v3"}


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def _json(value: Any) -> str:  # noqa: ANN401
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


async def _evaluate(args: argparse.Namespace) -> int:
    evaluator, providers = build_evaluator(tool_settings(args.providers))
    try:
        if args.request:
            request = json.loads(args.request.read_text(encoding="utf-8"))
        else:
            turn: dict[str, Any] = {"id": "U1", "participant": "user"}
            confidence = None
            if args.audio:
                audio = STTRequest(args.audio.read_bytes(), MIME[args.audio.suffix.lower()], args.language)
                heard = await transcribe(providers.stt, audio)
                confidence = heard.confidence
                turn["text"] = heard.text
                turn["segments"] = [
                    {"text": item.text, "start_ms": item.start_ms, "end_ms": item.end_ms}
                    for item in heard.segments
                ]
            else:
                turn["text"] = args.text.read_text(encoding="utf-8").strip()
            request = {
                "schema_version": 1,
                "mode": "solo",
                "language": args.language,
                "proposition": args.proposition,
                "position": args.position,
                "stt_confidence": confidence,
                "turns": [turn],
            }
        result = await evaluator.run(request)
    finally:
        await providers.close()
    _write(args.out / "report.json", _json(result))
    _write(args.out / "report.md", as_markdown(request, result, stand_in=is_stand_in(providers)))
    sys.stdout.write(f"{result['status']}: {args.out / 'report.md'}\n")
    return 0


async def _calibrate(args: argparse.Namespace) -> int:
    evaluator, providers = build_evaluator(tool_settings(args.providers))
    items = read_dataset(args.dataset)
    name = f"runs.{args.dataset.stem}.{args.providers.stem}.jsonl"
    saved = None if is_stand_in(providers) else args.out / name
    try:
        runs = await score_all(evaluator, items, args.times, saved)
    finally:
        await providers.close()
    summary = {**summarise(items, runs), "stand_in": is_stand_in(providers), "dataset": args.dataset.name}
    levels = {
        name: {row["key"]: row["level"] for row in rows[0]["criteria"] if row["level"] is not None}
        for name, rows in runs.items()
    }
    _write(args.out / "calibration.json", _json(summary))
    _write(args.out / "judge-levels.json", _json(levels))
    sys.stdout.write(_json(summary))
    if summary["stand_in"]:
        sys.stdout.write("A stand-in gave these levels. They prove the tool, not the evaluator.\n")
    return 1 if summary["unexpected_status"] else 0


def _speech_providers(
    settings: Settings, names: list[str]
) -> tuple[dict[str, STTProvider], list[ProviderHttp]]:
    keys: dict[str, SecretStr | None] = {
        "sarvam": settings.stt_primary_api_key,
        "deepgram": settings.stt_fallback_api_key,
        "groq": stt_key("groq", settings),
    }
    providers: dict[str, STTProvider] = {}
    https = []
    for name in names:
        if name == "fake":
            providers[name] = FakeSTTProvider(settings.app_env)
            continue
        key = live_key(name, tuple(STT), "the comparison", keys[name], settings)
        http = ProviderHttp(name, timeout_s=60, retries=1)
        https.append(http)
        providers[name] = STT[name](http, api_key=key, model=STT_MODELS[name])
    return providers, https


async def _bakeoff(args: argparse.Namespace) -> int:
    providers, https = _speech_providers(tool_settings(), args.provider)
    try:
        report = await run_bakeoff(providers, read_clips(args.manifest))
    finally:
        for http in https:
            await http.close()
    _write(args.out / "bakeoff.json", _json(report))
    sys.stdout.write(_json(report))
    return 0


def _criteria(mode: str = "solo") -> list[str]:
    return [item["key"] for item in load_rubrics()["modes"][mode]]


async def _raters_export(args: argparse.Namespace) -> int:
    args.out.mkdir(parents=True, exist_ok=True)
    items = [item for item in read_dataset(args.dataset) if item["request"]["mode"] == "solo"]
    count = export_sheet(
        items, _criteria(), args.out / "sheet.csv", args.out / "key.private.csv", seed=args.seed
    )
    sys.stdout.write(f"{count} arguments: give {args.out / 'sheet.csv'} to each rater, keep the key file\n")
    return 0


async def _raters_compare(args: argparse.Namespace) -> int:
    first, second = (import_sheet(path, args.key, _criteria()) for path in (args.first, args.second))
    result = compare(first, second, json.loads(args.judge.read_text(encoding="utf-8")))
    sys.stdout.write(_json(result))
    return 0 if result["passed"] else 1


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(
        prog="python -m app.evals", description="Prove the evaluator without a screen."
    )
    commands = root.add_subparsers(required=True)

    def command(name: str, run: Any, text: str) -> argparse.ArgumentParser:  # noqa: ANN401
        item = commands.add_parser(name, help=text)
        item.set_defaults(run=run)
        return item

    out = Path("eval-output")
    live = Path(os.environ.get("PROVIDER_CONFIG_PATH") or "config/providers.json")
    one = command("evaluate", _evaluate, "one debate in, report.json and report.md out")
    source = one.add_mutually_exclusive_group(required=True)
    source.add_argument("--request", type=Path, help="a full request in the shape of evaluation-request")
    source.add_argument("--text", type=Path, help="a text file with what was said")
    source.add_argument("--audio", type=Path, help="a recording: " + ", ".join(MIME))
    one.add_argument("--proposition", default="")
    one.add_argument("--position", choices=("for", "against", "explore"), default="for")
    one.add_argument("--language", choices=("en", "hi", "hi-Latn"), default="en")
    one.add_argument("--providers", type=Path, default=live)
    one.add_argument("--out", type=Path, default=out)

    many = command("calibrate", _calibrate, "score a set several times and check the gates of PRD 47.3")
    many.add_argument("--dataset", type=Path, default=starter())
    many.add_argument("--times", type=int, default=5)
    many.add_argument("--providers", type=Path, default=live)
    many.add_argument("--out", type=Path, default=out)

    speech = command("bakeoff", _bakeoff, "compare speech providers on recorded clips")
    speech.add_argument("--manifest", type=Path, required=True)
    speech.add_argument("--provider", action="append", choices=("fake", *STT), required=True)
    speech.add_argument("--out", type=Path, default=out)

    sheet = command("raters-export", _raters_export, "make a blind sheet for two human raters")
    sheet.add_argument("--dataset", type=Path, default=starter())
    sheet.add_argument("--seed", type=int, default=1)
    sheet.add_argument("--out", type=Path, default=out)

    people = command(
        "raters-compare", _raters_compare, "agreement of the raters with each other and the judge"
    )
    for name in ("first", "second", "key", "judge"):
        people.add_argument(f"--{name}", type=Path, required=True)
    return root


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    configure_logging("warning", "evals")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    try:
        code: int = asyncio.run(args.run(args))
    except (ConfigError, ProviderError, NoSpeech, Paused, ValueError, KeyError, OSError) as error:
        sys.stderr.write(f"Stopped. {error}\n")
        return 2
    return code


if __name__ == "__main__":
    raise SystemExit(main())
