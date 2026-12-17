"""Private fixture contract, offline subprocess boundary and artifact checks."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import wave

from jsonschema import Draft202012Validator
import yaml

ROOT = Path(__file__).resolve().parents[2] / "experiments/realtime-lab/closer-pt/musetalk"
spec = importlib.util.spec_from_file_location("closer_musetalk", ROOT / "render.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class MuseTalkTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name)
        self.dest = self.work / "output"
        self.video = self.work / "test ; name.mp4"
        self.audio = self.work / "audio.wav"
        self.args = dict(audio=self.audio, video=self.video, out=self.dest, synthetic=True)
        with wave.open(str(self.audio), "wb") as audio:
            audio.setparams((1, 2, 16000, 0, "NONE", "NONE"))
            audio.writeframes(bytes(32000))

    def test_private_contract_and_deterministic_simulation(self):
        schema = json.loads((ROOT / "task.schema.json").read_text())
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema)
        with patch.object(subprocess, "Popen", side_effect=AssertionError):
            report = lab.run()
            self.assertEqual(lab.run(), report)
        self.assertFalse(report["live_session"] or report["production_ready"] or report["media_verified"])
        self.assertEqual(schema["examples"], [report["task"]])
        validator.validate(report["task"])
        for invalid in json.loads((ROOT / "task-invalid.json").read_text()):
            self.assertFalse(validator.is_valid(invalid))

    def test_openavatar_offline_fragment(self):
        config = yaml.safe_load((ROOT / "openavatar.yaml").read_text())["default"]
        self.assertEqual(config["service"]["host"], "127.0.0.1")
        engine = config["chat_engine"]
        self.assertEqual(engine["concurrent_limit"], 1)
        handlers = engine["handler_configs"]
        self.assertEqual(set(handlers), {"InterruptHandler", "AvatarMusetalk"})
        self.assertEqual(handlers["AvatarMusetalk"]["avatar_video_path"], lab.TASK["task_0"]["video_path"])
        self.assertEqual(handlers["AvatarMusetalk"]["fps"], 24)

    def test_require_explicit_opt_in_and_safe_input(self):
        with self.assertRaisesRegex(lab.Rejected, "synthetic_inputs_required"):
            lab.run("render", audio=self.audio, video=self.video, out=self.dest)
        with self.assertRaisesRegex(lab.Rejected, "invalid_options"):
            lab.run("render", timeout=601, **self.args)
        self.video.symlink_to(self.audio)
        with self.assertRaisesRegex(lab.Rejected, "invalid_asset"):
            lab.run("prepare", **self.args)
        self.assertFalse(self.dest.exists())

    def test_offline_preflight_and_environment(self):
        with self.assertRaisesRegex(lab.Rejected, "missing_offline_model"):
            lab.attach_model(self.work, self.work)
        with patch.dict(os.environ, {"PRIVATE_VALUE": "hidden"}):
            self.assertNotIn("PRIVATE_VALUE", lab.environment(self.work))
        with patch.object(lab, "MODEL_FILES", ()), patch.object(sys, "platform", "linux"), \
                patch.object(lab.socket, "if_nameindex", return_value=[(1, "lo"), (2, "eth0")]):
            with self.assertRaisesRegex(lab.Rejected, "offline_linux_required"):
                lab.attach_model(self.work, self.work)

    def test_timeout_and_failure(self):
        with patch.object(lab, "COMMAND", (sys.executable, "-c", "import time; time.sleep(30)")):
            with self.assertRaisesRegex(lab.Rejected, "inference_timeout"):
                lab.infer(self.work, 0.1)
        with patch.object(lab, "COMMAND", (sys.executable, "-c", "raise SystemExit(1)")):
            with self.assertRaisesRegex(lab.Rejected, "inference_failed"):
                lab.infer(self.work, 5)

    def test_interrupt_revokes_the_process_group(self):
        with patch.object(subprocess, "Popen") as launch, patch.object(os, "killpg") as kill:
            process = launch.return_value
            process.wait.side_effect = [KeyboardInterrupt, -9]
            with self.assertRaises(KeyboardInterrupt):
                lab.infer(self.work, 30)
            self.assertTrue(launch.call_args.kwargs["start_new_session"])
            kill.assert_called_once_with(process.pid, lab.signal.SIGKILL)
            self.assertEqual(process.wait.call_count, 2)

    @unittest.skipUnless(shutil.which("ffprobe") and shutil.which("ffmpeg"), "needs FFmpeg")
    def test_media_roundtrip_with_synthetic_video_and_fake_muxer(self):
        cmd = ["ffmpeg", "-nostdin", "-v", "error"]
        subprocess.run(cmd + ["-f", "lavfi", "-i", "color=c=blue:s=160x160:r=24:d=1",
                              "-an", "-c:v", "libx264", str(self.video)], check=True, timeout=10)
        prepared = lab.run("prepare", **self.args)
        self.assertEqual(prepared["audio_ms"], 1000)
        self.assertEqual(json.loads((self.dest / "task.yaml").read_text()), lab.TASK)
        self.assertEqual((self.dest / "inputs/avatar.mp4").read_bytes(), self.video.read_bytes())
        with self.assertRaisesRegex(lab.Rejected, "destination_in_use"):
            lab.run("prepare", **self.args)
        with self.assertRaisesRegex(lab.Rejected, "wrong_tracks"):
            lab.probe(self.dest, "inputs/avatar.mp4", expected=1)

        def mux(folder, timeout):
            (folder / lab.OUTPUT).parent.mkdir(parents=True)
            subprocess.run(cmd + ["-i", "inputs/avatar.mp4", "-i", "inputs/ptbr.wav",
                                  "-c:v", "copy", "-c:a", "aac", lab.OUTPUT], cwd=folder,
                           check=True, timeout=10)

        self.args["out"] = self.work / "render"
        with patch.object(lab, "attach_model"), patch.object(lab, "infer"):
            with self.assertRaisesRegex(lab.Rejected, "missing_or_invalid_video"):
                lab.run("render", **self.args)
        self.assertFalse(self.args["out"].exists())
        with patch.object(lab, "attach_model"), patch.object(lab, "infer", side_effect=mux):
            report = lab.run("render", **self.args)
        self.assertTrue(report["media_verified"])
        self.assertEqual(report["fixture_id"], prepared["fixture_id"])
        with self.assertRaisesRegex(lab.Rejected, "incomplete_media"):
            lab.probe(self.args["out"], "amostra.mp4", expected=3)


if __name__ == "__main__":
    unittest.main()
