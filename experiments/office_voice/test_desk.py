import asyncio
import unittest
from unittest.mock import Mock

from crm import Coach
from desk import Desk
from test_crm import ACCOUNT, AGENT, ORIGIN, OTHER, USER, FakeOffice


class FakeDesk(FakeOffice):
    def __init__(self):
        super().__init__()
        self.member.update(x=20, y=13, zone="manager", office_role="member", role="agent")
        self.target = dict(profile_id=AGENT, seat_key="lead-1", present=False)
        self.agent = dict(role="desk", active=True)
        self.state.update(schema_version=2, plan_key="billion-v1", server_time="2026-12-13T14:00:00Z",
                          ai_map={AGENT: self.agent}, members=[self.member, self.target])
        self.turn.clear()
        self.turn.update(ok=True, reply="Olá!", voice=None, audio_ticket=None)

    def desk(self):
        return Desk(self, ORIGIN, "anon", "member", ACCOUNT, AGENT)

    def turns(self):
        return [options["json"] for url, options in self.calls if url.endswith("/office_ai_live")]


class DeskTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.http = FakeDesk()
        self.desk = self.http.desk()

    async def test_same_actor_as_coach_and_bounded_private_history(self):
        coach = FakeOffice()
        coach.status["agent"].update(profile_id=OTHER)
        actor = await Coach(coach, ORIGIN, "anon", "other", ACCOUNT, OTHER).authorize()
        self.assertEqual(await self.desk.authorize(), actor)
        self.assertEqual((self.desk.user_id, self.desk.member_role), (USER, "member"))
        pairs = []
        for i in range(5):
            self.http.turn.update(reply=f"Resposta {i}", voice="nova", audio_ticket="ignored")
            answer = await self.desk.reply(f"  Oi {i}  ")
            self.assertEqual(self.http.turns()[-1], dict(action="desk_turn", agent_profile_id=AGENT,
                                                         text=f"Oi {i}", language="pt", history=pairs[-3:]))
            self.assertEqual(await self.desk.claim_speech(answer), f"Resposta {i}")
            pairs.append(dict(user=f"Oi {i}", reply=answer))
            with self.assertRaises(RuntimeError):
                await self.desk.claim_speech(answer)
        await self.http.desk().reply("Outra sala")
        self.assertEqual(self.http.turns()[-1]["history"], [])
        for url, options in self.http.calls:
            self.assertIn(url.rsplit("/", 1)[1], ("office_access", "office_state", "office_ai_live"))
            self.assertEqual(options["headers"], {"Authorization": "Bearer member", "apikey": "anon"})
            self.assertFalse(options["allow_redirects"])

    async def test_no_visit_bypass_or_unverified_assignment(self):
        for key, change in [
            ("access", dict(account_id=OTHER)), ("access", dict(enabled=False)), ("access", dict(guest=True)),
            ("access", dict(role="viewer")), ("state", dict(role="viewer")), ("state", dict(self_id=AGENT)),
            ("state", dict(self_id=OTHER)), ("state", dict(ai_map=None)), ("state", dict(plan_key="other")),
            ("state", dict(ai_map={OTHER: self.http.agent})), ("state", dict(members=[])),
            ("member", dict(present=False)), ("member", dict(status="on_call")), ("member", dict(on_break=True)),
            ("member", dict(office_role="viewer")), ("member", dict(role="guest")), ("member", dict(y=None)),
            ("member", dict(x=21)), ("member", dict(x=21, visit={"profile_id": AGENT})),
            ("member", dict(zone="agents_room", status="in_meeting")),
            ("agent", dict(active=1)), ("agent", dict(role="reception")), ("agent", dict(role="pastor")),
            ("target", dict(seat_key=None)), ("target", dict(seat_key="hall-31")),
            ("target", dict(seat_key="coach-1")), ("target", dict(profile_id=OTHER)),
        ]:
            with self.subTest(field=key, change=change):
                office = FakeDesk()
                getattr(office, key).update(change)
                with self.assertRaises(PermissionError):
                    await office.desk().reply("Oi")
                self.assertFalse(office.turns())
        self.http.state["members"].append(self.http.target)
        with self.assertRaises(PermissionError):
            await self.desk.authorize()

    async def test_closed_room_and_open_zone_boundary(self):
        self.http.target.update(seat_key="exec-1")
        self.http.member.update(zone="executive_1", x=33, y=4, status="in_meeting")
        await self.desk.authorize()
        self.http.member.update(zone="executive_2")
        with self.assertRaises(PermissionError):
            await self.desk.authorize()
        self.http.target.update(seat_key="cs-1")
        self.http.member.update(x=24, y=10, zone="corridor", status="available")
        await self.http.desk().authorize()

    async def test_new_york_hours_including_daylight_saving(self):
        for instant in ("2026-07-01T13:00:00Z", "2026-12-14T03:59:59Z"):
            self.http.state.update(server_time=instant)
            await self.desk.authorize()
        for instant in (None, "bad", "2026-07-01T16:00:00", "2026-12-13T13:59:59Z", "2026-07-02T03:00:00Z"):
            self.http.state.update(server_time=instant)
            with self.assertRaises(PermissionError):
                await self.desk.authorize()

    async def test_seat_or_member_change_revokes_speech(self):
        for change in ("member", "seat", "agent", "account", "away"):
            office = FakeDesk()
            desk = office.desk()
            answer = await desk.reply("Oi")
            if change == "member":
                office.member.update(profile_id=OTHER)
                office.state.update(self_id=OTHER)
            elif change == "seat":
                office.target.update(seat_key="case-1")  # also in reach
            elif change == "agent":
                office.agent.update(active=False)
            elif change == "account":
                office.access.update(account_id=OTHER)
            else:
                office.member.update(x=23)
            with self.assertRaises(PermissionError):
                await desk.claim_speech(answer)
            with self.assertRaises(RuntimeError):
                await desk.claim_speech(answer)

    async def test_interrupt_before_dispatch_after_response_or_during_claim(self):
        for n in range(3):
            office = FakeDesk()
            desk = office.desk()
            check = Mock(side_effect=[None] * n + [asyncio.CancelledError()])
            with self.assertRaises(asyncio.CancelledError):
                await desk.claim_speech(await desk.reply("Oi", check))
            self.assertEqual(len(office.turns()), int(n > 0))
            with self.assertRaises(RuntimeError):
                await desk.claim_speech("Olá!")
            await desk.reply("Mais uma")
            self.assertEqual(office.turns()[-1]["history"], [])

    async def test_rejected_or_malformed_response_no_retry(self):
        for change in [dict(ok=1), dict(reply="  "), dict(reply="🚀" * 351), dict(audio_ticket=""),
                       dict(voice=4), dict(kind="coach")]:
            office = FakeDesk()
            office.turn.update(change)
            with self.assertRaises(RuntimeError):
                await office.desk().reply("Oi")
            self.assertEqual(len(office.turns()), 1)
        self.http.responses["office_ai_live"] = TimeoutError("private content")
        with self.assertRaisesRegex(RuntimeError, "^Office request unconfirmed$"):
            await self.desk.reply("Oi")
        self.assertEqual(len(self.http.turns()), 1)

    async def test_invalid_input_busy_and_wrong_answer(self):
        for text in ("  ", "🚀" * 301, "x" * 601):
            with self.assertRaises(ValueError):
                await self.desk.reply(text)
        async with self.desk._busy:
            with self.assertRaises(RuntimeError):
                await self.desk.reply("Oi")
        self.assertEqual(self.http.calls, [])
        answer = await self.desk.reply("Oi")
        for attempt in ("Outra fala", answer):
            with self.assertRaises(RuntimeError):
                await self.desk.claim_speech(attempt)
