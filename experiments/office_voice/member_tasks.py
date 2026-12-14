"""Read-only Office task counts. No task text enters the presenter or its history."""

import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from crm import _uuid

_QUESTION = re.compile(
    r"(?:como est[ãa]o (?:as )?minhas tarefas|quantas tarefas (?:pendentes (?:eu )?tenho"
    r"|(?:eu )?tenho(?: em aberto| pendentes)?)|resumo das minhas tarefas|minhas tarefas)"
    r"(?:,? por favor)?[?.!]?"
)


def matches(text: str) -> bool:
    return isinstance(text, str) and _QUESTION.fullmatch(" ".join(text.lower().split())) is not None


def _time(value: object) -> datetime:
    if isinstance(value, str) and re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,6})?"
        r"(?:Z|[+-][0-9]{2}:[0-5][0-9])", value
    ):
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            pass
    raise RuntimeError("Invalid task timestamp")


def _receipt(result: dict, user: str, role: str, seq: int) -> dict:
    if not isinstance(result, dict):
        raise RuntimeError("Invalid task list")
    rows = result.get("tasks")
    if (type(result.get("schema_version")) is not int or result["schema_version"] != 1
            or result.get("scope") != "mine" or result.get("role") != role
            or not isinstance(rows, list) or len(rows) > 300):
        raise RuntimeError("Unconfirmed task list")
    now = _time(result.get("server_time"))
    if abs(datetime.now(UTC) - now) > timedelta(seconds=120):
        raise RuntimeError("Stale task list")
    seen = set()
    pending = overdue = 0
    for row in rows:
        if (not isinstance(row, dict) or not isinstance(row.get("assignee"), dict)
                or row["assignee"].get("id") != user):
            raise PermissionError("Unconfirmed task owner")
        task_id = _uuid(row.get("id"))
        if task_id in seen or row.get("status") not in ("todo", "doing", "done") or "due_at" not in row:
            raise RuntimeError("Invalid task row")
        seen.add(task_id)
        due = None if row["due_at"] is None else _time(row["due_at"])
        active = row["status"] != "done"
        late = active and due is not None and due < now
        if row.get("overdue") is not late:
            raise RuntimeError("Unconfirmed task deadline")
        pending += active
        overdue += late
    return dict(kind="tool_execution_receipt", action="my_tasks", status="success", seq=seq,
                pending=pending, overdue=overdue, capped=len(rows) == 300)


def _spoken(receipt: dict) -> str:
    pending, overdue = receipt["pending"], receipt["overdue"]
    prefix = "Nas 300 tarefas consultadas, encontrei " if receipt["capped"] else "Você tem "
    if not pending:
        return ("Nas 300 tarefas consultadas, não encontrei pendências." if receipt["capped"]
                else "Você não tem tarefas pendentes.")
    count = "uma tarefa pendente" if pending == 1 else f"{pending} tarefas pendentes"
    late = "Nenhuma está atrasada." if not overdue else (
        "Uma está atrasada." if overdue == 1 else f"{overdue} estão atrasadas."
    )
    return prefix + count + ". " + late


async def summary(coach, seq: int, check: Callable[[], None]) -> tuple[dict, str]:
    if type(seq) is not int or not 1 <= seq <= 8:
        raise ValueError("Invalid task turn")
    async with coach._busy:
        check()
        if getattr(coach, "_ended", False):
            raise RuntimeError("Session finished")
        if seq <= getattr(coach, "_last_task_seq", 0):
            raise RuntimeError("Repeated task turn")
        coach._last_task_seq = seq
        await coach._status()
        check()
        user, role = _uuid(coach.user_id), coach.member_role
        if role not in ("member", "manager", "admin"):
            raise PermissionError("Internal Office member required")
        result = await coach._json("/rest/v1/rpc/task_list", {"p_scope": "mine"})
        check()
        receipt = _receipt(result, user, role, seq)
        await coach._status()
        check()
        if (coach.user_id, coach.member_role) != (user, role):
            raise PermissionError("Office membership changed")
        return receipt, _spoken(receipt)
