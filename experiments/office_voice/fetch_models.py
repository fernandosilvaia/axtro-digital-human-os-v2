"""Explicit offline preparation step on a trusted build host, never during calls."""
import hashlib
import os
import tempfile
from pathlib import Path
from urllib.request import urlopen

from faster_whisper.utils import download_model
from voice import FILES


def prepare():
    base = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
    directory = Path(os.environ["KOKORO_DIR"])
    directory.mkdir(parents=True, exist_ok=True)
    for name, expected in FILES.items():
        target = directory / name
        if target.exists():
            with target.open("rb") as src:
                if hashlib.file_digest(src, "sha256").hexdigest() != expected:
                    raise RuntimeError("Existing model digest mismatch")
            continue
        with tempfile.TemporaryDirectory(dir=directory) as tmp:
            staging = Path(tmp) / name
            with urlopen(base + name, timeout=90) as src, staging.open("wb") as dest:
                while chunk := src.read(1024 * 1024):
                    dest.write(chunk)
                    if dest.tell() > 400_000_000:
                        raise RuntimeError("Model too large")
            with staging.open("rb") as src:
                if hashlib.file_digest(src, "sha256").hexdigest() != expected:
                    raise RuntimeError("Downloaded model digest mismatch")
            staging.replace(target)
    download_model("small")


if __name__ == "__main__":
    prepare()
