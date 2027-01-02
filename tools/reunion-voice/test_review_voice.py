import io
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import wave

import collect_voice
import kaggle_voice
import review_voice as r


class OfflineReview(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dest = Path(tmp.name)
        self.enterContext(patch.object(r, "ROOT", self.dest))
        self.cpu = self.enterContext(patch.object(r, "cpu", return_value="今天回家。"))
        self.zero = self.enterContext(patch.object(r, "zero", return_value="明天回家。"))
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav:
            wav.setparams((1, 2, 24000, 0, "NONE", "NONE"))
            wav.writeframes(b"\x00\x10\x00\xf0" * 12000)
        self.raw = buf.getvalue()
        self.key = r.digest(self.raw)
        self.report = self.dest / "asr.json"

    def run_public(self):
        return r.review(self.raw, self.dest, self.report, public_hash=self.key)

    def kaggle(self):
        return dict(sha256=self.key, model="openai/whisper-small", text="今天回家",
                    cards=[dict(device=i, model="Tesla T4", matmul=True) for i in range(2)])

    def test_private_stays_local(self):
        result = r.review(self.raw, self.dest)
        self.assertEqual(result["candidates"], {"cpu": "今天回家。"})
        self.assertTrue(result["review_required"])
        self.zero.assert_not_called()

    def test_cloud_selection_is_bound_to_audio(self):
        with self.assertRaises(ValueError):
            r.review(self.raw, self.dest, public_test=True)
        with self.assertRaises(ValueError):
            r.review(self.raw, self.dest, public_hash="0" * 64)
        with self.assertRaises(ValueError):
            kaggle_voice.build(self.raw, "any", self.dest / "build")
        self.zero.assert_not_called()

    def test_dual_gpu_result_saves_backup_quota(self):
        self.report.write_text(json.dumps(self.kaggle()))
        result = self.run_public()
        self.assertIn("kaggle", result["candidates"])
        self.assertFalse(result["disagreement"])
        self.zero.assert_not_called()

    def test_one_failed_card_or_wrong_record_is_rejected(self):
        data = self.kaggle()
        data["cards"][1]["matmul"] = False
        for invalid in (data, dict(self.kaggle(), cards=[]), dict(self.kaggle(), sha256="stale")):
            self.report.write_text(json.dumps(invalid))
            self.assertIsNone(r.kaggle_result(self.report, self.key))
        self.report.write_text("{")
        self.assertTrue(self.run_public()["disagreement"])
        self.zero.assert_called_once()

    def test_late_gpu_result_never_erases_previous_draft(self):
        self.assertEqual(self.run_public()["state"], "awaiting_review")
        self.report.write_text(json.dumps(self.kaggle()))
        result = self.run_public()
        self.assertEqual(set(result["candidates"]), {"zero", "cpu", "kaggle"})
        self.assertTrue(result["review_required"])
        self.zero.assert_called_once()
        self.cpu.assert_called_once()

    def test_timeout_saves_cpu_and_repeated_run_cools_down(self):
        self.zero.side_effect = subprocess.TimeoutExpired("worker", 1)
        self.assertEqual(self.run_public()["status"]["zero"], "unavailable")
        result = self.run_public()
        self.assertEqual(result["status"]["zero"], "cooldown")
        self.assertEqual(result["candidates"], {"cpu": "今天回家。"})
        self.zero.assert_called_once()

    def test_both_missing_remains_pending_then_recovers(self):
        self.zero.return_value = " "
        self.cpu.side_effect = ImportError
        self.assertEqual(self.run_public()["state"], "pending")
        self.cpu.side_effect = None
        self.assertEqual(self.run_public()["state"], "awaiting_review")
        self.zero.assert_called_once()

    def test_unknown_or_paid_account_fails_closed(self):
        base = dict(type="user", isPro=False, orgs=[])
        self.assertTrue(r.is_free(base))
        for data in ({}, dict(base, isPro=True), dict(base, canPay=True), dict(base, orgs=[{}])):
            self.assertFalse(r.is_free(data))

    def test_quota_and_rolling_expiry(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        self.assertTrue(r.reserve(db, "1", 0))
        self.assertFalse(r.reserve(db, "2", 59))
        self.assertTrue(r.reserve(db, "2", 60))
        self.assertFalse(r.reserve(db, "3", 120))
        for i in range(3, 6):
            self.assertTrue(r.reserve(db, str(i), 60*i, True))
        self.assertFalse(r.reserve(db, "6", 600, True))
        self.assertTrue(r.reserve(db, "1", 86401, True))

    def test_collector_only_fetches_version_and_appends_verified_result(self):
        clip = self.dest / "clip.wav"
        clip.write_bytes(self.raw)
        commands = []

        def run(cmd, **kwargs):
            commands.append(cmd[2])
            if cmd[2] == "output":
                (Path(cmd[cmd.index("-p") + 1]) / "asr.json").write_text(json.dumps(self.kaggle()))
            return subprocess.CompletedProcess(cmd, 0, 'status "KernelWorkerStatus.COMPLETE"')

        with patch.object(subprocess, "run", side_effect=run):
            state = collect_voice.collect("kaggle", "test/uploadsoul-voice-benchmark/3", clip, self.dest, 0)
        self.assertEqual(state, "awaiting_review")
        self.assertEqual(commands, ["status", "output"])
        self.zero.assert_not_called()
        self.assertIn("kaggle", self.run_public()["candidates"])

    def test_collector_times_out_without_resubmission(self):
        clip = self.dest / "clip.wav"
        clip.write_bytes(self.raw)
        with patch.object(subprocess, "run", side_effect=OSError) as cmd:
            state = collect_voice.collect("kaggle", "test/uploadsoul-voice-benchmark/3", clip, self.dest, 0)
        self.assertEqual(state, "paused_offline")
        cmd.assert_called_once()
        self.zero.assert_not_called()

    def test_truncated_audio_is_rejected_before_any_call(self):
        with self.assertRaises(ValueError):
            r.review(self.raw[:-10], self.dest)
        self.cpu.assert_not_called()
        self.zero.assert_not_called()


if __name__ == "__main__":
    unittest.main()
