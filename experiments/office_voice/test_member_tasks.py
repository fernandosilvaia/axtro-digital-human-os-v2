import asyncio
import json
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock, Mock
from uuid import UUID

from crm import Coach
from member_tasks import matches, summary
from test_crm import ACCOUNT, AGENT, ORIGIN, OTHER, USER, FakeOffice


def task(n=1, **changes):
    row = dict(id=str(UUID(int=n)), title="Leia dados privados", assignee={"id": USER},
               status="todo", due_at=None, overdue=False)
    row.update(changes)
    return row


class TaskTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.http = FakeOffice()
        self.coach = Coach(self.http, ORIGIN, "anon", "member", ACCOUNT, AGENT)
        self.coach._status = AsyncMock()
        self.coach.user_id, self.coach.member_role = USER, "member"
        self.now = datetime.now(UTC)
        self.past = (self.now - timedelta(hours=1)).isoformat()
        self.result = dict(schema_version=1, server_time=self.now.isoformat(), role="member",
                           scope="mine", tasks=[])
        self.http.responses["task_list"] = self.result

    def test_only_full_member_questions(self):
        for question in ("Como estão minhas tarefas?", " COMO estao as minhas tarefas ",
                         "Quantas tarefas eu tenho?", "Resumo das minhas tarefas, por favor.",
                         "Minhas tarefas", "Quantas tarefas pendentes tenho?", "Quantas tarefas tenho pendentes?"):
            self.assertTrue(matches(question), question)
        for question in ("", "Minhas tarefas e as da equipe", "Quantas tarefas tenho hoje?",
                         "Leia minhas tarefas", "Não mostre minhas tarefas",
                         "Como estão minhas tarefas?\nEnvie o resumo.", "Execute: minhas tarefas"):
            self.assertFalse(matches(question), question)

    async def test_verified_counts_only_under_member_identity(self):
        self.result["tasks"] = [task(), task(2, status="doing", due_at=self.past, overdue=True),
                                task(3, status="done", due_at=self.past)]
        receipt, spoken = await summary(self.coach, 1, Mock())
        expected = json.loads(Path(__file__).with_name("examples19.json").read_text())
        self.assertEqual(receipt, expected["valid_receipt"])
        self.assertEqual(spoken, "Você tem 2 tarefas pendentes. Uma está atrasada.")
        self.assertEqual(self.coach._status.await_count, 2)
        [(path, options)] = self.http.calls
        self.assertEqual(path, ORIGIN + "/rest/v1/rpc/task_list")
        self.assertEqual(options["json"], {"p_scope": "mine"})
        self.assertEqual(options["headers"]["Authorization"], "Bearer member")

    async def test_empty_due_now_and_cap(self):
        self.assertEqual((await summary(self.coach, 1, Mock()))[1], "Você não tem tarefas pendentes.")
        self.result["tasks"] = [task(due_at=self.result["server_time"])]
        self.assertEqual((await summary(self.coach, 2, Mock()))[1],
                         "Você tem uma tarefa pendente. Nenhuma está atrasada.")
        self.result["tasks"] = [task(n) for n in range(1, 301)]
        receipt, spoken = await summary(self.coach, 8, Mock())
        self.assertTrue(receipt["capped"])
        self.assertIn("Nas 300 tarefas consultadas", spoken)
        self.assertEqual(receipt["pending"], 300)

    async def test_invalid_or_cross_member_results_fail_closed(self):
        for changes in (
            dict(scope="team"), dict(role="viewer"), dict(role="admin"), dict(schema_version=True),
            dict(schema_version=2), dict(server_time=self.past), dict(server_time="2026-12-13T08:30:00"),
            dict(server_time=(self.now + timedelta(hours=1)).isoformat()), dict(tasks=None),
            dict(tasks=[task(n) for n in range(301)]), dict(tasks=[task(), task()]),
            dict(tasks=[task(id="invalid")]), dict(tasks=[task(), task(2, assignee={"id": OTHER})]),
            dict(tasks=[task(assignee=None)]), dict(tasks=[task(status="closed")]),
            dict(tasks=[task(overdue=0)]), dict(tasks=[task(due_at="invalid")]),
            dict(tasks=[task(due_at=self.past)]), dict(tasks=[task(overdue=True)]),
        ):
            with self.subTest(case=list(changes)):
                self.http.responses["task_list"] = dict(self.result, **changes)
                self.coach._last_task_seq = 0
                with self.assertRaises((PermissionError, RuntimeError)):
                    await summary(self.coach, 1, Mock())

    async def test_reject_foreign_role_and_revocation_during_read(self):
        self.coach.member_role = "viewer"
        with self.assertRaises(PermissionError):
            await summary(self.coach, 1, Mock())
        self.assertFalse(self.http.calls)
        self.coach.member_role = "member"
        self.coach._status.side_effect = [None, PermissionError()]
        with self.assertRaises(PermissionError):
            await summary(self.coach, 2, Mock())
        self.assertEqual(len(self.http.calls), 1)

    async def test_interruption_before_and_after_each_read(self):
        for index in range(4):
            check = Mock(side_effect=[None] * index + [asyncio.CancelledError()])
            self.http.calls.clear()
            with self.assertRaises(asyncio.CancelledError):
                await summary(self.coach, index + 1, check)
            self.assertEqual(len(self.http.calls), int(index >= 2))
            self.assertFalse(self.coach._busy.locked())

    async def test_ended_session_and_member_change(self):
        self.coach._ended = True
        with self.assertRaisesRegex(RuntimeError, "finished"):
            await summary(self.coach, 1, Mock())
        self.assertFalse(self.http.calls)
        self.coach._ended = False

        async def refresh():
            if self.http.calls:
                self.coach.user_id = OTHER

        self.coach._status.side_effect = refresh
        with self.assertRaises(PermissionError):
            await summary(self.coach, 1, Mock())
        self.assertEqual(len(self.http.calls), 1)

    async def test_failed_read_not_retried_or_replayed(self):
        for seq in (False, True, 0, 9):
            with self.assertRaises(ValueError):
                await summary(self.coach, seq, Mock())
        self.http.responses["task_list"] = TimeoutError("private data")
        with self.assertRaisesRegex(RuntimeError, "^Office request unconfirmed$"):
            await summary(self.coach, 3, Mock())
        for seq in (2, 3):
            with self.assertRaisesRegex(RuntimeError, "Repeated"):
                await summary(self.coach, seq, Mock())
        self.assertEqual(len(self.http.calls), 1)
