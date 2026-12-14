import asyncio
import subprocess
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import speech
from speech import MAX_BYTES, Speech, VADState, load_model, transcribe


def portuguese_audio():
    wav = subprocess.check_output(
        ["espeak-ng", "-v", "pt-br", "-s", "150", "--stdout",
         "Olá, eu gostaria de fazer uma pergunta."], timeout=5
    )
    return subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-ar", "16000",
         "-ac", "1", "-f", "s16le", "pipe:1"], input=wav, timeout=5
    )


class SpeechTests(unittest.IsolatedAsyncioTestCase):
    def test_incomplete_cache_cannot_trigger_tokenizer_download(self):
        with (
            patch("speech.download_model", return_value="cache") as lookup,
            patch("speech.Path.is_file", return_value=False),
            patch("speech.WhisperModel") as model,
        ):
            with self.assertRaises(FileNotFoundError):
                load_model()
            lookup.assert_called_once_with("small", local_files_only=True, use_auth_token=False)
            model.assert_not_called()

    async def test_portuguese_offline(self):
        model = await asyncio.to_thread(load_model)
        stream = Speech(model)
        self.addAsyncCleanup(stream.close)
        pcm = bytes(32_000) + await asyncio.to_thread(portuguese_audio) + bytes(32_000)
        events = []
        for i in range(0, len(pcm), 637):
            events.extend(await stream.feed(pcm[i:i + 637]))
        self.assertEqual(len(events), 2)
        self.assertEqual(events[0], b"")
        self.assertTrue(events[1] in pcm)
        text = await transcribe(model, events[1])
        self.assertIn("pergunta", text.lower())

    async def test_close_drops_in_flight_start(self):
        started, resume = asyncio.Event(), asyncio.Event()

        async def slow_vad(frame):
            started.set()
            await resume.wait()
            return VADState.SPEAKING

        stream = Speech(None)
        stream._vad.analyze_audio = slow_vad
        pending = asyncio.create_task(stream.feed(b"x" * 1024))
        await asyncio.wait_for(started.wait(), 1)
        await stream.close()
        resume.set()
        self.assertEqual(await pending, [])

    async def test_bounded_lead_and_two_turns_in_one_chunk(self):
        with patch("speech.SileroVADAnalyzer") as factory:
            vad = factory.return_value
            vad.num_frames_required.return_value = 512
            vad.cleanup = AsyncMock()
            vad.analyze_audio = AsyncMock(side_effect=[
                *([VADState.QUIET] * 20), VADState.STARTING, VADState.SPEAKING,
                VADState.STOPPING, VADState.SPEAKING, VADState.QUIET,
                VADState.SPEAKING, VADState.QUIET
            ])
            stream = Speech(None)
            frames = [bytes([i]) * 1024 for i in range(27)]
            events = await stream.feed(b"".join(frames))
            self.assertEqual(events, [b"", b"".join(frames[8:25]), b"", b"".join(frames[25:])])
            await stream.close()
            await stream.close()
            self.assertEqual(await stream.feed(frames[0]), [])
            vad.cleanup.assert_awaited_once()

    async def test_separate_streams_and_capped_turn(self):
        first, second = Speech(None), Speech(None)
        self.addAsyncCleanup(first.close)
        self.addAsyncCleanup(second.close)
        first._vad.analyze_audio = AsyncMock(return_value=VADState.SPEAKING)
        self.assertEqual(await first.feed(b"1" * 1025), [b""])
        self.assertEqual(await second.feed(bytes(32_000)), [])
        turn, start = await first.feed(b"2" * MAX_BYTES)
        self.assertEqual(start, b"")
        self.assertLessEqual(len(turn), MAX_BYTES)
        self.assertEqual(turn, b"1" * 1025 + b"2" * (len(turn) - 1025))
        await first.close()
        self.assertEqual(await first.feed(bytes(32_000)), [])

    async def test_skip_silence_reject_malformed_or_oversized(self):
        model = Mock()
        for audio in (b"", bytes(32_000), b"\x01\x00" * 16_000):
            self.assertEqual(await transcribe(model, audio), "")
        for audio in (b"x", bytes(MAX_BYTES + 2)):
            with self.assertRaises(ValueError):
                await transcribe(model, audio)
        model.transcribe.assert_not_called()

    async def test_filter_low_confidence_and_propagate_failure(self):
        model = Mock()
        loop_thread = threading.get_ident()

        def segments():
            self.assertNotEqual(loop_thread, threading.get_ident())
            yield SimpleNamespace(text="erro", no_speech_prob=0.9, avg_logprob=-0.1)
            yield SimpleNamespace(text="erro", no_speech_prob=0.1, avg_logprob=-1.9)
            yield SimpleNamespace(text=" teste ", no_speech_prob=0.1, avg_logprob=-0.1)

        model.transcribe.return_value = (segments(), None)
        self.assertEqual(await transcribe(model, b"x" * 1024), "teste")
        self.assertEqual(model.transcribe.call_args.kwargs["language"], "pt")
        model.transcribe.side_effect = RuntimeError("decoder failed")
        with self.assertRaises(RuntimeError):
            await transcribe(model, b"x" * 1024)

    async def test_cancelled_decode_keeps_cpu_slot_until_finished(self):
        loop = asyncio.get_running_loop()
        started, resume = asyncio.Event(), threading.Event()

        def slow(*args, **kwargs):
            loop.call_soon_threadsafe(started.set)
            resume.wait(timeout=2)
            return [], None

        model = Mock()
        model.transcribe.side_effect = slow
        with patch.object(speech, "_decoder", asyncio.Semaphore(1)):
            task = asyncio.create_task(transcribe(model, b"x" * 1024))
            try:
                await asyncio.wait_for(started.wait(), 1)
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task
                with patch.object(speech, "DECODE_TIMEOUT", 0.02):
                    with self.assertRaises(TimeoutError):
                        await transcribe(model, b"x" * 1024)
                model.transcribe.assert_called_once()
            finally:
                resume.set()
            self.assertEqual(await transcribe(model, b"x" * 1024), "")


if __name__ == "__main__":
    unittest.main()
