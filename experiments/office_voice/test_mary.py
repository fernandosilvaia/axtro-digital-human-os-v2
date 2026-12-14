import asyncio
import unittest
from unittest.mock import AsyncMock, patch, Mock
from types import SimpleNamespace
from test_crm import ACCOUNT, ORIGIN, AGENT, OTHER
from mary import Conversation, Mary, MARY, HELLO
from room import Room
from cast import Cast
from gateway import Gateway
from voice import STYLES
import hashlib
from pathlib import Path


class Pilot(unittest.IsolatedAsyncioTestCase):
    def test_consent_and_end(self):
        for answer in ("não", "nao autorizo", "talvez", "sim, mas não agora"):
            c = Conversation()
            c.turn(answer)
            self.assertEqual(c.outcome, "stop")
            with self.assertRaises(PermissionError):
                c.turn("sim")
        c = Conversation()
        self.assertEqual(c.turn("Qual o melhor produto?"), HELLO)
        c.turn("Sim")
        self.assertEqual(c.stage, "discovery")
        c.turn("não quero mais")
        self.assertEqual(c.outcome, "declined")

    def test_consultation(self):
        c = Conversation()
        for text, slide in zip(("sim","minha família","20 anos","e quando termina?","IUL","tem risco?","compare","quero contratar","sim"),
                               (2,2,3,4,5,6,7,9,9)):
            c.turn(text)
            self.assertEqual(c.slide, slide)
        self.assertEqual(c.outcome, "review")
        self.assertEqual(c.objection,"risk")
        self.assertNotIn("família",str(c.packet()))
        self.assertEqual(Conversation().outcome,"open")

    def test_barge_in(self):
        c=Conversation()
        c.turn("sim", delivered=False)
        self.assertEqual(c.stage,"consent")
        c.turn("sim")
        c.turn("quero uma proposta")
        c.turn("sim",delivered=False)
        c.turn("pode explicar")
        self.assertEqual(c.outcome,"open")
        c.turn("pare",delivered=False)
        self.assertEqual(c.outcome,"stop")

    def test_objections(self):
        for text, objection in (("muito caro","price"), ("já tenho seguro","coverage"), ("quero pensar","time")):
            c = Conversation()
            c.turn("autorizo")
            c.turn(text)
            self.assertEqual(c.objection,objection)
            c.turn("pare")
            self.assertEqual(c.outcome, "stop")

    async def test_actor_fence(self):
        agent=Mary(None,ORIGIN,"anon","user",ACCOUNT,MARY)
        agent._json=AsyncMock(return_value=dict(account_id=OTHER,actor_id=AGENT))
        with self.assertRaises(PermissionError):
            await agent.authorize()
        agent._json.return_value=dict(account_id=ACCOUNT,actor_id=AGENT)
        await agent.authorize()
        agent._json.return_value=dict(account_id=ACCOUNT,actor_id=OTHER)
        with self.assertRaises(PermissionError):
            await agent.authorize()

    async def test_tasks_unreachable(self):
        room=Room.__new__(Room)
        room.coach=Mary(None,ORIGIN,"anon","user",ACCOUNT,MARY)
        room.coach.flow.turn("sim")
        room.name, room.generation, room.tasks = "test", 0, set()
        room.stop, room.serial = asyncio.Event(), asyncio.Lock()
        room.status, room.audio, room.model, room.turns, room.sent = AsyncMock(), AsyncMock(), None, 0, 0
        room.voice=SimpleNamespace(speak=AsyncMock(return_value=bytes(960)))
        room.rtc=SimpleNamespace(local_participant=SimpleNamespace(publish_data=AsyncMock()))
        with patch("room.transcribe",AsyncMock(return_value="minhas tarefas")), patch("room.member_tasks.summary") as spy:
            await room.respond(0,b"audio")
            spy.assert_not_called()
            self.assertEqual(room.coach.flow.stage,"handoff")

    async def test_switch_during_preload(self):
        for stopped in (True, False):
            pool = Cast()
            path = Path(__file__)
            asset = path, hashlib.sha256(path.read_bytes()).hexdigest()
            gateway = SimpleNamespace(cast=pool, presenter_for=lambda _: asset)
            coach = SimpleNamespace(_allowed=(ACCOUNT, AGENT), authorize=AsyncMock(return_value="member"))
            session = SimpleNamespace(stop=asyncio.Event(), state="listening", presenter=None, mode=AsyncMock())
            if stopped:
                session.stop.set()
            first, second = Mock(), Mock()
            with patch("cast.Presenter", side_effect=[first, second]):
                pool.get(MARY, asset)
                self.assertIsNone(pool.get(AGENT, asset))
                await Gateway.attach(gateway, session, "member", coach, asset)
                if stopped:
                    self.assertIsNone(session.presenter)
                    self.assertEqual(pool.key, MARY)
                    session.mode.assert_not_awaited()
                else:
                    self.assertIs(session.presenter, second)
                    first.close.assert_called_once()
                    session.mode.assert_awaited_once()
                pool.close()

    async def test_switch(self):
        pool=Cast()
        path=Path(__file__)
        asset=(path,hashlib.sha256(path.read_bytes()).hexdigest())
        first, second = Mock(),Mock()
        with patch("cast.Presenter",side_effect=[first,second]):
            self.assertIsNone(pool.get("one",asset))
            await pool.loading
            self.assertIs(pool.get("one",asset),first)
            self.assertIsNone(pool.get("two",asset))
            first.close.assert_called_once()
            await pool.loading
            self.assertIs(pool.get("two",asset),second)
            pool.close()
            second.close.assert_called_once()
        self.assertEqual(len(set(STYLES.values())),8)
