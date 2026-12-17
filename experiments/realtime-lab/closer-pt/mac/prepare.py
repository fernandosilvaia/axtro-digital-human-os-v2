"""Offline build of synthetic PT-BR rehearsal clips. No participant input."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

from script_pt import LINES

ROOT = Path(__file__).resolve().parents[4]
OUTPUT = ROOT / "artifacts/local/closer-pt"
MODELS = Path.home() / ".local/share/axtro-office"
sys.path.insert(0, str(ROOT / "experiments/office_voice"))
os.environ.update(HF_HUB_OFFLINE="1", AMPIXA_TH_WEIGHTS=str(MODELS / "ampixa"))


def make_voice(topics):
    from voice import Voice
    engine = Voice(MODELS / "kokoro")
    try:
        for name in topics:
            line = LINES[name]
            pcm = engine.render(line, "sdr")
            with wave.open(str(OUTPUT / (name + ".wav")), "wb") as out:
                out.setparams((1, 2, 24000, 0, "NONE", "NONE"))
                out.writeframes(pcm)
            print(name, round(len(pcm) / 48000, 2), "s", flush=True)
    finally:
        engine.close()


def make_video(approved_sha, topics):
    from presenter import _Renderer
    face = OUTPUT / "lia.png"
    if face.is_symlink() or hashlib.sha256(face.read_bytes()).hexdigest() != approved_sha:
        raise ValueError("synthetic portrait not approved")
    renderer = _Renderer(face)
    for name in topics:
        audio = OUTPUT / (name + ".wav")
        with wave.open(str(audio), "rb") as inp:
            pcm = inp.readframes(inp.getnframes())
        plan = renderer._plan(pcm)
        with tempfile.TemporaryDirectory(dir=OUTPUT) as tmp:
            target = Path(tmp) / "clip.mp4"
            proc = subprocess.Popen([
                "ffmpeg", "-nostdin", "-loglevel", "error", "-f", "rawvideo",
                "-pix_fmt", "rgba", "-s", "960x540", "-r", "25", "-i", "pipe:0",
                "-i", str(audio), "-vf", "crop=540:540", "-pix_fmt", "yuv420p",
                "-vcodec", "libx264", "-crf", "18", "-preset", "fast", "-acodec", "aac",
                "-shortest", "-movflags", "+faststart", str(target),
            ], stdin=subprocess.PIPE)
            try:
                for i in range(len(plan)):
                    proc.stdin.write(renderer._frame(plan, i))
                proc.stdin.close()
                if proc.wait(timeout=20):
                    raise RuntimeError("encoding failed")
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
            target.replace(OUTPUT / (name + ".mp4"))
        print(name, len(plan), "frames", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--video-with-approved-sha256")
    parser.add_argument("--topics", nargs="+", choices=tuple(LINES), default=list(LINES))
    opts = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    if opts.video_with_approved_sha256:
        make_video(opts.video_with_approved_sha256, opts.topics)
    else:
        make_voice(opts.topics)
