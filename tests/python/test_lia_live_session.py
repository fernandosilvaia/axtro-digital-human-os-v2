"""IMP-03 replay with an in-memory socket. No server, portrait or model required."""
import asyncio
import base64
import importlib.util
import json
from pathlib import Path
import struct
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from jsonschema import Draft202012Validator

HERE = Path(__file__).resolve().parents[2] / "experiments/realtime-lab/closer-pt/live"


def load(name):
    spec = importlib.util.spec_from_file_location("lia_live_" + name, HERE / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


media = load("media")
# aiohttp is installed only in the optional voice lab. Keep imports local to this suite.
with patch.dict(sys.modules, {"brain": load("brain"), "media": media,
                              "aiohttp": SimpleNamespace(web=None, WSMsgType=None)}):
    server = load("server")


class Controls(unittest.TestCase):
    def test_only_this_launch_and_origin(self):
        good = {"Origin":server.MAC.origin, "Sec-WebSocket-Protocol":"a"*64}
        self.assertTrue(server.permitted(good, "a"*64))
        self.assertFalse(server.permitted(good, "b"*64))
        self.assertFalse(server.permitted({"Origin":server.MAC.origin}, "a"*64))
        self.assertFalse(server.permitted({**good, "Origin":"https://example.org"}, "a"*64))

    def test_profiles_cannot_reuse_a_socket_or_launch_secret(self):
        self.assertEqual(server.MAC, (3188, ".room"))
        self.assertEqual(server.KOKORO, (3189, ".room-kokoro"))
        for profile, other in ((server.MAC, server.KOKORO), (server.KOKORO, server.MAC)):
            headers = {"Origin":profile.origin, "Sec-WebSocket-Protocol":"b"*64}
            self.assertTrue(server.permitted(headers, "b"*64, profile))
            self.assertFalse(server.permitted(headers, "a"*64, profile))
            self.assertFalse(server.permitted(headers, "b"*64, other))

    def test_contract_and_packet_limits(self):
        schema = json.loads((HERE / "control.schema.json").read_text())
        validator = Draft202012Validator(schema)
        for example in schema["examples"]:
            validator.validate(example)
        self.assertEqual(schema["examples"][0], server.CONSENT)
        for bad in json.loads((HERE / "invalid.json").read_text()):
            self.assertFalse(validator.is_valid(bad))
            with self.assertRaises(ValueError):
                server.packet(json.dumps(bad), 0)
        for size in (3200, 480000):
            event = dict(type="audio", g=5, pcm=base64.b64encode(bytes(size)).decode())
            validator.validate(event)
            self.assertEqual(server.packet(json.dumps(event), 4), ("audio", 5, bytes(size)))
        invalid = [
            [], {"type": "end", "tool": True}, {"type": "cancel", "g": True},
            {"type": "text", "g": 1, "text": "replay"}, {"type": "cancel", "g": 10001},
            *[dict(type="text", g=2, text=s) for s in (" ", "a\0b", 9, "a"*421)],
            *[dict(type="audio", g=2, pcm=base64.b64encode(bytes(n)).decode())
              for n in (3198, 3201, 480002)],
            dict(type="audio", g=2, pcm="!"*4268),
        ]
        for bad in invalid:
            with self.assertRaises(ValueError):
                server.packet(json.dumps(bad), 1)


class NativeSlotTests(unittest.IsolatedAsyncioTestCase):
    async def test_kokoro_room_rejects_missing_or_substituted_voice(self):
        args = SimpleNamespace(kokoro=True, synthetic=True, open=False)
        for voice, native in ((None, None), (Mock(), Mock())):
            player = Mock(start=AsyncMock(), voice=voice, native=native)
            with patch.object(server, "approved", return_value=None), \
                    patch.object(server, "Media", return_value=player) as build, \
                    patch.object(server, "application") as serve:
                with self.assertRaisesRegex(SystemExit, "Kokoro"):
                    await server.start(args, "a"*64)
                build.assert_called_once_with(None, kokoro=True)
                player.close.assert_called_once()
                serve.assert_not_called()

    @unittest.skipUnless(hasattr(asyncio, "timeout"), "requires Python 3.11")
    async def test_only_one_voice_per_response_even_on_failure(self):
        player = media.Media(None)
        player.voice = Mock()
        player.synth.run = AsyncMock(return_value=b"kokoro")
        player.native = AsyncMock(side_effect=[b"native", RuntimeError()])
        self.assertEqual(await player.speak("olá"), b"native")
        player.synth.run.assert_not_awaited()
        self.assertEqual(await player.speak("tchau"), b"kokoro")
        self.assertIsNone(player.native)
        player.synth.run.assert_awaited_once()

    async def test_cancelled_client_does_not_release_active_native_work(self):
        slot = media.Slot()
        loop = asyncio.get_running_loop()
        first, second = loop.create_future(), loop.create_future()
        with patch.object(loop, "run_in_executor", side_effect=[first, second]) as submit:
            old = asyncio.create_task(slot.run(None, bytes))
            await asyncio.sleep(0)
            old.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await old
            new = asyncio.create_task(slot.run(None, bytes))
            await asyncio.sleep(0)
            self.assertEqual(submit.call_count, 1)
            self.assertFalse(first.cancelled())
            first.set_result(b"obsolete")
            second.set_result(b"current")
            self.assertEqual(await asyncio.wait_for(new, 1), b"current")
            self.assertFalse(slot.lock.locked())


@unittest.skipUnless(hasattr(asyncio, "timeout"), "The local voice lab requires Python 3.11+")
class RoomTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.socket = SimpleNamespace(closed=False, send_json=AsyncMock(), send_bytes=AsyncMock())
        self.brain = AsyncMock()
        self.brain.reply.return_value = "Como você trabalha?"
        self.media = SimpleNamespace(video=True, decoder=AsyncMock(return_value="Vendo pipas."),
                                     speak=AsyncMock(return_value=b"\x01\x00"*960),
                                     plan=AsyncMock(return_value=(1, b"frame")), clear=AsyncMock())
        self.room = server.Room(self.socket, self.media, self.brain)
        self.log = self.enterContext(patch.object(server, "print", create=True))

    def events(self):
        return [call.args[0]["type"] for call in self.socket.send_json.await_args_list]

    async def test_media_order_header_and_history(self):
        await self.room.advance("audio", 5, bytes(3200))
        await self.room.task
        self.assertEqual(self.events(), ["heard", "reply", "done"])
        packets = [call.args[0] for call in self.socket.send_bytes.await_args_list]
        self.assertEqual(packets, [struct.pack("!BII", 1, 5, 0) + self.media.speak.return_value,
                                   struct.pack("!BII", 2, 5, 0) + b"frame"])
        await self.room.advance("text", 6, "Só aos domingos.")
        await self.room.task
        self.brain.reply.assert_awaited_with("Só aos domingos.", [("Vendo pipas.", "Como você trabalha?")])
        self.assertNotIn("pipas", str(self.log.call_args_list))

    async def test_late_reply_after_interruption_is_discarded(self):
        entered = asyncio.Event()

        async def slow(*args):
            entered.set()
            try:
                await asyncio.Future()
            except asyncio.CancelledError:
                return "Resposta obsoleta."

        self.brain.reply.side_effect = slow
        await self.room.advance("text", 1, "Oi")
        await asyncio.wait_for(entered.wait(), 1)
        await self.room.advance("cancel", 2, None)
        self.assertIsNone(self.room.task)
        self.assertEqual(self.room.history, [])
        self.assertEqual(self.events(), [])
        self.media.speak.assert_not_awaited()
        self.socket.send_bytes.assert_not_awaited()

    async def test_speech_failure_preserves_only_generated_text(self):
        self.media.speak.side_effect = TimeoutError
        await self.room.advance("text", 1, "Oi")
        await self.room.task
        self.assertEqual(self.events(), ["reply", "status", "done"])
        self.socket.send_bytes.assert_not_awaited()
        self.media.plan.assert_not_awaited()

    async def test_video_failure_preserves_audio(self):
        self.media.plan.side_effect = RuntimeError
        await self.room.advance("text", 1, "Oi")
        await self.room.task
        self.assertEqual(self.events(), ["reply", "status", "done"])
        self.socket.send_bytes.assert_awaited_once_with(struct.pack("!BII", 1, 1, 0) + self.media.speak.return_value)

    async def test_empty_transcript_and_model_timeout_cannot_play_a_fallback(self):
        self.media.decoder.return_value = ""
        await self.room.advance("audio", 1, bytes(3200))
        await self.room.task
        self.brain.reply.assert_not_awaited()
        self.brain.reply.side_effect = TimeoutError
        await self.room.advance("text", 2, "Oi")
        await self.room.task
        self.assertEqual(self.events(), ["error", "error"])
        self.media.speak.assert_not_awaited()
        self.assertFalse(self.room.history)

    async def test_origin_consent_and_disconnect_cleanup(self):
        socket = AsyncMock()
        socket.prepared, socket.closed = True, False
        socket.__aiter__.return_value = []  # The browser disconnects without sending end.
        web = Mock()
        web.HTTPForbidden = PermissionError
        web.WebSocketResponse.return_value = socket
        with patch.object(server, "web", web):
            app = server.application(self.media, True, "a"*64, factory=lambda: self.brain)
            live = next(handler for path, handler in (c.args for c in app.router.add_get.call_args_list)
                        if path == "/live")
            request = SimpleNamespace(headers={"Origin": "https://invalid.example"})
            with self.assertRaises(PermissionError):
                await live(request)
            socket.prepare.assert_not_awaited()
            request.headers["Origin"] = server.MAC.origin
            request.headers["Sec-WebSocket-Protocol"] = "a"*64
            socket.receive_json.return_value = dict(server.CONSENT, consent=1)
            await live(request)
            self.brain.start.assert_not_awaited()
            self.assertEqual(json.loads(self.log.call_args.args[0])["connected_s"], 0)
            socket.receive_json.return_value = dict(server.CONSENT)
            clock = SimpleNamespace(monotonic=Mock(side_effect=[1, 4, 7.5, 9]), time=lambda: 0)
            with patch.object(server, "time", clock):
                await live(request)
            stats = json.loads(self.log.call_args.args[0])
            self.assertEqual(stats["connected_s"], 3.5)
            self.assertEqual(stats["total_s"], 8)
            self.brain.start.assert_awaited_once()
            self.assertEqual(socket.close.await_count, 2)
            self.assertEqual(self.brain.close.await_count, 2)
            self.assertEqual(self.media.clear.await_count, 2)
