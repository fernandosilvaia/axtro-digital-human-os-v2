"""Billion Office adapter. One instance per admitted room, using the member's JWT."""

import asyncio
import hashlib
import json
from urllib.parse import urlsplit
from uuid import UUID

import aiohttp

_RPC = "/rest/v1/rpc/"
_TURN = "/functions/v1/office_ai_live"


def _uuid(value: object) -> str:
    if isinstance(value, str):
        try:
            if str(UUID(value)) == value:
                return value
        except ValueError:
            pass
    raise PermissionError("Invalid Office identity")


def _nonempty(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _spoken(answer: str) -> str:
    # Keep speech bounded without splitting a surrogate pair.
    return answer.encode("utf-16-le")[:1600].decode("utf-16-le", errors="ignore").rstrip()


class Coach:
    kind = "coach"
    zone = "coaching_room"
    max_text = 1200
    max_reply = 1500
    modes = ("quick", "roleplay", "product")
    required_flags = {"enabled": "office_house_ai_live"}

    def _picture(self, state, agent, profiles):
        return profiles[0].get("avatar_url") if len(profiles) == 1 else None

    def __init__(self, session: aiohttp.ClientSession, url: str, anon_key: str, token: str, account: str, agent: str):
        self._allowed = (_uuid(account), _uuid(agent))
        self._sid = None
        self._ended = False
        base = urlsplit(url)
        if (base.scheme != "https" or not base.hostname or base.username is not None
                or base.path not in ("", "/") or base.query or base.fragment):
            raise ValueError("Expected a secure CRM origin")
        if not _nonempty(token) or not _nonempty(anon_key):
            raise PermissionError("Missing Office credentials")
        self._http = session
        self._url = url.rstrip("/")
        self._headers = {"apikey": anon_key, "Authorization": f"Bearer {token}"}
        self._member: str | None = None
        self._coach: str | None = None
        self._pending: tuple[str, str, int, bool] | None = None
        self._busy = asyncio.Lock()

    async def _post(self, path: str, body: dict) -> bytes:
        limit = 1024 * 1024
        timeout = 40 if path == _TURN else 5
        try:
            async with self._http.post(
                self._url + path, headers=self._headers, json=body,
                allow_redirects=False, timeout=aiohttp.ClientTimeout(total=timeout),
            ) as response:
                if response.status in (401, 403):
                    raise PermissionError("Office access denied")
                if response.status != 200 or response.content_type != "application/json":
                    raise RuntimeError("Office response unconfirmed")
                data = bytearray()
                async for chunk in response.content.iter_chunked(16384):
                    if len(data) + len(chunk) > limit:
                        raise RuntimeError("Office response too large")
                    data.extend(chunk)
                return bytes(data)
        except (aiohttp.ClientError, TimeoutError, ValueError):
            # Never surface request headers, provider response bodies or transcripts.
            raise RuntimeError("Office request unconfirmed") from None

    async def _json(self, path: str, body: dict) -> dict:
        try:
            value = json.loads(await self._post(path, body))
        except (ValueError, RecursionError):
            raise RuntimeError("Malformed Office response") from None
        if not isinstance(value, dict):
            raise RuntimeError("Invalid Office response")
        return value

    async def _status(self) -> dict:
        access = await self._json(_RPC + "office_access", {})
        role = access.get("role")
        if (access.get("enabled") is not True or access.get("guest") is not False
                or role not in ("member", "manager", "admin")):
            raise PermissionError("Internal Office member required")
        account = _uuid(access.get("account_id"))
        state, status = await asyncio.gather(
            self._json(_RPC + "office_state", {}),
            self._json(_RPC + "office_live_status", {"p_kind": self.kind}),
        )
        user = _uuid(state.get("self_id"))
        members = state.get("members")
        if state.get("role") != role or not isinstance(members, list):
            raise PermissionError("Office role unavailable")
        own = [m for m in members if isinstance(m, dict) and m.get("profile_id") == user]
        if (len(own) != 1 or own[0].get("present") is not True
                or own[0].get("zone") != self.zone or own[0].get("status") not in ("available", "in_meeting")
                or own[0].get("on_break") is not False):
            raise PermissionError("Coaching room presence required")
        agent = status.get("agent")
        if (status.get("kind") != self.kind or status.get("available") is not True
                or not isinstance(agent, dict) or not _nonempty(agent.get("name"))
                or "session" not in status):
            raise PermissionError("Coach unavailable")
        coach = _uuid(agent.get("profile_id"))
        if (account, coach) != self._allowed:
            raise PermissionError("Not admitted to pilot")
        limits = status.get("limits")
        self._exhausted = (not isinstance(limits, dict)
                           or type(limits.get("day_used")) is not int or type(limits.get("day_turns")) is not int
                           or not 0 <= limits["day_used"] < limits["day_turns"])
        profiles = [m for m in members if isinstance(m, dict) and m.get("profile_id") == coach]
        photo = self._picture(state, agent, profiles)
        self.photo = photo if _nonempty(photo) else None
        current = status["session"]
        sid = None if current is None else _uuid(current.get("id") if isinstance(current, dict) else None)
        if self._member is not None and sid != self._sid:
            raise RuntimeError("Coaching session changed")
        self._sid = sid
        member = hashlib.sha256(f"{account}:{user}".encode()).hexdigest()
        if self._member is not None and (member != self._member or coach != self._coach):
            raise PermissionError("Office identity changed")
        self.user_id, self.member_role = user, role
        self._member, self._coach = member, coach
        return status

    async def preflight(self):
        account = self._allowed[0]
        flags = ",".join(f"{alias}:settings->{name}" for alias, name in self.required_flags.items())
        url = (self._url + "/rest/v1/accounts?select=id,internal_team,is_lead_supply,"
               + flags + "&id=eq." + account + "&limit=1")
        async with self._http.get(url, headers=self._headers, allow_redirects=False,
                                  timeout=aiohttp.ClientTimeout(total=3)) as response:
            if response.status != 200 or response.content_type != "application/json":
                raise PermissionError("Office account unavailable")
            rows = await response.json()
        if (not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict)
                or rows[0].get("id") != account
                or not all(rows[0].get(key) is True for key in (*self.required_flags, "internal_team", "is_lead_supply"))):
            raise PermissionError("Office disabled")
        if getattr(self, "_exhausted", False):
            raise PermissionError("No coaching turns left")

    async def authorize(self) -> str:
        if not self._busy.locked():
            async with self._busy:
                await self._status()
        assert self._member is not None
        return self._member

    async def reply(self, text: str, check=lambda: None) -> str:
        if self._ended:
            raise RuntimeError("Session finished")
        if self._busy.locked():
            raise RuntimeError("Coach busy")
        async with self._busy:
            self._pending = None
            if not _nonempty(text) or len(text.strip().encode("utf-16-le")) > self.max_text * 2:
                raise ValueError("Invalid coaching turn")
            current = (await self._status())["session"]
            body = {"action": "room_turn", "kind": self.kind, "language": "pt", "text": text.strip()}
            previous = turns = 0
            if current is None:
                body.update(mode=self.modes[0], option=None)
            else:
                # Starting another session would silently close the member's open exercise.
                if not isinstance(current, dict) or current.get("mode") not in self.modes:
                    raise RuntimeError("Invalid coaching session")
                body["session_id"] = _uuid(current.get("id"))
                turns, history = current.get("turns"), current.get("transcript")
                if type(turns) is not int or not isinstance(history, list) or turns != len(history):
                    raise RuntimeError("Coaching turn pending")
                for entry in history:
                    seq = entry.get("seq") if isinstance(entry, dict) else None
                    if type(seq) is not int or seq <= previous:
                        raise RuntimeError("Invalid coaching history")
                    previous = seq

            check()
            receipt = await self._json(_TURN, body)
            sid = _uuid(receipt.get("session_id"))
            seq, answer, ended = receipt.get("seq"), receipt.get("reply"), receipt.get("ended")
            # Refunded turns leave sequence gaps, but do not increase the turn count.
            if (receipt.get("ok") is not True or receipt.get("kind") != self.kind
                    or sid != body.get("session_id", sid) or type(ended) is not bool
                    or type(seq) is not int or seq <= previous
                    or (current is None and seq != 1)
                    or type(receipt.get("turns")) is not int or receipt["turns"] != turns + 1
                    or not _nonempty(answer) or len(answer) > self.max_reply):
                raise RuntimeError("Coaching reply unconfirmed")
            answer = answer.strip()
            self._sid = None if ended else sid
            self._ended = ended
            self._pending = (answer, sid, seq, ended)
            return answer

    async def claim_speech(self, text: str) -> str:
        pending, self._pending = self._pending, None
        if pending is None or pending[0] != text or self._busy.locked():
            raise RuntimeError("No new coaching reply")
        async with self._busy:
            answer, sid, seq, ended = pending
            current = (await self._status())["session"]
            if ended:
                if current is not None:
                    raise RuntimeError("Coaching session changed")
            else:
                history = current.get("transcript") if isinstance(current, dict) else None
                if (not isinstance(history, list) or not history or current.get("id") != sid
                        or not isinstance(history[-1], dict) or history[-1].get("seq") != seq
                        or history[-1].get("reply") != answer):
                    raise RuntimeError("Coaching reply superseded")
            return answer if self.kind == "pastor" else _spoken(answer)
