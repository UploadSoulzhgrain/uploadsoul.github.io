"""Offline clip review. No web app dependency and no automatic memory writes."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time
import unicodedata
import wave

from kaggle_voice import FIXTURE, REFERENCE

REPO = Path(__file__).resolve().parents[2]
ROOT = Path(os.environ.get("REUNION_VOICE", REPO.parent / "tmp" / "voice-runtime"))
SPACE = "https://hf-audio-whisper-large-v3.hf.space/"
# Known test clips. Other public fixtures require explicit consent by digest.
BENCHMARKS = {
    FIXTURE: REFERENCE,
    "34e9f2489bd84354554bbd1db2e6a46165245227384ef22f700b75322085b720": "今天天气很好，我们一起去公园散步。",
    "1755ca9dd7bbe051647955b53860caa615b2f954ab2fa0260856d1736e287cf4": "今天外头风大，你出门的时候，记着多穿一件衣服。",
}


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def read_audio(raw):
    import numpy as np
    with wave.open(io.BytesIO(raw)) as f:
        frames, rate = f.getnframes(), f.getframerate()
        if (f.getnchannels(), f.getsampwidth()) != (1, 2) or rate not in (8000, 16000, 24000):
            raise ValueError("Use 8/16/24 kHz mono PCM16 WAV")
        data = f.readframes(frames)
        if not .25 <= frames / rate <= 30 or len(data) != frames * 2:
            raise ValueError("Invalid clip length")
    samples = np.frombuffer(data, "<i2").astype("float32") / 32768
    if np.max(abs(samples)) < .002:
        raise ValueError("Silent clip")
    return samples, rate


def cpu(samples, rate):
    import sherpa_onnx as so
    folder = ROOT / "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17"
    asr = so.OfflineRecognizer.from_sense_voice(
        model=str(folder / "model.int8.onnx"), tokens=str(folder / "tokens.txt"),
        num_threads=3, language="zh", use_itn=True)
    stream = asr.create_stream()
    stream.accept_waveform(rate, samples)
    asr.decode_stream(stream)
    return stream.result.text


def checked(text):
    if not isinstance(text, str) or not 0 < len(text.strip()) <= 512 or not any(c.isalnum() for c in text):
        raise ValueError("Invalid transcription")
    return text.strip()


def kaggle_result(report, key):
    if not report or report.stat().st_size > 8192:
        return None
    data = json.loads(report.read_bytes())
    if data["sha256"] != key or data["model"] != "openai/whisper-small":
        return None
    for i, card in enumerate(data["cards"]):
        if card["device"] != i or card["model"] != "Tesla T4" or card["matmul"] is not True:
            return None
    return checked(data["text"]) if len(data["cards"]) == 2 else None


def reserve(db, key, now, signed_in=False):
    # Acquire before starting network work. Even aborted jobs consume a slot.
    with db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS calls (at REAL, clip TEXT)")
        recent = db.execute("SELECT at,clip FROM calls WHERE at > ?", (now - 86400,)).fetchall()
        # Default ZeroGPU function duration 60s, anonymous allowance 120s.
        if len(recent) >= (5 if signed_in else 2) or any(clip == key or at > now - 60 for at, clip in recent):
            return False
        db.execute("DELETE FROM calls WHERE at <= ?", (now - 86400,))
        db.execute("INSERT INTO calls VALUES (?,?)", (now, key))
        return True


def is_free(info):
    # Paid plans can auto-consume credits. Reject missing or ambiguous tiers.
    return (info.get("type") == "user" and info.get("isPro") is False
            and info.get("orgs") == [] and not info.get("canPay"))


def account_token():
    import urllib.request
    os.environ.setdefault("HF_HOME", str(Path(sys.prefix) / "hf-home"))
    from huggingface_hub import get_token
    token = get_token()
    if not token:
        raise ValueError("No local login")
    req = urllib.request.Request("https://huggingface.co/api/whoami-v2",
                                 headers={"Authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=8) as r:
        if not is_free(json.load(r)):
            raise ValueError("Free personal tier not confirmed")
    return token


def approved(raw, public_hash):
    key = digest(raw)
    return key in BENCHMARKS or key == public_hash


def zero_worker(raw, public_hash, signed_in):
    if not approved(raw, public_hash):
        raise ValueError("Not a public test")
    os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
    token = account_token() if signed_in else False
    from gradio_client import Client, handle_file
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "clip.wav"
        # Strip non-audio WAV chunks such as recorder location or author tags.
        with wave.open(io.BytesIO(raw)) as src, wave.open(str(path), "wb") as clean:
            clean.setparams(src.getparams())
            clean.writeframes(src.readframes(src.getnframes()))
        client = Client(SPACE, token=token, verbose=False, download_files=False,
                        analytics_enabled=False, httpx_kwargs={"timeout": 25})
        try:
            job = client.submit(handle_file(str(path)), "transcribe", api_name="/transcribe_1")
            return checked(job.result(timeout=55))
        finally:
            client.close()


def zero(raw, public_hash, signed_in):
    if not approved(raw, public_hash):
        raise ValueError("Not a public test")
    # A stuck Gradio queue or background thread must not hold the offline worker.
    r = subprocess.run([sys.executable, __file__, "--worker", public_hash or "-",
                        "free" if signed_in else "guest"], input=raw,
                       capture_output=True, timeout=75, check=True)
    return checked(json.loads(r.stdout))


def normalized(text):
    return "".join(x for x in unicodedata.normalize("NFKC", text).casefold() if x.isalnum())


def save(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=2).encode())
    os.replace(f.name, path)


def review(raw, dest, report=None, public_test=False, public_hash=None, signed_in=False):
    key = digest(raw)
    if public_hash and key != public_hash:
        raise ValueError("Public clip fingerprint mismatch")
    if public_test and key not in BENCHMARKS:
        raise ValueError("Public tests only accept the bundled synthetic fingerprints")
    if dest.resolve().is_relative_to(REPO):
        raise ValueError("Keep results outside the website")
    samples, rate = read_audio(raw)
    dest.mkdir(parents=True, exist_ok=True)
    output = dest / (key + ".json")
    result = dict(sha256=key, review_required=True, candidates={}, status={})
    drafts, status = result["candidates"], result["status"]
    if output.exists():
        old = json.loads(output.read_bytes())
        if old["sha256"] != key:
            raise ValueError("Unexpected cached input")
        drafts.update({k: checked(v) for k, v in old["candidates"].items()})
        status.update({k: "cached" for k in drafts})

    def record(provider, value):
        drafts[provider] = checked(value)
        status[provider] = "draft"
        result["state"] = "awaiting_review"
        save(output, result)

    if "cpu" not in drafts:
        try:
            record("cpu", cpu(samples, rate))
        except (ImportError, OSError, RuntimeError, ValueError):
            status["cpu"] = "unavailable"
    if report and "kaggle" not in drafts:
        try:
            record("kaggle", kaggle_result(report, key))
        except (OSError, ValueError, KeyError, TypeError):
            status["kaggle"] = "missing_or_invalid"
    if (public_test or public_hash) and "kaggle" not in drafts and "zero" not in drafts:
        # One shared ledger across output folders on this workstation.
        try:
            ROOT.mkdir(parents=True, exist_ok=True)
            db = sqlite3.connect(ROOT / "zero-budget.sqlite", timeout=2)
            try:
                allowed = reserve(db, key, time.time(), signed_in)
            finally:
                db.close()
            if allowed:
                record("zero", zero(raw, public_hash, signed_in))
            else:
                status["zero"] = "cooldown"
        except (OSError, ValueError, sqlite3.Error, subprocess.SubprocessError):
            status["zero"] = "unavailable"
    if key in BENCHMARKS:
        result["matches_reference"] = {
            k: normalized(v) == normalized(BENCHMARKS[key]) for k, v in drafts.items()}
    result["disagreement"] = len({normalized(v) for v in drafts.values()}) > 1
    result["state"] = "awaiting_review" if drafts else "pending"
    save(output, result)
    return result


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "--worker":
        print(json.dumps(zero_worker(sys.stdin.buffer.read(2_000_001), sys.argv[2],
                                     sys.argv[3] == "free")))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--kaggle-report", type=Path)
    parser.add_argument("--public-test", action="store_true",
                        help="Allow the public Whisper Space only for known synthetic benchmarks")
    parser.add_argument("--public-audio-sha256", type=str.lower,
                        help="Explicitly authorize this public clip for HF. Never use family media.")
    parser.add_argument("--free-account", action="store_true",
                        help="Use a verified free personal HF login only. No automatic tier changes.")
    args = parser.parse_args()
    with args.clip.open("rb") as f:
        raw = f.read(2_000_001)
    if len(raw) > 2_000_000:
        parser.error("Clip too large")
    result = review(raw, args.output, args.kaggle_report, args.public_test,
                    args.public_audio_sha256, args.free_account)
    print(json.dumps({k: v for k, v in result.items() if k not in ("candidates", "sha256")}))
    if not result["candidates"]:
        raise SystemExit(2)


if __name__ == "__main__":
    main()
