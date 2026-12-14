import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from aiohttp import web
from crm import Coach
from gateway import Gateway
from room import Room
from test_crm import FakeOffice, ORIGIN, ACCOUNT, AGENT


class RoomTests(unittest.IsolatedAsyncioTestCase):
    async def test_cut_before_commit(self):
        office = FakeOffice()
        coach = Coach(office, ORIGIN, "anon", "user", ACCOUNT, AGENT)
        room = Room.__new__(Room)
        room.name, room.generation, room.tasks = "test", 0, set()
        room.stop, room.serial = asyncio.Event(), asyncio.Lock()
        room.status, room.audio, room.model, room.coach, room.turns = AsyncMock(), Mock(), None, coach, 0
        started, release = asyncio.Event(), asyncio.Event()
        original = coach._status

        async def blocked():
            started.set()
            await release.wait()
            return await original()

        with patch.object(coach, "_status", blocked), patch("room.transcribe", AsyncMock(return_value="Oi")):
            room.response = asyncio.create_task(room.respond(0, b"audio"))
            await asyncio.wait_for(started.wait(), 1)
            room.interrupt()
            release.set()
            with self.assertRaises(asyncio.CancelledError):
                await room.response
        room.audio.clear_queue.assert_called_once()
        room.audio.capture_frame.assert_not_called()
        self.assertFalse(any("/functions/" in path for path, _ in office.calls))

    async def test_gateway_rejects_wrong_gateway_or_missing_user(self):
        gateway = Gateway(None, "testkey", "s"*36, "a"*36, "b"*32, ACCOUNT, AGENT, None)
        with self.assertRaises(web.HTTPForbidden):
            await gateway.handle(SimpleNamespace(headers={}, method="POST"))
        headers = {"X-Office-Key": "a"*36}
        with self.assertRaises(web.HTTPUnauthorized):
            await gateway.handle(SimpleNamespace(headers=headers, method="POST"))
        self.assertFalse(gateway.active)

    async def test_admission_exclusive_and_cleanup(self):
        gateway = Gateway(None, "testkey", "s"*36, "a"*36, "b"*32, ACCOUNT, AGENT, None)
        gateway.client, gateway.service = FakeOffice(), None
        headers = {"X-Office-Key": "a"*36, "Authorization": "Bearer " + "x"*50}
        request = SimpleNamespace(headers=headers, method="POST")
        room = Mock(name="session", open=AsyncMock(return_value="test"), close=AsyncMock(),
                    joined=asyncio.Event(), stop=asyncio.Event(), sent=0, turns=0)
        with patch("gateway.Room", return_value=room):
            first = await gateway.handle(request)
            self.assertEqual(first.status, 200)
            with self.assertRaises(web.HTTPTooManyRequests):
                await gateway.handle(request)
            room.joined.set()
            room.stop.set()
            await asyncio.gather(*gateway.active.values())
            self.assertFalse(gateway.active)
            room.close.assert_awaited_once()
            with self.assertRaises(web.HTTPTooManyRequests):
                await gateway.handle(request)

    async def test_duplicate_mic_or_late_track(self):
        from livekit import rtc
        for late in (True, False):
            room = Room.__new__(Room)
            room.rtc, room.stop, room.inputs = Mock(), asyncio.Event(), {}
            room.name, room.key, room.secret, room.url = "test", "fixture", "x"*40, "unused"
            room.audio, room.video, room.member = Mock(), Mock(), "member"
            room.rtc.connect = AsyncMock()
            room.rtc.local_participant.publish_track = AsyncMock()
            callbacks = {}
            room.rtc.on.side_effect = lambda event: lambda fn: callbacks.setdefault(event, fn)
            room.spawn = Mock(side_effect=lambda coro: coro.close())
            with patch("room.rtc.LocalAudioTrack"), patch("room.rtc.LocalVideoTrack"):
                await room.open(SimpleNamespace(room=SimpleNamespace(create_room=AsyncMock())))
            incoming = callbacks["track_subscribed"]
            room.spawn.reset_mock()
            if late:
                room.stop.set()
            for sid in ("one", "two"):
                incoming(SimpleNamespace(sid=sid, kind=rtc.TrackKind.KIND_AUDIO), None,
                         SimpleNamespace(identity=room.member))
            self.assertTrue(room.stop.is_set())
            self.assertEqual(room.spawn.call_count, 0 if late else 1)

    async def test_late_voice_not_published(self):
        room = Room.__new__(Room)
        room.name, room.generation, room.tasks = "test", 0, set()
        room.stop, room.serial = asyncio.Event(), asyncio.Lock()
        room.status, room.audio, room.model, room.turns = AsyncMock(), Mock(), None, 0
        room.coach = SimpleNamespace(reply=AsyncMock(return_value="Olá"), claim_speech=AsyncMock(return_value="Olá"))
        room.response = None

        async def slow(line):
            room.interrupt()
            return bytes(960)

        room.voice = SimpleNamespace(speak=slow)
        with patch("room.transcribe", AsyncMock(return_value="Oi")):
            with self.assertRaises(asyncio.CancelledError):
                await room.respond(0, b"audio")
        room.audio.capture_frame.assert_not_called()
        room.status.assert_awaited_once_with("thinking")
