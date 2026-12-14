import asyncio
import hashlib
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from aiohttp import web
from crm import Coach
from gateway import Gateway
from pronunciation import phonetic, phrases, normalize
from room import Room
from test_crm import ACCOUNT, AGENT, OTHER, FakeOffice, ORIGIN


class WendyTests(unittest.IsolatedAsyncioTestCase):
    async def test_verified_photo_and_account_only(self):
        gateway = Gateway(None, "testkey", "s"*36, "a"*36, "b"*32, ACCOUNT, AGENT, None)
        office = FakeOffice()
        profile = dict(profile_id=AGENT, avatar_url="https://crm.invalid/coach.jpg?v=1")
        office.state["members"].append(profile)
        coach = Coach(office, ORIGIN, "anon", "user", ACCOUNT, AGENT)
        gateway.presenters[AGENT] = object()
        gateway.bindings[AGENT] = hashlib.sha256(profile["avatar_url"].encode()).hexdigest()
        await coach.authorize()
        self.assertIs(gateway.presenter_for(coach), gateway.presenters[AGENT])
        unrelated = SimpleNamespace(_allowed=(OTHER, AGENT), photo=coach.photo)
        self.assertIsNone(gateway.presenter_for(unrelated))
        profile["avatar_url"] += "2"
        await coach.authorize()
        self.assertIsNone(gateway.presenter_for(coach))
        office.state["members"].remove(profile)
        await coach.authorize()
        self.assertIsNone(gateway.presenter_for(coach))
        request = SimpleNamespace(method="POST", headers={"Authorization": "Bearer "+"x"*50,
            "X-Office-Key":gateway.password, "X-Office-Demo":"1"})
        with self.assertRaises(web.HTTPForbidden):
            await gateway.handle(request)

    def test_spoken_only(self):
        t = SimpleNamespace(phonemize=lambda word, lang:word.strip())
        raw = "Wendy, fale de Term Life, I.U.L. e **Billion**. Eu ia falar de liderança."
        out = phonetic(t, raw)
        for token in ["wˈɛndi", "lˈaɪf", "ˈaɪ jˈuː ˈɛl", "bˈɪljən", "ia falar", "liderança"]:
            self.assertIn(token, out)
        self.assertEqual(list(phrases(raw)), [raw])
        self.assertEqual(normalize("10% de US$ 230."), "10 por cento de 230 dólares.")
        self.assertEqual(normalize("R$ 25,30"), "R$ 25,30")
        self.assertNotIn("aɪ", phonetic(t, "Julia e Term Lifeguard"))

    def test_phrasing_and_limits(self):
        text = "A gente pode conversar. " * 16
        pieces = list(phrases(text))
        self.assertTrue(all(p.endswith(".") and len(p) <= 158 for p in pieces))
        self.assertEqual(" ".join(pieces), text.strip())
        text = "a "*75+"Term Life para sua família"
        self.assertIn("Term Life", list(phrases(text))[-1])
        self.assertEqual(len(list(phrases("a"*800))), 6)

    async def test_barge_in_during_lookahead(self):
        room = Room.__new__(Room)
        room.name, room.generation, room.tasks = "test", 0, set()
        room.stop, room.serial = asyncio.Event(), asyncio.Lock()
        room.status, room.audio, room.model, room.turns, room.sent = AsyncMock(), Mock(), None, 0, 0
        answer = "Me conta o que você entendeu. " * 8
        room.coach = SimpleNamespace(reply=AsyncMock(return_value=answer), claim_speech=AsyncMock(return_value=answer))
        prefetch, cancelled = asyncio.Event(), asyncio.Event()
        async def voice(line):
            if room.voice.speak.await_count == 1:
                return bytes(4800)
            prefetch.set()
            try:
                await asyncio.Future()
            finally:
                cancelled.set()
        room.voice = SimpleNamespace(speak=AsyncMock(side_effect=voice))
        async def send(frame):
            await prefetch.wait()
            room.interrupt()
        room.audio.capture_frame = AsyncMock(side_effect=send)
        with patch("room.transcribe", AsyncMock(return_value="Oi")):
            room.response = asyncio.create_task(room.respond(0, b"audio"))
            with self.assertRaises(asyncio.CancelledError):
                await asyncio.wait_for(room.response, 1)
        self.assertTrue(cancelled.is_set())
        room.audio.capture_frame.assert_awaited_once()
        room.audio.clear_queue.assert_called_once()
