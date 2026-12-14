"""Outbound-only admission over Realtime broadcast. No room data in cleartext."""
import asyncio
import base64
import hmac
import json
import logging
import os
import time
from types import SimpleNamespace

from aiohttp import web, WSMsgType
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

log = logging.getLogger("office")


class Channel:
    def __init__(self, password):
        key = bytes.fromhex(password)
        if len(key) != 32:
            raise ValueError("Invalid relay key")
        self.aead = AESGCM(key)
        self.topic = "realtime:office-" + hmac.digest(key, b"office:v1", "sha256").hex()
        self.seen = {}

    def open(self, packet):
        if not isinstance(packet, str) or len(packet) > 9000:
            raise ValueError
        raw = base64.b64decode(packet, validate=True)
        nonce = raw[:12]
        body = json.loads(self.aead.decrypt(nonce, raw[12:], b"office:request:v1"))
        now = time.time()
        self.seen = {n: end for n, end in self.seen.items() if end > now}
        if (type(body.get("at")) is not int or abs(now-body["at"]) > 12
                or nonce in self.seen or len(self.seen) >= 512
                or body.get("method") not in ("GET", "POST")
                or not isinstance(body.get("target"), str) or not isinstance(body.get("auth"), str)):
            raise ValueError
        self.seen[nonce] = now+26
        return nonce, body

    def seal(self, nonce, status, grant):
        iv = os.urandom(12)
        clear = json.dumps(dict(status=status, grant=grant)).encode()
        return base64.b64encode(iv+self.aead.encrypt(iv, clear, b"office:reply:v1"+nonce)).decode()


async def dispatch(ws, gateway, channel, nonce, body):
    request = SimpleNamespace(method=body["method"], headers={
        "X-Office-Demo": "1" if body.get("demo") is True else "0",
        "X-Office-Key": gateway.password, "Authorization": body["auth"], "X-Office-Agent": body["target"]})
    grant = None
    try:
        response = await gateway.handle(request)
        status = response.status
        if status == 204:
            grant = {"presenter": response.headers["X-Office-Mode"]}
        if status == 200:
            grant = json.loads(response.text)
    except web.HTTPException as exc:
        status = exc.status
    except Exception:
        status = 503
    await ws.send_json(dict(topic=channel.topic, event="broadcast", ref=None, payload={
        "type": "broadcast", "event": "answer", "payload": {"data": channel.seal(nonce, status, grant)}}))


async def receive(ws, channel, gateway, tasks):
    await ws.send_json(dict(topic=channel.topic, ref="1", event="phx_join", payload={
        "config": {"broadcast": {"self": False, "ack": False}, "presence": {"enabled": False},
                   "postgres_changes": [], "private": False}}))
    if (await ws.receive_json(timeout=8))["payload"]["status"] != "ok":
        raise RuntimeError("Join failed")
    log.info("relay ready")
    beat = time.monotonic()+18
    pending = None
    while True:
        if time.monotonic() >= beat:
            if pending:
                return
            pending = os.urandom(4).hex()
            await ws.send_json(dict(topic="phoenix", ref=pending, event="heartbeat", payload={}))
            beat = time.monotonic()+18
        try:
            msg = await ws.receive(timeout=max(.1, beat-time.monotonic()))
        except TimeoutError:
            continue
        if msg.type != WSMsgType.TEXT:
            return
        try:
            data = json.loads(msg.data)
            if data.get("event") in ("phx_close", "phx_error"):
                return
            if data.get("topic") == "phoenix" and data.get("ref") == pending:
                pending = None
            if data.get("topic") != channel.topic or data.get("event") != "broadcast":
                continue
            event = data["payload"]
            if event.get("event") != "ask" or len(tasks) >= 12:
                continue
            nonce, body = channel.open(event["payload"]["data"])
        except Exception:
            continue
        task = asyncio.create_task(dispatch(ws, gateway, channel, nonce, body))
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        task.add_done_callback(lambda t: None if t.cancelled() else t.exception())


async def serve(gateway, crm):
    from contextlib import asynccontextmanager
    from aiohttp import ClientWSTimeout
    channel = Channel(gateway.password)
    url = crm.replace("https://", "wss://") + "/realtime/v1/websocket"
    tasks = set()
    async with asynccontextmanager(gateway.lifecycle)(None):
        try:
            while True:
                try:
                    async with gateway.client.ws_connect(url, params={"apikey": gateway.anon, "vsn": "1.0.0"},
                            timeout=ClientWSTimeout(ws_close=3), max_msg_size=32768) as ws:
                        await receive(ws, channel, gateway, tasks)
                except Exception as exc:
                    log.warning("relay reconnect %s", type(exc).__name__)
                await asyncio.sleep(5)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            if gateway.demo:
                gateway.demo.close()
            for presenter in gateway.presenters.values():
                presenter.close()
