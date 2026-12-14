"""One Office desk per room. Only the member JWT can request a turn."""

import hashlib
from collections.abc import Callable
from datetime import datetime
from zoneinfo import ZoneInfo

import aiohttp

from crm import Coach, _RPC, _TURN, _uuid

# Billion CRM floorPlan.ts, billion-v1. The target is the assigned chair,
# never the position of a visiting avatar. coach-1 belongs to a different room.
_SEATS = {
    "mkt-1": (17, 2), "mkt-2": (12, 3), "mkt-3": (13, 3), "mkt-4": (14, 3),
    "hr-1": (44, 2), "hr-2": (44, 4), "exec-1": (32, 3), "exec-2": (38, 3),
    "it-1": (2, 4), "it-2": (5, 4), "it-3": (8, 4),
    "lead-1": (18, 11), "case-1": (22, 11), "cs-1": (26, 11),
    **{f"hall-{row * 10 + col}": (x, y) for row, y in enumerate((12, 15, 18))
       for col, x in enumerate((2, 3, 4, 5, 6, 8, 9, 10, 11, 12), 1)},
    **{f"agent-{row * 8 + col}": (x, y) for row, y in enumerate((13, 17))
       for col, x in enumerate((31, 32, 33, 34, 36, 37, 38, 39), 1)},
}
_OPEN = ("it_support", "marketing", "sales_floor", "case_manager", "customer_success",
         "manager", "reception", "agents_hall", "hr", "kitchen", "corridor", "event_hall", "event_foyer")
_ROOM = {"exec-1": "executive_1", "exec-2": "executive_2"}


def _within_reach(person: dict, seat: object) -> bool:
    x, y = person.get("x"), person.get("y")
    if (not isinstance(seat, str) or seat not in _SEATS or type(x) is not int or type(y) is not int
            or not (0 < x < 112 and 0 < y < 22)):
        return False
    sx, sy = _SEATS[seat]
    if max(abs(x - sx), abs(y - sy)) > 2:
        return False
    # Office derives both zone and status from server-side map coordinates.
    if seat in _ROOM:
        return person.get("zone") == _ROOM[seat] and person.get("status") == "in_meeting"
    return person.get("zone") in _OPEN and person.get("status") == "available"


def _open(instant: object) -> bool:
    if not isinstance(instant, str):
        return False
    try:
        now = datetime.fromisoformat(instant)
        return now.tzinfo is not None and 9 <= now.astimezone(ZoneInfo("America/New_York")).hour < 23
    except (ValueError, OverflowError):
        return False


def _valid_text(value: object, limit: int) -> bool:
    try:
        return isinstance(value, str) and bool(value.strip()) and len(value.encode("utf-16-le")) <= limit * 2
    except UnicodeError:
        return False


class Desk(Coach):
    def __init__(self, session: aiohttp.ClientSession, url: str, anon_key: str, token: str, account: str, agent: str):
        super().__init__(session, url, anon_key, token, account, agent)
        self._history: list[dict[str, str]] = []
        self._desk_pending: tuple[str, str, Callable] | None = None
        self._seat = None

    async def _status(self) -> dict:
        account, target = self._allowed
        access = await self._json(_RPC + "office_access", {})
        role = access.get("role")
        if (access.get("enabled") is not True or access.get("guest") is not False
                or role not in ("member", "manager", "admin") or access.get("account_id") != account):
            raise PermissionError("Internal Office member required")
        state = await self._json(_RPC + "office_state", {})
        user = _uuid(state.get("self_id"))
        roster, agents = state.get("members"), state.get("ai_map")
        if (state.get("role") != role or user == target or state.get("plan_key") != "billion-v1"
                or state.get("schema_version") != 2 or not _open(state.get("server_time"))
                or not isinstance(roster, list) or not isinstance(agents, dict)):
            raise PermissionError("Desk unavailable")
        agent = agents.get(target)
        own = [m for m in roster if isinstance(m, dict) and m.get("profile_id") == user]
        desks = [m for m in roster if isinstance(m, dict) and m.get("profile_id") == target]
        if (len(own) != 1 or len(desks) != 1 or not isinstance(agent, dict)
                or agent.get("active") is not True or agent.get("role") != "desk"):
            raise PermissionError("Desk assignment required")
        person, seat = own[0], desks[0].get("seat_key")
        if (person.get("present") is not True or person.get("on_break") is not False
                or person.get("office_role") != role
                or person.get("role") not in ("owner", "platform_admin", "manager", "agent", "sdr")
                or not _within_reach(person, seat)):
            raise PermissionError("Desk proximity required")
        member = hashlib.sha256(f"{account}:{user}".encode()).hexdigest()
        if self._member is not None and (self._member != member or self.member_role != role or self._seat != seat):
            raise PermissionError("Desk authorization changed")
        photo = desks[0].get("avatar_url")
        self.photo = photo if isinstance(photo, str) else None
        self.user_id, self.member_role = user, role
        self._member, self._seat = member, seat
        return agent

    async def reply(self, text: str, check=lambda: None) -> str:
        if self._busy.locked():
            raise RuntimeError("Desk busy")
        async with self._busy:
            self._desk_pending = None
            if not isinstance(text, str) or not _valid_text(text.strip(), 600):
                raise ValueError("Invalid desk turn")
            await self._status()
            check()
            receipt = await self._json(_TURN, {
                "action": "desk_turn", "agent_profile_id": self._allowed[1], "language": "pt",
                "text": text.strip(), "history": self._history,
            })
            check()
            answer, voice, ticket = receipt.get("reply"), receipt.get("voice"), receipt.get("audio_ticket")
            if (receipt.get("ok") is not True or not _valid_text(answer, 700)
                    or "voice" not in receipt or (voice is not None and not isinstance(voice, str))
                    or (ticket is not None and not _valid_text(ticket, 180))
                    or receipt.keys() - {"ok", "reply", "voice", "audio_ticket"}):
                raise RuntimeError("Desk reply unconfirmed")
            self._desk_pending = (text.strip(), answer.strip(), check)
            return answer.strip()

    async def claim_speech(self, text: str) -> str:
        pending, self._desk_pending = self._desk_pending, None
        if pending is None or pending[1] != text or self._busy.locked():
            raise RuntimeError("No new desk reply")
        async with self._busy:
            user, answer, check = pending
            await self._status()
            check()
            self._history = [*self._history[-2:], {"user": user, "reply": answer}]
            return answer
