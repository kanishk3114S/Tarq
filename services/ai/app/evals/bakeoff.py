"""Compares speech providers on the same clips: word and character error rate, time and cost (PRD 42.2)."""

import json
import statistics
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.core.text import character_error_rate, word_error_rate
from app.providers.base import ProviderError, STTProvider, STTRequest
from app.providers.prices import cost_usd
from app.providers.stt.routing import NoSpeech, transcribe

PRICE_KEYS = {"sarvam": "stt.sarvam", "deepgram": "stt.deepgram_nova3_multilingual"}
MIME = {
    ".wav": "audio/wav",
    ".webm": "audio/webm",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".ogg": "audio/ogg",
}


def read_clips(manifest: Path) -> list[dict[str, Any]]:
    """Lines with file, language, reference and consent. A clip without recorded consent is refused."""
    clips = []
    for line in filter(str.strip, manifest.read_text(encoding="utf-8").splitlines()):
        clip = json.loads(line)
        path = (manifest.parent / clip["file"]).resolve()
        if not path.is_relative_to(manifest.parent.resolve()):
            raise ValueError("a clip must be inside the folder of its manifest")
        if clip.get("consent") is not True:
            raise ValueError(f"{clip['file']}: the speaker's consent is not recorded")
        clips.append({**clip, "path": path})
    return clips


async def run_bakeoff(providers: dict[str, STTProvider], clips: list[dict[str, Any]]) -> dict[str, Any]:
    """Failures are counted, never hidden: a provider that fails on a clip gets an error rate of 1 for it."""
    report: dict[str, Any] = {}
    for name, provider in providers.items():
        rows: dict[str, list[tuple[float, float]]] = defaultdict(list)
        times, failures, milliseconds = [], 0, 0
        for clip in clips:
            audio = clip["path"].read_bytes()
            request = STTRequest(audio, MIME[clip["path"].suffix.lower()], clip["language"])
            started = time.perf_counter()
            try:
                heard = await transcribe(provider, request)
            except (ProviderError, NoSpeech):
                failures += 1
                rows[clip["language"]].append((1.0, 1.0))
                continue
            times.append((time.perf_counter() - started) * 1000)
            milliseconds += heard.audio_duration_ms
            wanted = clip["reference"]
            rows[clip["language"]].append(
                (word_error_rate(wanted, heard.text), character_error_rate(wanted, heard.text))
            )
        report[name] = {
            "clips": len(clips),
            "failures": failures,
            "languages": {
                language: {
                    "clips": len(values),
                    "word_error_rate": round(statistics.fmean(row[0] for row in values), 4),
                    "character_error_rate": round(statistics.fmean(row[1] for row in values), 4),
                }
                for language, values in sorted(rows.items())
            },
            "median_latency_ms": round(statistics.median(times)) if times else None,
            "cost_usd": cost_usd({PRICE_KEYS[name]: milliseconds}) if name in PRICE_KEYS else None,
        }
    return report
