import asyncio
import base64
import json
import os
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from aiohttp import web
from cryptography.exceptions import InvalidTag
from gateway import Gateway
from relay import Channel
from room import Room
from test_crm import ACCOUNT, AGENT, OTHER, FakeOffice


class RelayTests(unittest.IsolatedAsyncioTestCase):
    def test_authentication_direction_freshness_and_replay(self):
        channel = Channel(os.urandom(32).hex())
        other = Channel(os.urandom(32).hex())
        def create(offset):
            raw = json.dumps(dict(method="POST", auth="Bearer synthetic", target="",
                                  at=int(time.time()) + offset)).encode()
            iv = os.urandom(12)
            return base64.b64encode(iv + channel.aead.encrypt(iv, raw, b"office:request:v1")).decode()
        packet = create(0)
        nonce, body = channel.open(packet)
        self.assertEqual(body["method"], "POST")
        with self.assertRaises(InvalidTag):
            other.open(packet)
        for bad in (packet, create(-15), create(15)):
            with self.assertRaises(ValueError):
                channel.open(bad)
        with self.assertRaises(InvalidTag):
            channel.open(channel.seal(nonce, 204, None))

    async def test_busy_disabled_and_wrong_agent(self):
        gateway = Gateway(None, "testkey", "s"*36, "a"*36, "b"*32, ACCOUNT, AGENT, None)
        gateway.client = FakeOffice()
        gateway.run = AsyncMock()
        headers = {"X-Office-Key": gateway.password, "Authorization": "Bearer " + "x"*50}
        req = SimpleNamespace(headers=headers, method="POST")
        gateway.active["other"] = True
        for method in ["GET", "POST"]:
            req.method = method
            with self.assertRaises(web.HTTPTooManyRequests):
                await gateway.handle(req)
        gateway.active.clear()
        gateway.client.flags["enabled"] = False
        with self.assertRaises(web.HTTPForbidden):
            await gateway.handle(req)
        gateway.client.flags["enabled"] = True
        headers["X-Office-Agent"] = OTHER
        with self.assertRaises(web.HTTPForbidden):
            await gateway.handle(req)
        gateway.run.assert_not_called()

    async def test_drop_interrupted_video_and_degrade_on_failure(self):
        room = Room.__new__(Room)
        room.stop, room.generation, room.line_id = asyncio.Event(), 1, 2
        room.state, room.mode, room.video = "speaking", AsyncMock(), Mock()
        room.presenter = SimpleNamespace(frame=AsyncMock(return_value="frame"))
        await room.render(0, 2, None, 0)
        await room.render(1, 1, None, 0)
        room.video.capture_frame.assert_not_called()
        await room.render(1, 2, None, 0)
        room.video.capture_frame.assert_called_once_with("frame")
        room.presenter.frame.side_effect = TimeoutError
        await room.render(1, 2, None, 1)
        room.mode.assert_awaited_once()
        self.assertIsNone(room.presenter)
