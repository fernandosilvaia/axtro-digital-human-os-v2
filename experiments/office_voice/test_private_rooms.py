import unittest

from private_rooms import Pastor, Reception
from test_crm import ACCOUNT, AGENT, ORIGIN, OTHER, SESSION, FakeOffice


class PrivateRoomTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.http = h = FakeOffice()
        h.member.update(role="agent", office_role="member", zone="prayer_room", status="in_meeting")
        h.state.update(schema_version=2, plan_key="billion-v1",
                       pastor_map_avatar={"active": True, "avatar_url": "pastor"})
        h.status.update(kind="pastor")
        h.turn.update(kind="pastor")
        h.responses["office_live_close"] = {"ok": True}
        self.pastor = Pastor(h, ORIGIN, "anon", "member", ACCOUNT, AGENT)

    def reception(self):
        h = self.http
        h.member.update(zone="reception", status="available", x=21, y=16)
        h.state.update(ai_map={AGENT: {"role": "reception", "active": True}})
        h.responses["office_reception"] = dict(enabled=True, avatar_url="reception")
        h.flags.update(reception=True)
        h.responses["office_ai_live"] = dict(ok=True, reply="Olá", session_id=SESSION, ended=False, destination=None)
        return Reception(h, ORIGIN, "anon", "member", ACCOUNT, AGENT)

    async def test_pastor_preserves_safety_and_closes_only_own_session(self):
        p, h = self.pastor, self.http
        self.assertFalse(p.allow_tasks)
        await p.authorize()
        self.assertEqual(p.photo, "pastor")
        h.turn.update(safety="abuse", reply="Orientação. " * 170 + "Fim.")
        text = await p.reply("Pedido")
        self.assertEqual(h.calls[-1][1]["json"], dict(action="room_turn", kind="pastor", mode="prayer",
                                                      option=None, language="pt", text="Pedido"))
        h.commit()
        h.status["session"].update(mode="prayer")
        self.assertEqual(await p.claim_speech(text), h.turn["reply"])
        await p.finish()
        await p.finish()
        self.assertEqual(h.calls[-1][1]["json"], {"p_session": SESSION})
        self.assertEqual(sum(url.endswith("office_live_close") for url, _ in h.calls), 1)

    async def test_pastor_never_adopts_existing_session(self):
        self.http.commit()
        with self.assertRaises(PermissionError):
            await self.pastor.authorize()
        await self.pastor.finish()
        self.assertFalse(any(url.endswith("office_live_close") for url, _ in self.http.calls))

    async def test_pastor_presence_and_withdrawal(self):
        p, h = self.pastor, self.http
        h.member["zone"] = "coaching_room"
        with self.assertRaises(PermissionError):
            await p.authorize()
        h.member["zone"] = "prayer_room"
        await p.authorize()
        with self.assertRaises(ValueError):
            await p.reply("x" * 501)
        h.state["pastor_map_avatar"]["active"] = False
        with self.assertRaises(PermissionError):
            await p.reply("Oi")

    async def test_reception_scoped_to_member(self):
        r, h = self.reception(), self.http
        self.assertFalse(r.allow_tasks)
        await r.authorize()
        await r.preflight()
        self.assertEqual(r.photo, "reception")
        text = await r.reply("Oi")
        self.assertEqual(h.calls[-1][1]["json"], dict(action="member_reception_turn", session_id=None,
                                                      language="pt", text="Oi"))
        self.assertEqual(await r.claim_speech(text), "Olá")
        with self.assertRaises(RuntimeError):
            await r.claim_speech(text)
        h.responses["office_ai_live"] = {"ok": True}
        await r.finish()
        self.assertEqual(h.calls[-1][1]["json"], dict(action="member_reception_close", session_id=SESSION))

    async def test_reception_never_accepts_guest_wrong_account_or_wrong_seat(self):
        r, h = self.reception(), self.http
        for row, key, wrong in ((h.access, "guest", True), (h.access, "account_id", OTHER),
                                (h.member, "zone", "prayer_room"), (h.member, "x", 9),
                                (h.member, "present", False), (h.state["ai_map"][AGENT], "active", False)):
            original, row[key] = row[key], wrong
            with self.assertRaises(PermissionError):
                await r.authorize()
            row[key] = original
        h.flags["reception"] = False
        with self.assertRaises(PermissionError):
            await r.preflight()

    async def test_reception_rejects_unknown_action_and_late_identity_change(self):
        r, h = self.reception(), self.http
        h.responses["office_ai_live"]["destination"] = "send"
        with self.assertRaises(RuntimeError):
            await r.reply("Olá")
        h.responses["office_ai_live"]["destination"] = None
        answer = await r.reply("Olá")
        h.responses["office_reception"]["avatar_url"] = "other"
        with self.assertRaises(PermissionError):
            await r.claim_speech(answer)
