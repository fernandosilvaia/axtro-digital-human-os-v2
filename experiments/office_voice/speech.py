"""One in-memory Silero stream per microphone and an offline CPU decoder."""

import asyncio
from collections import deque
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.utils import download_model
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams, VADState

RATE = 16_000
MAX_BYTES = 20 * RATE * 2
DECODE_TIMEOUT = 12
_decoder = asyncio.Semaphore(1)


def load_model() -> WhisperModel:
    """Require a complete local cache, including the tokenizer."""
    path = download_model("small", local_files_only=True, use_auth_token=False)
    if not (Path(path) / "tokenizer.json").is_file():
        # Otherwise faster-whisper tries to fetch a fallback tokenizer.
        raise FileNotFoundError("Missing local Whisper tokenizer")
    return WhisperModel(
        path, device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True
    )


class Speech:
    """Feed one ordered stream of mono s16le at 16 kHz, including silence."""

    def __init__(self, model: WhisperModel):
        self.model = model
        self._vad = SileroVADAnalyzer(
            params=VADParams(confidence=0.6, min_volume=0.4, start_secs=0.096, stop_secs=0.48)
        )
        self._vad.set_sample_rate(RATE)
        self._frame_bytes = self._vad.num_frames_required() * 2
        self._pending = bytearray()
        self._lead = deque(maxlen=14)  # 448 ms, including the confirmation frames
        self._turn = bytearray()
        self._closed = False

    async def feed(self, pcm: bytes) -> list[bytes]:
        """Emit b'' for barge-in, then the complete utterance on stop or cap."""
        if self._closed:
            return []
        events = []
        view = memoryview(pcm)
        while view:
            take = min(len(view), self._frame_bytes - len(self._pending))
            self._pending.extend(view[:take])
            view = view[take:]
            if len(self._pending) < self._frame_bytes:
                break
            frame = bytes(self._pending)
            self._pending.clear()
            state = await self._vad.analyze_audio(frame)
            if self._closed:
                return []
            if not self._turn:
                self._lead.append(frame)
                if state != VADState.SPEAKING:
                    continue
                events.append(b"")
                self._turn.extend(b"".join(self._lead))
                self._lead.clear()
            else:
                self._turn.extend(frame)
            if state == VADState.QUIET or len(self._turn) + self._frame_bytes > MAX_BYTES:
                events.append(bytes(self._turn))
                self._turn.clear()
        return events

    async def close(self) -> None:
        if not self._closed:
            self._closed = True
            self._pending.clear()
            self._lead.clear()
            self._turn.clear()
            await self._vad.cleanup()


def _decode(model: WhisperModel, pcm: bytes, language="pt") -> str:
    audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    if np.max(np.abs(audio)) < 0.001:
        return ""
    segments, _ = model.transcribe(
        audio, language=language, beam_size=1, temperature=0.0,
        condition_on_previous_text=False, max_new_tokens=160,
    )
    # Whisper's segment iterator runs inference lazily. Consume it off-loop.
    return " ".join(
        s.text.strip() for s in segments if s.no_speech_prob < 0.6 and s.avg_logprob >= -1
    ).strip()


def _finished(job: asyncio.Future) -> None:
    _decoder.release()
    if not job.cancelled():
        job.exception()  # Observe late failures even if the caller was cancelled.


async def transcribe(model: WhisperModel, pcm: bytes, language="pt") -> str:
    if len(pcm) % 2 or len(pcm) > MAX_BYTES:
        raise ValueError("Invalid utterance size")
    if not pcm:
        return ""
    async with asyncio.timeout(DECODE_TIMEOUT):
        await _decoder.acquire()
        try:
            job = asyncio.get_running_loop().run_in_executor(None, _decode, model, pcm, language)
        except BaseException:
            _decoder.release()
            raise
        # Native CPU inference outlives caller cancellation. Keep its slot until done.
        job.add_done_callback(_finished)
        return await asyncio.shield(job)
