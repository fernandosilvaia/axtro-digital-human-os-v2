"""One local room. Speech, replies and pixels only cross the loopback socket."""
import argparse
import asyncio
import base64
import fcntl
import os
from contextlib import suppress
import json
from pathlib import Path
import secrets
import struct
import time
from typing import NamedTuple
import webbrowser

from aiohttp import web, WSMsgType

from brain import Brain
from media import Media, approved, LOCAL

HERE = Path(__file__).resolve().parent
SECONDS = 300
PUBLIC = {"index.html", "live.css", "live.js", "capture.js"}
CONSENT = {"type": "start", "version": 1, "consent": True}


class Profile(NamedTuple):
    port: int
    lock_name: str

    @property
    def host(self):
        return f"127.0.0.1:{self.port}"

    @property
    def origin(self):
        return "http://" + self.host


MAC = Profile(3188, ".room")
KOKORO = Profile(3189, ".room-kokoro")


def packet(raw, previous):
    obj = json.loads(raw)
    if not isinstance(obj, dict):
        raise ValueError()
    if obj == {"type": "end"}:
        return "end", previous, None
    g, kind = obj.get("g"), obj.get("type")
    if type(g) is not int or not previous < g <= 10000:
        raise ValueError()
    if kind == "cancel" and len(obj) == 2:
        return kind, g, None
    if len(obj) == 3 and kind == "text":
        text = obj.get("text")
        if isinstance(text, str) and 0 < len(text) <= 420 and text.isprintable() and text.strip():
            return kind, g, text.strip()
    if len(obj) == 3 and kind == "audio":
        value = obj.get("pcm")
        if isinstance(value, str) and len(value) <= 640000:
            pcm = base64.b64decode(value, validate=True)
            if 3200 <= len(pcm) <= 480000 and not len(pcm) % 2:
                return kind, g, pcm
    raise ValueError()


class Room:
    def __init__(self, ws, media, brain):
        self.ws, self.media, self.brain = ws, media, brain
        self.g, self.task = 0, None
        self.history = []
        self.id = secrets.token_hex(8)
        self.started = time.monotonic()
        self.spoken = 0

    async def emit(self, g, kind, text=None, index=0):
        if self.g != g or self.ws.closed:
            raise asyncio.CancelledError
        async with asyncio.timeout(1.5):
            if isinstance(kind, int):
                await self.ws.send_bytes(struct.pack("!BII", kind, g, index) + text)
            else:
                await self.ws.send_json({"type": kind, "g": g, "text": text})

    async def advance(self, kind, g, data):
        self.g = g
        if self.task is not None:
            self.task.cancel()
            with suppress(asyncio.CancelledError, ConnectionError, TimeoutError):
                await self.task
            self.task = None
        if kind in ("audio", "text"):
            self.task = asyncio.create_task(self.turn(kind, g, data))

    async def turn(self, kind, g, data):
        marks = {}
        began = time.monotonic()
        def mark(key):
            marks[key] = round((time.monotonic() - began) * 1000)
        try:
            async with asyncio.timeout(44):
                if kind == "audio":
                    if self.media.decoder is None:
                        raise RuntimeError()
                    data = await self.media.decoder(data)
                    if not data or len(data) > 420 or not data.isprintable():
                        await self.emit(g, "error", "Não consegui ouvir. Fale novamente ou escreva a pergunta.")
                        return
                    mark("heard_ms")
                    await self.emit(g, "heard", data)
                answer = await self.brain.reply(data, list(self.history))
                mark("text_ms")
                await self.emit(g, "reply", answer)
                if self.g != g:
                    return
                self.history = (self.history + [(data, answer)])[-4:]
                try:
                    pcm = await self.media.speak(answer)
                    if not 0 < len(pcm) <= 2160000 or len(pcm) % 2:
                        raise ValueError()
                except Exception:
                    mark("synthesis_failure_ms")
                    await self.emit(g, "status", "Voz indisponível. A resposta está na tela.")
                    await self.emit(g, "done")
                    return
                mark("synth_ms")
                await self.emit(g, 1, pcm)
            start = time.monotonic()
            mark("audio_ms")
            self.spoken += len(pcm) / 48000
            if self.media.video:
                try:
                    frames, first = await self.media.plan(pcm)
                    index = max(0, int((time.monotonic()-start-.065)*25))
                    while index < min(frames, (len(pcm)+1919)//1920):
                        await asyncio.sleep(max(0, start + index / 25 - time.monotonic()))
                        frame = first if not index else await self.media.frame(index)
                        if time.monotonic() - start - index / 25 < .19:
                            await self.emit(g, 2, frame, index)
                            if "frame_ms" not in marks:
                                mark("frame_ms")
                        index = max(index + 1, round((time.monotonic()-start) * 25))
                    if "frame_ms" not in marks:
                        raise TimeoutError()
                except Exception:
                    await self.emit(g, "status", "Movimento indisponível. A voz continua.")
            else:
                await self.emit(g, "status", "Vídeo indisponível. A voz continua com a imagem fixa.")
            await self.emit(g, "done")
        except asyncio.CancelledError:
            mark("cancel_ms")
            raise
        except Exception:
            with suppress(Exception):
                await self.emit(g, "error", "Não consegui concluir essa resposta. Tente uma pergunta mais curta.")
        finally:
            print(json.dumps({"room": self.id, "g": g, **marks}), flush=True)


def permitted(headers, access, profile=MAC):
    value = headers.get("Sec-WebSocket-Protocol", "")
    return (headers.get("Origin") == profile.origin and len(value) == 64 and value.isascii()
            and secrets.compare_digest(value, access))


def application(media, private, access, factory=Brain, *, profile=MAC):
    active = False
    portrait = None

    @web.middleware
    async def guard(request, handler):
        if (request.headers.get("Host") != profile.host or request.headers.get("Sec-Fetch-Site")
                not in (None, "same-origin", "none") or request.query_string):
            raise web.HTTPForbidden()
        return await handler(request)

    async def asset(request):
        name = request.match_info["file"] or "index.html"
        if name in PUBLIC:
            path = HERE / name
        elif portrait and name == portrait and request.headers.get("Sec-Fetch-Site") == "same-origin":
            path = media.face
        else:
            raise web.HTTPNotFound()
        return web.FileResponse(path, headers={
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin",
            "Permissions-Policy": "camera=(), microphone=(self)",
            "Content-Security-Policy": "default-src 'self'; connect-src 'self' ws://" + profile.host +
                                       "; object-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
        })

    async def live(request):
        nonlocal active, portrait
        if not permitted(request.headers, access, profile):
            raise web.HTTPForbidden()
        if active:
            raise web.HTTPConflict()
        ws = web.WebSocketResponse(protocols=(access,), max_msg_size=645000, compress=False, heartbeat=16, timeout=2)
        brain = factory()
        room = Room(ws, media, brain)
        ready_at = None
        active = True
        try:
            await ws.prepare(request)
            async with asyncio.timeout(SECONDS):
                consent = await ws.receive_json(timeout=8)
                if (consent != CONSENT or consent["consent"] is not True
                        or type(consent["version"]) is not int):
                    raise ValueError()
                print(json.dumps({"event":"disclosure_record", "room":room.id, "version":1,
                                  "consent":True, "at":int(time.time())}), flush=True)
                try:
                    await brain.start()
                except Exception:
                    await room.emit(0, "error", "Modelo local indisponível. Confira a instalação no Mac.")
                    return ws
                portrait = secrets.token_hex(20) + ".png"
                await ws.send_json({"type":"ready", "seconds":SECONDS, "mic":bool(media.decoder),
                                    "video":bool(media.video), "privatePortrait":private, "image":"/"+portrait})
                ready_at = time.monotonic()
                count = 0
                async for event in ws:
                    if event.type != WSMsgType.TEXT:
                        break
                    kind, g, data = packet(event.data, room.g)
                    if kind == "end":
                        break
                    if kind != "cancel":
                        count += 1
                    if count > 40 or g > 200:
                        raise ValueError()
                    await room.advance(kind, g, data)
        except (TimeoutError, ValueError, TypeError, ConnectionError, RecursionError):
            pass
        finally:
            connected = 0 if ready_at is None else time.monotonic() - ready_at
            portrait = None
            try:
                await room.advance("end", -1, None)
                room.history.clear()
                if ws.prepared and not ws.closed:
                    with suppress(Exception):
                        await ws.send_json({"type":"end"})
                        await ws.close()
                await brain.close()
                with suppress(Exception):
                    await asyncio.wait_for(media.clear(), 2)
            finally:
                active = False
                print(json.dumps({"room":room.id, "connected_s":round(connected,2),
                                  "total_s":round(time.monotonic()-room.started,2),
                                  "synthesized_s":round(room.spoken,2), "external_usd":0}), flush=True)
        return ws

    app = web.Application(middlewares=[guard], client_max_size=645000)
    app.router.add_get("/live", live)
    app.router.add_get("/{file:[a-z0-9.]*}", asset)
    return app


async def start(args, access):
    profile = KOKORO if args.kokoro else MAC
    private = not args.synthetic and (HERE.parents[3] / "artifacts/local/closer-pt/pri/portrait.png").exists()
    media = Media(approved(private), kokoro=args.kokoro)
    await media.start()
    if args.kokoro and (not media.voice or media.native):
        media.close()
        raise SystemExit("Voz Kokoro indisponível. Confira os modelos locais antes de abrir a sala.")
    app = application(media, private, access, profile=profile)
    async def close(_):
        media.close()
    app.on_cleanup.append(close)
    print("Lia · sala privada", profile.origin, "· reconhecimento", bool(media.decoder),
          "· voz", "macOS" if media.native else ("Kokoro" if media.voice else False),
          "· vídeo", bool(media.video), "· avatar autorizado", private, flush=True)
    if args.open:
        asyncio.get_running_loop().call_later(.5, webbrowser.open, profile.origin + "/#" + access)
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--kokoro", action="store_true")
    args = parser.parse_args()
    profile = KOKORO if args.kokoro else MAC
    # Reopening the launcher on the same Mac reuses this process. No URL is printed.
    with os.fdopen(os.open(LOCAL / profile.lock_name, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600), "r+") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            saved = lock.read(65)
            if args.open and len(saved) == 64 and all(ch in "0123456789abcdef" for ch in saved):
                webbrowser.open(profile.origin + "/#" + saved)
            raise SystemExit("Sala já iniciada. Para mudar o perfil, encerre o servidor anterior.")
        access = secrets.token_hex(32)
        lock.truncate(0)
        lock.write(access)
        lock.flush()
        try:
            web.run_app(start(args, access), host="127.0.0.1", port=profile.port, access_log=None, shutdown_timeout=4)
        finally:
            lock.truncate(0)
