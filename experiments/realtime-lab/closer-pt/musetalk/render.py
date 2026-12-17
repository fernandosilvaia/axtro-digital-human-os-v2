"""Single offline PT-BR fixture. No customer input, server, or application imports."""
import argparse
import contextlib
from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import wave

TASK = {"task_0": {"video_path": "inputs/avatar.mp4", "audio_path": "inputs/ptbr.wav"}}
OUTPUT = "results/v15/amostra.mp4"
MODEL_FILES = (
    "scripts/inference.py", "musetalk/utils/face_detection/detection/sfd/s3fd.pth",
    "models/musetalkV15/unet.pth", "models/musetalkV15/musetalk.json",
    "models/whisper/preprocessor_config.json", "models/whisper/config.json",
    "models/whisper/pytorch_model.bin", "models/dwpose/dw-ll_ucoco_384.pth",
    "models/sd-vae/config.json", "models/sd-vae/diffusion_pytorch_model.bin",
    "models/face-parse-bisent/79999_iter.pth", "models/face-parse-bisent/resnet18-5c106cde.pth",
)
COMMAND = (
    sys.executable, "-E", "-s", "-B", "-m", "scripts.inference", "--version", "v15",
    "--inference_config", "task.yaml", "--result_dir", "results",
    "--unet_model_path", "models/musetalkV15/unet.pth",
    "--unet_config", "models/musetalkV15/musetalk.json", "--output_vid_name", "amostra.mp4",
)


class Rejected(Exception):
    """Only fixed codes may cross the CLI boundary."""


def environment(folder):
    return {
        "PATH": os.pathsep.join(p for p in os.get_exec_path() if os.path.isabs(p)),
        "HOME": str(folder), "TMPDIR": str(folder), "HF_HUB_OFFLINE": "1",
        "TRANSFORMERS_OFFLINE": "1", "HF_HUB_DISABLE_TELEMETRY": "1",
        "CUDA_VISIBLE_DEVICES": "0",
    }


def infer(folder, timeout):
    # A model may spawn its own ffmpeg. Revoke the whole generation on timeout or Ctrl+C.
    proc = subprocess.Popen(
        COMMAND, cwd=folder, env=environment(folder), start_new_session=True,
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        if proc.wait(timeout=timeout):
            raise Rejected("inference_failed")
    except subprocess.TimeoutExpired:
        raise Rejected("inference_timeout") from None
    finally:
        with contextlib.suppress(ProcessLookupError):
            os.killpg(proc.pid, signal.SIGKILL)
        proc.wait(timeout=5)


def stage(source, dest, limit):
    if source.is_symlink() or not source.is_file() or not 0 < source.stat().st_size <= limit:
        raise Rejected("invalid_asset")
    with source.open("rb") as reader, dest.open("xb") as writer:
        content = reader.read(limit + 1)
        if len(content) > limit:
            raise Rejected("invalid_asset")
        writer.write(content)


def wav_duration(source):
    with wave.open(str(source), "rb") as wav:
        rate, frames = wav.getframerate(), wav.getnframes()
        if not (wav.getnchannels() == 1 and wav.getsampwidth() == 2 and rate in (16000, 24000)
                and 0.5 <= frames / rate <= 15 and len(wav.readframes(frames)) == frames * 2):
            raise Rejected("invalid_audio")
        return frames / rate


def probe(folder, filename, expected=None):
    source = folder / filename
    if source.is_symlink() or not source.is_file() or not 0 < source.stat().st_size <= 32 * 1024**2:
        raise Rejected("missing_or_invalid_video")
    command = [
        "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
        "-show_entries", "stream=codec_type,codec_name,width,height,avg_frame_rate,duration,nb_frames",
        "-of", "json", filename,
    ]
    probe_result = subprocess.run(
        command, check=True, cwd=folder, env=environment(folder), timeout=10,
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    streams = json.loads(probe_result.stdout)["streams"]
    tracks = sorted(t["codec_type"] for t in streams)
    if tracks != (["video"] if expected is None else ["audio", "video"]):
        raise Rejected("wrong_tracks")
    video = next(t for t in streams if t["codec_type"] == "video")
    if not (video["codec_name"] == "h264" and 1 <= int(video["nb_frames"]) <= 465
            and 128 <= video["width"] <= 1280 and 128 <= video["height"] <= 1280
            and 15 <= Fraction(video["avg_frame_rate"]) <= 30 and 0.25 <= float(video["duration"]) <= 15.5):
        raise Rejected("invalid_video")
    if expected is not None:
        if not all(abs(float(t["duration"]) - expected) <= .25 for t in streams):
            raise Rejected("incomplete_media")
        subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file",
             "-f", "mov", "-i", filename, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"],
            check=True, cwd=folder, env=environment(folder), timeout=20, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )


def attach_model(folder, repo):
    if not repo or not all((repo / file).is_file() for file in MODEL_FILES):
        raise Rejected("missing_offline_model")
    # The upstream code can fetch missing checkpoints. Refuse an internet-facing host.
    if sys.platform != "linux" or any(name != "lo" for _, name in socket.if_nameindex()):
        raise Rejected("offline_linux_required")
    if not shutil.which("ffmpeg", path=environment(folder)["PATH"]):
        raise Rejected("ffmpeg_required")
    for name in ("models", "musetalk"):
        (folder / name).symlink_to((repo / name).resolve(), target_is_directory=True)
    (folder / "scripts").mkdir()
    (folder / "scripts/__init__.py").touch()
    (folder / "scripts/inference.py").symlink_to((repo / "scripts/inference.py").resolve())


def run(mode="simulate", audio=None, video=None, out=None, repo=None, synthetic=False, timeout=300):
    if mode not in ("simulate", "prepare", "render") or not 1 <= timeout <= 600:
        raise Rejected("invalid_options")
    report = {"mode": mode, "production_ready": False, "media_verified": False,
              "live_session": False, "compute_cost": None, "inference_ms": None}
    if mode == "simulate":
        if any((audio, video, out, repo)):
            raise Rejected("select_media_mode")
        return dict(report, status="simulated", task=TASK)
    if not synthetic or not (audio and video and out):
        raise Rejected("synthetic_inputs_required")
    if out.exists() or out.is_symlink():
        raise Rejected("destination_in_use")
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        folder = Path(temp).resolve()
        (folder / "inputs").mkdir()
        # Upstream interpolates these filenames into shell commands. Never pass original names.
        stage(audio, folder / "inputs/ptbr.wav", 1024**2)
        stage(video, folder / "inputs/avatar.mp4", 32 * 1024**2)
        duration = wav_duration(folder / "inputs/ptbr.wav")
        probe(folder, "inputs/avatar.mp4")
        report["audio_ms"] = round(duration * 1000)
        report["fixture_id"] = hashlib.sha256(
            (folder / "inputs/ptbr.wav").read_bytes() + (folder / "inputs/avatar.mp4").read_bytes()
        ).hexdigest()[:16]
        (folder / "task.yaml").write_text(json.dumps(TASK), encoding="utf-8")
        if mode == "prepare":
            shutil.copyfile(Path(__file__).with_name("openavatar.yaml"), folder / "openavatar.yaml")
            out.mkdir(mode=0o700)
            for name in ("inputs", "task.yaml", "openavatar.yaml"):
                (folder / name).rename(out / name)
            return dict(report, status="prepared")
        attach_model(folder, repo)
        start = time.monotonic()
        infer(folder, timeout)
        report["inference_ms"] = round((time.monotonic() - start) * 1000)
        probe(folder, OUTPUT, duration)
        out.mkdir(mode=0o700)
        (folder / OUTPUT).rename(out / "amostra.mp4")
        return dict(report, status="rendered", media_verified=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("--mode", choices=("simulate", "prepare", "render"), default="simulate")
    for name in ("audio", "video", "out", "repo"):
        cli.add_argument("--" + name, type=Path)
    cli.add_argument("--synthetic", action="store_true", help="Inputs are approved synthetic fixtures")
    cli.add_argument("--timeout", type=int, default=300)
    try:
        result = run(**vars(cli.parse_args()))
    except (Exception, KeyboardInterrupt) as failure:
        reason = str(failure) if isinstance(failure, Rejected) else "invalid_media_or_runtime"
        print(json.dumps({"status": "blocked", "reason": reason, "production_ready": False}))
        return 1
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
