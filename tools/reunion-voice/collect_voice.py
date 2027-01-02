"""Collect one already-submitted private Kaggle version. Never starts GPU jobs."""
import argparse
from pathlib import Path
import re
import subprocess
import time

from review_voice import REPO, digest, kaggle_result, review, save


def collect(cli, job, clip, dest, minutes):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+/uploadsoul-voice-benchmark/[1-9][0-9]*", job):
        raise ValueError("Pin a benchmark version")
    if dest.resolve().is_relative_to(REPO):
        raise ValueError("Keep reports outside the repository")
    raw = clip.read_bytes()
    if len(raw) > 1_000_000:
        raise ValueError("Invalid benchmark size")
    key = digest(raw)
    folder = dest / key / job.rsplit("/", 1)[1]
    folder.mkdir(exist_ok=True, parents=True)
    status = folder / "status.json"

    def update(state):
        save(status, {"state": state, "at": int(time.time()), "review_required": True})
        return state

    def call(*args):
        return subprocess.run([cli, "kernels", *args], capture_output=True, check=True,
                              timeout=50, encoding="utf8", errors="replace").stdout

    deadline = time.monotonic() + minutes * 60
    while True:
        try:
            output = call("status", job).lower()
            if any(s in output for s in (".cancel", ".error", ".fail")):
                return update("failed")
            if ".complete" in output:
                call("output", job, "-p", str(folder), "--file-pattern",
                     r"^(?:devices|shore-check|asr)\.json$")
                report = folder / "asr.json"
                try:
                    if not kaggle_result(report, key):
                        return update("mismatched")
                except (OSError, KeyError, ValueError, TypeError):
                    return update("invalid_result")
                # No cloud flags, even when the output was missing or stale.
                review(raw, dest, report)
                return update("awaiting_review")
            state = "queued" if ".queued" in output else "running" if ".running" in output else "unknown"
        except (OSError, subprocess.SubprocessError):
            state = "offline"
        update(state)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return update("paused_" + state)
        time.sleep(min(60, remaining))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", help="owner/uploadsoul-voice-benchmark/version")
    parser.add_argument("clip", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--cli", default="kaggle")
    parser.add_argument("--minutes", type=int, default=0, choices=range(61), metavar="0-60")
    args = parser.parse_args()
    print(collect(args.cli, args.job, args.clip, args.output, args.minutes))
