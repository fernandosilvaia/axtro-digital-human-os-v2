"""Authenticated private Office rooms. No visitor routes, member tools or local transcript."""
import asyncio
import hashlib

from crm import Coach, _RPC, _TURN, _nonempty, _uuid
from desk import _OPEN


class _Private(Coach):
    allow_tasks = False
    photo = None

    def _bind_photo(self, value):
        photo = value if _nonempty(value) else None
        if self._member is not None and self.photo != photo:
            raise PermissionError("Office portrait changed")
        self.photo = photo
        return photo

    async def finish(self):
        # Close only the conversation opened by this adapter, even after a lost room.
        async with self._busy:
            self._ended, self._pending = True, None
            if not self._sid:
                return
            path, body = ((_RPC + "office_live_close", {"p_session": self._sid})
                          if self.kind == "pastor" else
                          (_TURN, {"action": "member_reception_close", "session_id": self._sid}))
            async with asyncio.timeout(6):
                receipt = await self._json(path, body)
            if receipt.get("ok") is not True:
                raise RuntimeError("Private session close unconfirmed")
            self._sid = None


class Pastor(_Private):
    kind = "pastor"
    zone = "prayer_room"
    max_text = 500
    max_reply = 3200
    modes = ("prayer",)

    def _picture(self, state, agent, profiles):
        # The pastor may have no physical seat. office_live_status pins the UUID,
        # while the map projection contains only the active pastor of this account.
        if profiles:
            agents = state.get("ai_map")
            descriptor = agents.get(self._allowed[1]) if isinstance(agents, dict) else None
            if len(profiles) != 1 or not isinstance(descriptor, dict) or descriptor.get("role") != "pastor":
                raise PermissionError("Pastor assignment changed")
            avatar = profiles[0]
        else:
            descriptor = avatar = state.get("pastor_map_avatar")
        if not isinstance(descriptor, dict) or descriptor.get("active") is not True:
            raise PermissionError("Pastor unavailable")
        return self._bind_photo(avatar.get("avatar_url"))

    async def _status(self):
        first = self._member is None
        status = await super()._status()
        if first and status["session"] is not None:
            # Never adopt, read out, or close a prayer started in a different tab.
            self._sid = None
            raise PermissionError("Private session already active")
        return status


class Reception(_Private):
    kind = "member_reception"
    required_flags = {**Coach.required_flags, "reception": "office_house_reception_ai_live"}

    async def _status(self):
        account, target = self._allowed
        access = await self._json(_RPC + "office_access", {})
        role = access.get("role")
        if (access.get("enabled") is not True or access.get("guest") is not False
                or access.get("account_id") != account or role not in ("member", "manager", "admin")):
            raise PermissionError("Internal member required")
        state, reception = await asyncio.gather(self._json(_RPC + "office_state", {}),
                                               self._json(_RPC + "office_reception", {}))
        user = _uuid(state.get("self_id"))
        members, agents = state.get("members"), state.get("ai_map")
        if (not isinstance(agents, dict) or not isinstance(members, list) or user == target
                or state.get("role") != role or state.get("plan_key") != "billion-v1"
                or state.get("schema_version") != 2 or reception.get("enabled") is not True):
            raise PermissionError("Reception unavailable")
        own = [m for m in members if isinstance(m, dict) and m.get("profile_id") == user]
        active = [key for key, value in agents.items() if isinstance(value, dict)
                  and value.get("role") == "reception" and value.get("active") is True]
        if len(own) != 1 or active != [target]:
            raise PermissionError("Reception assignment changed")
        person = own[0]
        x, y = person.get("x"), person.get("y")
        if (person.get("present") is not True or person.get("on_break") is not False
                or person.get("office_role") != role or person.get("status") != "available"
                or person.get("role") not in ("owner", "platform_admin", "manager", "agent", "sdr")
                or type(x) is not int or type(y) is not int or person.get("zone") not in _OPEN
                or max(abs(x-21), abs(y-17)) > 3):
            raise PermissionError("Approach reception to start")
        actor = hashlib.sha256(f"{account}:{user}".encode()).hexdigest()
        if self._member is not None and (self._member != actor or self.member_role != role):
            raise PermissionError("Office member changed")
        self._bind_photo(reception.get("avatar_url"))
        self._member, self.member_role, self.user_id = actor, role, user
        return reception

    async def reply(self, text, check=lambda: None):
        if self._busy.locked() or self._ended:
            raise RuntimeError("Reception unavailable")
        async with self._busy:
            self._pending = None
            if not _nonempty(text) or len(text.strip().encode("utf-16-le")) > 1200:
                raise ValueError("Invalid reception turn")
            await self._status()
            check()
            receipt = await self._json(_TURN, {"action": "member_reception_turn", "session_id": self._sid,
                                               "text": text.strip(), "language": "pt"})
            sid = _uuid(receipt.get("session_id"))
            answer, ended = receipt.get("reply"), receipt.get("ended")
            if (receipt.get("ok") is not True or self._sid not in (None, sid)
                    or not _nonempty(answer) or len(answer) > 1500 or type(ended) is not bool
                    or receipt.get("destination") not in (None, "kitchen", "sales_floor", "agents_hall")
                    or receipt.keys() != {"ok", "session_id", "reply", "destination", "ended"}):
                raise RuntimeError("Reception reply unconfirmed")
            self._sid, self._ended = None if ended else sid, ended
            self._pending = (answer, sid, 0, ended)
            return answer

    async def claim_speech(self, text):
        pending, self._pending = self._pending, None
        if not pending or pending[0] != text or self._busy.locked():
            raise RuntimeError("No new private reply")
        async with self._busy:
            await self._status()
            return text
