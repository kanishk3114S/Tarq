"""Fetching, recognising and converting sound. The network and ffmpeg are scripted; the bytes are real."""

import asyncio
import base64
import hashlib
from pathlib import Path

import httpx
import pytest

from app.core.contracts import contract_issues
from app.core.product_config import PRODUCT_CONFIG_DIR, load_checked
from app.media.container import container_of
from app.media.ffmpeg import PLAYBACK, SPEECH, Ffmpeg, Unreadable
from app.media.files import Files
from app.media.service import Media
from app.providers.base import ProviderError
from app.providers.stt.fake import TEXTS, FakeSTTProvider
from tests.test_providers import wav

OPTIONS = load_checked(PRODUCT_CONFIG_DIR / "providers.json", "config/providers")["stt"]
WEBM = b"\x1a\x45\xdf\xa3" + b"0" * 200
ADDRESS = "https://storage.example/secret-signature"


class NoFfmpeg(Ffmpeg):
    def __init__(self):
        self._program = None


class ScriptedFfmpeg(Ffmpeg):
    """Gives back prepared sound and remembers what it was asked for."""

    def __init__(self, result):
        self._program = "ffmpeg"
        self.result, self.asked = result, []

    async def convert(self, data, mime, options, *, max_seconds):
        self.asked.append((mime, options, max_seconds))
        if isinstance(self.result, Exception):
            raise self.result
        return self.result if options == SPEECH else b"\x00\x00\x00\x20ftypM4A " + b"0" * 50


class Storage:
    def __init__(self, data, *, fail=0, put=200):
        self.data, self.fail, self.put, self.stored, self.reads = data, fail, put, None, 0

    def __call__(self, request):
        if request.method == "PUT":
            self.stored = (request.headers["content-type"], request.content)
            return httpx.Response(self.put)
        self.reads += 1
        return httpx.Response(503) if self.reads <= self.fail else httpx.Response(200, content=self.data)


def media(storage, ffmpeg=None, stt=None):
    files = Files(httpx.MockTransport(storage))
    return Media(stt or FakeSTTProvider("ci"), OPTIONS, files, ffmpeg or NoFfmpeg())


def ask(data, **changes):
    return {
        "turn_id": "trn_" + "a" * 32,
        "user_ref": "usr_" + "ab" * 32,
        "audio_url": ADDRESS,
        "mime_type": "audio/webm",
        "checksum": hashlib.sha256(data).hexdigest(),
        "max_seconds": 60,
        "max_bytes": 5_000_000,
        "language": "en",
        "roman": True,
        "keywords": ["homework"],
        "live": False,
        **changes,
    }


async def heard(service, request):
    assert contract_issues("transcribe-request", request) == []
    result = await service.transcribe(request)
    assert contract_issues("transcribe-result", result) == []
    return result


async def test_a_recording_becomes_words_without_ffmpeg():
    result = await heard(media(Storage(WEBM)), ask(WEBM))
    assert (result["status"], result["transcript"]["text"]) == ("ok", " ".join(TEXTS["en"]))
    assert result["usage"]["calls"] == 1


async def test_ffmpeg_makes_silence_and_length_measurable():
    ffmpeg = ScriptedFfmpeg(wav((1000, True)))
    assert (await heard(media(Storage(WEBM), ffmpeg), ask(WEBM)))["status"] == "ok"
    assert ffmpeg.asked == [("audio/webm", SPEECH, 60)]
    quiet = await heard(media(Storage(WEBM), ScriptedFfmpeg(wav((3000, False)))), ask(WEBM))
    assert (quiet["code"], quiet["retryable"], quiet["usage"]) == ("NO_SPEECH_DETECTED", False, None)
    long = await heard(media(Storage(WEBM), ScriptedFfmpeg(wav((9000, True)))), ask(WEBM, max_seconds=5))
    assert long["code"] == "FILE_TOO_LARGE"


@pytest.mark.parametrize(
    ("data", "changes", "code"),
    [
        (b"<html>not sound</html>", {}, "UNSUPPORTED_AUDIO"),
        (WEBM, {"mime_type": "audio/mp4"}, "UNSUPPORTED_AUDIO"),
        (WEBM, {"checksum": "0" * 64}, "UNSUPPORTED_AUDIO"),
        (WEBM, {"max_bytes": 100}, "FILE_TOO_LARGE"),
        (b"RIFF0000WAVEnonsense", {"mime_type": "audio/wav"}, "UNSUPPORTED_AUDIO"),
    ],
)
async def test_what_is_refused_before_any_call(data, changes, code):
    class Never:
        capabilities = FakeSTTProvider("ci").capabilities

        async def transcribe(self, request):
            raise AssertionError("nothing may be sent")

    result = await heard(media(Storage(data), stt=Never()), ask(data, **changes))
    assert (result["code"], result["retryable"]) == (code, False)


async def test_storage_is_tried_three_times(monkeypatch):
    storage = Storage(WEBM, fail=2)
    assert (await heard(media(storage), ask(WEBM)))["status"] == "ok"
    assert storage.reads == 3
    gone = await heard(media(Storage(WEBM, fail=9)), ask(WEBM))
    assert (gone["code"], gone["retryable"]) == ("STT_FAILED", True)


@pytest.mark.parametrize(
    ("failure", "code", "retryable"),
    [
        (ProviderError("timeout", "x", retryable=True), "PROVIDER_TIMEOUT", True),
        (ProviderError("unavailable", "x", retryable=True), "STT_FAILED", True),
        (ProviderError("rejected", "x"), "STT_FAILED", False),
    ],
)
async def test_provider_failures_have_a_code(failure, code, retryable):
    class Broken:
        capabilities = FakeSTTProvider("ci").capabilities

        async def transcribe(self, request):
            raise failure

    result = await heard(media(Storage(WEBM), stt=Broken()), ask(WEBM))
    assert (result["code"], result["retryable"]) == (code, retryable)


async def test_a_file_ffmpeg_cannot_read():
    for failure, code in ((Unreadable("x"), "UNSUPPORTED_AUDIO"), (TimeoutError(), "PROVIDER_TIMEOUT")):
        assert (await heard(media(Storage(WEBM), ScriptedFfmpeg(failure)), ask(WEBM)))["code"] == code


async def test_the_address_never_reaches_the_log(capsys):
    await heard(media(Storage(WEBM, fail=9)), ask(WEBM))
    printed = capsys.readouterr()
    assert "secret-signature" not in printed.out + printed.err


def test_containers_are_recognised_by_their_bytes():
    assert container_of(WEBM) == "audio/webm"
    assert container_of(b"\x00\x00\x00\x20ftypisom") == "audio/mp4"
    assert container_of(b"OggS....") == "audio/ogg"
    assert container_of(wav((10, True))) == "audio/wav"
    assert container_of(b"") is None


def playback(**changes):
    return {
        "recording_id": "rec_" + "a" * 32,
        "source_url": ADDRESS,
        "target_url": "https://storage.example/target",
        "mime_type": "audio/webm",
        "max_bytes": 5_000_000,
        **changes,
    }


async def test_a_copy_every_browser_plays():
    storage = Storage(WEBM)
    result = await media(storage, ScriptedFfmpeg(wav((1000, True)))).playback(playback())
    assert contract_issues("media-playback-result", result) == []
    assert (result["status"], result["duration_ms"], storage.stored[0]) == ("ok", 1000, "audio/mp4")
    assert (await media(Storage(WEBM)).playback(playback()))["status"] == "unavailable"
    loud = ScriptedFfmpeg(wav((1000, True)))
    assert (await media(Storage(b"nothing"), loud).playback(playback()))["status"] == "failed"
    assert (await media(Storage(WEBM, put=403), loud).playback(playback()))["status"] == "failed"
    broken = await media(Storage(WEBM), ScriptedFfmpeg(Unreadable("x"))).playback(playback())
    assert broken["status"] == "failed"


def test_the_ffmpeg_command_is_fixed():
    command = Ffmpeg("ffmpeg").command(Path("in"), Path("out"), "audio/webm", PLAYBACK, 61)
    assert command[:2] == ["ffmpeg", "-nostdin"]
    assert command[command.index("-protocol_whitelist") + 1] == "file"
    assert command[command.index("-f") + 1] == "matroska"
    assert command[-2:] == ["-y", "out"]
    with pytest.raises(RuntimeError, match="not installed"):
        NoFfmpeg().command(Path("in"), Path("out"), "audio/webm", PLAYBACK, 61)


class Process:
    def __init__(self, target, status=0, hang=False):
        self.target, self.status, self.hang, self.killed = target, status, hang, False

    async def wait(self):
        if self.hang and not self.killed:
            await asyncio.sleep(60)
        if self.status == 0:
            await asyncio.to_thread(Path(self.target).write_bytes, b"done")
        return self.status

    def kill(self):
        self.killed = True


async def test_ffmpeg_leaves_nothing_behind(monkeypatch):
    started = []

    def install(**options):
        async def start(*command, **streams):
            assert "shell" not in streams
            started.append((command, Process(command[-1], **options)))
            return started[-1][1]

        monkeypatch.setattr(asyncio, "create_subprocess_exec", start)

    install()
    assert await Ffmpeg("ffmpeg").convert(WEBM, "audio/webm", SPEECH, max_seconds=5) == b"done"
    assert not Path(started[-1][0][-1]).parent.exists()
    install(status=1)
    with pytest.raises(Unreadable):
        await Ffmpeg("ffmpeg").convert(WEBM, "audio/webm", SPEECH, max_seconds=5)
    install(hang=True)
    monkeypatch.setattr("app.media.ffmpeg.TIME_LIMIT_S", 0.05)
    with pytest.raises(TimeoutError):
        await Ffmpeg("ffmpeg").convert(WEBM, "audio/webm", SPEECH, max_seconds=5)
    assert started[-1][1].killed
    assert not Path(started[-1][0][-1]).parent.exists()


def test_base64_sound_fits_the_contract():
    # Fifteen seconds of telephone quality sound is the longest single sentence we expect.
    assert len(base64.b64encode(wav((15_000, True)))) < 2_000_000
