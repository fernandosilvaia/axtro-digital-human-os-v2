"""Optional macOS PT-BR synthetic speech for private local sessions."""

import asyncio
from pathlib import Path

BINARY = Path(__file__).resolve().parents[4] / "artifacts/local/closer-pt/native-voice"
TIMEOUT = 9.0


def _pcm(data: bytes) -> bytes:
    import numpy as np

    rate = int.from_bytes(data[:4], "little")
    if not (8000 <= rate <= 96000 and 4 < len(data) <= 4 + rate * 45 * 4 and len(data) % 4 == 0):
        raise RuntimeError("native_voice_invalid_audio")
    samples = np.frombuffer(data, dtype="<f4", offset=4)
    if not np.isfinite(samples).all() or not samples.any():
        raise RuntimeError("native_voice_invalid_audio")
    if rate != 24000:
        samples = np.interp(np.arange(0, len(samples), rate / 24000), np.arange(len(samples)), samples)
    return (samples.clip(-1, 1) * 32767).astype("<i2").tobytes()


async def speak(text: str) -> bytes:
    payload = text.strip().encode()
    if not 0 < len(payload) <= 1024:
        raise ValueError("native_voice_invalid_input")
    process = await asyncio.create_subprocess_exec(
        str(BINARY), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        audio, _ = await asyncio.wait_for(process.communicate(payload), TIMEOUT)
        if process.returncode != 0:
            raise RuntimeError("native_voice_unavailable")
        return await asyncio.to_thread(_pcm, audio)
    finally:
        if process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            await process.wait()
