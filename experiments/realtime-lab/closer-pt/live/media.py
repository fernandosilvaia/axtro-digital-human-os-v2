"""Offline media, bounded native work. No clip playback, media files or Office calls."""
import asyncio
from concurrent.futures import ProcessPoolExecutor
import hashlib
import multiprocessing
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
LOCAL = ROOT / "artifacts/local/closer-pt"
MODELS = Path.home() / ".local/share/axtro-office"
SYNTHETIC = "0be94764a12b5334adeab54f2143f7aca01240a2951c50cd2f2fa11c8a2cd1c8"


def approved(private):
    name = LOCAL / ("pri/portrait.png" if private else "lia.png")
    checksum = name.with_suffix(".sha256").read_text().strip() if private else SYNTHETIC
    if (name.is_symlink() or name.resolve() != name or not 1024 < name.stat().st_size <= 4500000
            or hashlib.sha256(name.read_bytes()).hexdigest() != checksum):
        raise ValueError("Unverified portrait")
    return name


def _prepare(face):
    global _avatar, _motion
    from presenter import _Renderer
    _avatar, _motion = _Renderer(face), None


def _initialize():
    return _avatar is not None


def _frame(index):
    import cv2
    import numpy as np
    raw = _avatar._frame(_motion, index)
    image = np.frombuffer(raw, dtype=np.uint8).reshape(540, 960, 4)[:, 210:750, :]
    ok, jpeg = cv2.imencode(".jpg", cv2.cvtColor(image, cv2.COLOR_RGBA2BGR),
                            [cv2.IMWRITE_JPEG_QUALITY, 86])
    if not ok:
        raise ValueError()
    return jpeg.tobytes()


def _plan(pcm):
    global _motion
    _motion = _avatar._plan(pcm)
    return len(_motion), _frame(0)


def _clear():
    global _motion
    _motion = None


class Slot:
    """Keep ownership until native work finishes, even if the caller is gone."""
    def __init__(self):
        self.lock = asyncio.Lock()

    async def run(self, pool, fn, *args):
        await self.lock.acquire()
        try:
            job = asyncio.get_running_loop().run_in_executor(pool, fn, *args)
        except BaseException:
            self.lock.release()
            raise

        def released(done):
            self.lock.release()
            if not done.cancelled():
                done.exception()
        job.add_done_callback(released)
        return await asyncio.shield(job)


class Media:
    def __init__(self, face, *, kokoro=False):
        self.face = face
        self.kokoro = kokoro
        self.native = None
        self.voice = self.decoder = self.video = None
        self.synth, self.render = Slot(), Slot()

    async def start(self):
        os.environ.update(HF_HUB_OFFLINE="1", AMPIXA_TH_WEIGHTS=str(MODELS / "ampixa"))
        sys.path.insert(0, str(ROOT / "experiments/office_voice"))
        pool = ProcessPoolExecutor(1, mp_context=multiprocessing.get_context("spawn"),
                                   initializer=_prepare, initargs=(self.face,))

        async def challenge():
            try:
                async with asyncio.timeout(65):
                    if await self.render.run(pool, _initialize):
                        self.video = pool
                        return
            except Exception:
                pass
            pool.shutdown(wait=False, cancel_futures=True)

        def warm():
            try:
                from speech import load_model, transcribe
                model = load_model()
                self.decoder = lambda pcm: transcribe(model, pcm, "pt")
            except Exception:
                pass
            try:
                from voice import Voice
                self.voice = Voice(MODELS / "kokoro")
            except Exception:
                pass

        await asyncio.gather(challenge(), asyncio.to_thread(warm))
        if not self.kokoro:
            import native_voice
            if native_voice.BINARY.is_file() and not native_voice.BINARY.is_symlink():
                self.native = native_voice.speak

    async def speak(self, text):
        if self.native:
            try:
                return await self.native(text)
            except (OSError, RuntimeError, TimeoutError):
                self.native = None
        if not self.voice:
            raise RuntimeError("Speaker unavailable")
        async with asyncio.timeout(21):
            return await self.synth.run(self.voice.pool, self.voice.render, text, "sdr")

    async def plan(self, pcm):
        async with asyncio.timeout(4):
            return await self.render.run(self.video, _plan, pcm)

    async def frame(self, index):
        async with asyncio.timeout(.8):
            return await self.render.run(self.video, _frame, index)

    async def clear(self):
        if self.video:
            await self.render.run(self.video, _clear)

    def close(self):
        if self.voice:
            self.voice.close()
        if self.video:
            self.video.shutdown(wait=False, cancel_futures=True)
