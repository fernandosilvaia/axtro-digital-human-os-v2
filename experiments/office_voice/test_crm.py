import asyncio
import json
import unittest
from contextlib import asynccontextmanager
from types import SimpleNamespace
from uuid import UUID

from crm import Coach

ACCOUNT, USER, AGENT, SESSION, OTHER = (str(UUID(int=i)) for i in range(1, 6))
AUDIO = b"ID3" + bytes(120)
ORIGIN = "https://crm.invalid"


class FakeOffice:
    def __init__(self):
        self.calls = []
        self.access = dict(enabled=True, account_id=ACCOUNT, role="member", guest=False)
        self.member = dict(profile_id=USER, present=True, status="available", on_break=False, zone="coaching_room")
        self.state = dict(self_id=USER, role="member", members=[self.member])
        self.status = dict(kind="coach", available=True, agent=dict(name="Coach", profile_id=AGENT), session=None)
        self.status["limits"] = dict(day_used=1, day_turns=10)
        self.flags = dict(id=ACCOUNT, internal_team=True, is_lead_supply=True, enabled=True)
        self.turn = dict(ok=True, kind="coach", session_id=SESSION, seq=1, turns=1, ended=False, reply="Como vai?")
        self.responses = dict(office_access=self.access, office_state=self.state, office_live_status=self.status,
                              office_ai_live=self.turn, tts_ia=AUDIO)
        self.codes = {}

    @asynccontextmanager
    async def get(self, url, **options):
        async def rows():
            return [self.flags]
        yield SimpleNamespace(status=200, content_type="application/json", json=rows)

    @asynccontextmanager
    async def post(self, url, **options):
        name = url.rsplit("/", 1)[-1]
        self.calls.append((url, options))
        body = self.responses[name]
        if isinstance(body, BaseException):
            raise body
        audio = isinstance(body, bytes)
        data = body if audio else json.dumps(body).encode()

        async def chunks(size):
            for i in range(0, len(data), size):
                yield data[i:i+size]

        yield SimpleNamespace(status=self.codes.get(name, 200),
                              content_type="audio/mpeg" if audio else "application/json",
                              content=SimpleNamespace(iter_chunked=chunks))

    def commit(self):
        self.status["session"] = dict(id=SESSION, mode="quick", turns=1,
                                      transcript=[dict(seq=1, reply=self.turn["reply"])])


class CoachTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.http = FakeOffice()
        self.coach = Coach(self.http, ORIGIN + "/", "anon", "member", ACCOUNT, AGENT)

    async def test_admission_preflight(self):
        await self.coach.authorize()
        await self.coach.preflight()
        for key in ("enabled", "internal_team", "is_lead_supply", "id"):
            old, self.http.flags[key] = self.http.flags[key], False
            with self.assertRaises(PermissionError):
                await self.coach.preflight()
            self.http.flags[key] = old
        self.http.status["limits"]["day_used"] = 10
        await self.coach.authorize()
        with self.assertRaises(PermissionError):
            await self.coach.preflight()

    async def test_access_key_and_authenticated_turn(self):
        key = await self.coach.authorize()
        self.assertEqual(key, await Coach(FakeOffice(), ORIGIN, "anon", "refreshed", ACCOUNT, AGENT).authorize())
        self.assertNotIn(USER, key)
        reply = await self.coach.reply("  Oi! ")
        self.assertEqual(reply, "Como vai?")
        self.http.commit()
        self.assertEqual(await self.coach.claim_speech(reply), reply)
        calls = {}
        for url, options in self.http.calls:
            self.assertEqual(options["headers"], {"Authorization": "Bearer member", "apikey": "anon"})
            self.assertFalse(options["allow_redirects"])
            self.assertGreater(options["timeout"].total, 0)
            calls[url] = options["json"]
        self.assertEqual(calls[ORIGIN + "/rest/v1/rpc/office_live_status"], {"p_kind": "coach"})
        self.assertEqual(calls[ORIGIN + "/functions/v1/office_ai_live"],
                         dict(action="room_turn", kind="coach", language="pt", text="Oi!", mode="quick", option=None))
        with self.assertRaises(RuntimeError):
            await self.coach.claim_speech(reply)

    async def test_guest_support_wrong_location_or_disabled_coach(self):
        for field, changes in [
            ("access", dict(enabled=False)), ("access", dict(guest=True)), ("access", dict(role="viewer")),
            ("state", dict(role="viewer")), ("state", dict(self_id=OTHER)), ("member", dict(present=False)),
            ("access", dict(account_id=OTHER)), ("status", dict(agent=dict(name="other", profile_id=OTHER))),
            ("member", dict(status="on_break")), ("member", dict(on_break=True)), ("member", dict(status=None)),
            ("member", dict(zone="desk")), ("member", dict(status="on_call")), ("status", dict(agent=None)),
            ("status", dict(available=False)), ("status", dict(kind="pastor")),
        ]:
            with self.subTest(field=field, changes=changes):
                http = FakeOffice()
                getattr(http, field).update(changes)
                with self.assertRaises(PermissionError):
                    await Coach(http, ORIGIN, "anon", "member", ACCOUNT, AGENT).reply("Olá")
                self.assertFalse(any("/functions/" in url for url, _ in http.calls))

    async def test_live_account_and_agent_binding(self):
        await self.coach.authorize()
        self.http.access.update(account_id=OTHER)
        with self.assertRaises(PermissionError):
            await self.coach.reply("Olá")
        self.http.access.update(account_id=ACCOUNT)
        self.http.status["agent"].update(profile_id=OTHER)
        with self.assertRaises(PermissionError):
            await self.coach.authorize()

    async def test_resume_skips_refunded_sequence_and_speaks_final_turn(self):
        self.http.commit()
        self.http.turn.update(seq=3, turns=2, ended=True, reply="Até logo.")
        reply = await self.coach.reply("Obrigado")
        self.assertEqual(self.http.calls[-1][1]["json"],
                         dict(action="room_turn", kind="coach", language="pt", session_id=SESSION, text="Obrigado"))
        self.http.status.update(session=None)
        self.assertEqual(await self.coach.claim_speech(reply), reply)

        with self.assertRaises(RuntimeError):
            await self.coach.reply("Outra")
        self.assertEqual(sum("office_ai_live" in url for url, _ in self.http.calls), 1)

    async def test_binding_and_interrupt(self):
        self.http.commit()
        await self.coach.authorize()
        old = self.http.status["session"]
        for other in (None, dict(old, id=OTHER)):
            self.http.status["session"] = other
            with self.assertRaises(RuntimeError):
                await self.coach.reply("Oi")
        self.http.status["session"] = old
        def cancelled():
            raise asyncio.CancelledError
        with self.assertRaises(asyncio.CancelledError):
            await self.coach.reply("Oi", cancelled)
        self.assertFalse(any("/functions/" in url for url, _ in self.http.calls))

    async def test_unconfirmed_and_replayed_turns(self):
        self.http.commit()
        for changes in [dict(ok=False), dict(kind="pastor"), dict(reply="  "), dict(session_id=OTHER),
                        dict(seq=1), dict(turns=1), dict(seq=True)]:
            with self.subTest(changes=changes):
                self.http.turn.update(dict(ok=True, kind="coach", session_id=SESSION, reply="Oi", seq=2, turns=2))
                self.http.turn.update(changes)
                with self.assertRaises(RuntimeError):
                    await self.coach.reply("Olá")
                with self.assertRaises(RuntimeError):
                    await self.coach.claim_speech("Oi")

    async def test_no_arbitrary_speech_or_speech_after_revocation(self):
        with self.assertRaises(RuntimeError):
            await self.coach.claim_speech("Olá")
        reply = await self.coach.reply("Olá")
        self.http.commit()
        self.http.member.update(present=False)
        with self.assertRaises(PermissionError):
            await self.coach.claim_speech(reply)
        self.assertFalse(any("tts_ia" in url for url, _ in self.http.calls))

    async def test_changed_history_blocks_audio(self):
        reply = await self.coach.reply("Olá")
        self.http.commit()
        self.http.status["session"]["transcript"][-1]["reply"] = "Resposta de outra sessão"
        with self.assertRaises(RuntimeError):
            await self.coach.claim_speech(reply)
        self.assertFalse(any("tts_ia" in url for url, _ in self.http.calls))

    async def test_reject_insecure_url_and_expired_credential(self):
        with self.assertRaises(ValueError):
            Coach(self.http, "http://crm.invalid", "anon", "member", ACCOUNT, AGENT)
        self.http.codes["office_access"] = 401
        with self.assertRaises(PermissionError):
            await self.coach.authorize()
        self.assertEqual(len(self.http.calls), 1)

    async def test_timeout_redacted_and_not_retried(self):
        self.http.responses["office_ai_live"] = TimeoutError("private content")
        with self.assertRaisesRegex(RuntimeError, "^Office request unconfirmed$"):
            await self.coach.reply("Olá")
        self.assertEqual(sum("office_ai_live" in url for url, _ in self.http.calls), 1)

    async def test_cancel_propagates(self):
        self.http.responses["office_ai_live"] = asyncio.CancelledError()
        with self.assertRaises(asyncio.CancelledError):
            await self.coach.reply("Olá")

    async def test_redirect_or_oversized_receipt_denied(self):
        for code, value in [(302, {}), (200, {"text": "x"*2**21})]:
            http = FakeOffice()
            coach = Coach(http, ORIGIN, "anon", "member", ACCOUNT, AGENT)
            http.codes["office_ai_live"] = code
            http.responses["office_ai_live"] = value
            with self.assertRaises(RuntimeError):
                await coach.reply("Olá")

    async def test_text_limits(self):
        for text in (" ", "a" * 1201):
            with self.assertRaises(ValueError):
                await self.coach.reply(text)
        self.assertEqual(self.http.calls, [])
        self.http.turn.update(reply="a" * 799 + "🚀")
        reply = await self.coach.reply("Oi")
        self.assertEqual(reply, self.http.turn["reply"])
        self.http.commit()
        self.assertEqual(await self.coach.claim_speech(reply), "a" * 799)


if __name__ == "__main__":
    unittest.main()
