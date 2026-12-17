"""Synthetic fixtures for the private macOS speech helper, no real audio required."""

import asyncio
import importlib.util
import struct
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

SOURCE = Path(__file__).resolve().parents[2] / "experiments/realtime-lab/closer-pt/live/native_voice.py"
spec = importlib.util.spec_from_file_location("native_voice", SOURCE)
voice = importlib.util.module_from_spec(spec)
spec.loader.exec_module(voice)


class NativeVoiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_voice_private_input(self):
        process = Mock(returncode=0, communicate=AsyncMock(return_value=(b"encoded", None)))
        with patch.object(asyncio, "create_subprocess_exec", return_value=process) as spawn, \
                patch.object(voice, "_pcm", return_value=b"pcm"):
            self.assertEqual(await voice.speak("Olá"), b"pcm")
            self.assertEqual(spawn.call_args.args, (str(voice.BINARY),))
            process.communicate.assert_awaited_once_with("Olá".encode())
            with self.assertRaises(ValueError):
                await voice.speak("a" * 1025)
            spawn.assert_awaited_once()

    async def test_voice_timeout(self):
        process = Mock(returncode=None, communicate=AsyncMock(), wait=AsyncMock())
        with patch.object(asyncio, "create_subprocess_exec", return_value=process), \
                patch.object(voice, "TIMEOUT", 0):
            with self.assertRaises(asyncio.TimeoutError):
                await voice.speak("Olá")
            process.kill.assert_called_once()
            process.wait.assert_awaited_once()

    async def test_cancel_stops_helper(self):
        started = asyncio.Event()

        async def blocked(_):
            started.set()
            await asyncio.Event().wait()

        process = Mock(returncode=None, communicate=blocked, wait=AsyncMock())
        with patch.object(asyncio, "create_subprocess_exec", return_value=process):
            task = asyncio.create_task(voice.speak("Olá"))
            await asyncio.wait_for(started.wait(), 1)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            process.kill.assert_called_once()
            process.wait.assert_awaited_once()

    @unittest.skipUnless(importlib.util.find_spec("numpy"), "optional local voice environment")
    def test_pcm(self):
        pcm = voice._pcm(struct.pack("<Iff", 12000, 0, 1))
        self.assertEqual(struct.unpack("<4h", pcm), (0, 16383, 32767, 32767))
        for invalid in [b"", struct.pack("<If", 24000, float("nan")), struct.pack("<If", 24000, 0)]:
            with self.assertRaises(RuntimeError):
                voice._pcm(invalid)
