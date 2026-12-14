"""Run one admission process behind the private TLS gateway for this pilot."""
import asyncio
import hmac
import hashlib
import logging
import os
import time

from aiohttp import ClientSession, ClientTimeout, DummyCookieJar, web
from livekit import api

from crm import Coach, _uuid
from desk import Desk
from mary import MARY, Mary
from pathlib import Path
from interpreter import Interpreter, verified
from private_rooms import Pastor, Reception
from cast import Cast, bind
from room import LIMIT, Room
from speech import load_model
from voice import Voice

URL = os.getenv("LIVEKIT_WEBSOCKET", "wss://rtc.billioncrm.com")
if URL not in ("wss://rtc.billioncrm.com", "wss://dublive-z754498t.livekit.cloud"):
    raise ValueError("LiveKit project not approved")
CRM = "https://yvoyqcxvzqqenvbmojur.supabase.co"
log = logging.getLogger("office")


class Gateway:
    def __init__(self, model, key, secret, password, anon, account, agent, voice):
        self.voice = voice
        self.local_model = None
        self.pilot = _uuid(account), _uuid(agent)
        if any(len(s.strip()) < n for s, n in [(key, 6), (secret, 32), (password, 32), (anon, 16)]):
            raise ValueError("Missing server configuration")
        self.model, self.key, self.secret = model, key, secret
        self.password, self.anon = password, anon
        self.desks = set()
        self.adapters = {}
        self.cast = Cast()
        self.presenters = {}
        self.bindings = {}
        self.voices = {self.pilot[1]: "office_coach"}
        self.active = {}
        self.cooldown = {}
        self.health_until = 0
        self.health_lock = asyncio.Lock()
        self.slots = asyncio.Semaphore(4)

    async def lifecycle(self, app):
        async with ClientSession(timeout=ClientTimeout(total=18), cookie_jar=DummyCookieJar()) as client:
            self.client = client
            warm = None
            if MARY in self.adapters:
                path = Path(__file__).resolve().parent.parent / "mary-q4.gguf"
                try:
                    if path.is_file() and not path.is_symlink() and await asyncio.to_thread(verified, path):
                        self.local_model = path
                        log.info("mary local interpreter verified")
                except OSError:
                    log.warning("mary interpreter file unavailable")
                warm = asyncio.create_task(self.warm_mary())
            if MARY in self.presenters:
                self.cast.get(MARY,self.presenters[MARY])
            self.service = api.LiveKitAPI(URL, self.key, self.secret, timeout=ClientTimeout(total=5))
            try:
                yield
            finally:
                tasks = list(self.active.values())
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
                await self.service.aclose()
                self.cast.close()
                if warm:
                    warm.cancel()
                    await asyncio.gather(warm, return_exceptions=True)
                self.voice.close()

    async def warm_mary(self):
        try:
            await self.voice.warm()
            log.info("mary fixed voice assets ready")
        except Exception as exc:
            log.warning("mary voice preloading incomplete %s", type(exc).__name__)

    async def prepare_model(self, coach, engine):
        try:
            await engine.start(self.local_model)
            coach.interpreter = engine
            log.info("mary interpreter ready")
        except Exception as exc:
            log.warning("mary deterministic mode %s", type(exc).__name__)

    async def handle(self, request):
        if not hmac.compare_digest(request.headers.get("X-Office-Key", "").encode(), self.password.encode()):
            raise web.HTTPForbidden()
        target = request.headers.get("X-Office-Agent", "")
        if target and target not in self.desks and target not in self.adapters:
            raise web.HTTPForbidden()
        if request.method == "GET":
            if self.active:
                raise web.HTTPTooManyRequests()
            try:
                async with asyncio.timeout(2), self.health_lock:
                    if time.monotonic() >= self.health_until:
                        await self.service.room.list_rooms(api.ListRoomsRequest(names=["office-health"]))
                        self.health_until = time.monotonic() + 12
            except Exception:
                raise web.HTTPServiceUnavailable() from None
            mode = "avatar" if (target or self.pilot[1]) in self.presenters else "board"
            return web.Response(status=204, headers={"Cache-Control": "no-store", "X-Office-Mode": mode})
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer ") or not 40 < len(header) <= 6000:
            raise web.HTTPUnauthorized()
        if request.headers.get("X-Office-Demo") == "1":
            raise web.HTTPForbidden()
        if self.slots.locked():
            raise web.HTTPTooManyRequests()
        async with self.slots:
            try:
                coach = (self.adapters.get(target, Desk)(self.client, CRM, self.anon, header[7:], self.pilot[0], target)
                         if target else Coach(self.client, CRM, self.anon, header[7:], *self.pilot))
                async with asyncio.timeout(8):
                    actor = await coach.authorize()
                    await coach.preflight()
                now = time.monotonic()
                self.cooldown = {k: t for k, t in self.cooldown.items() if t > now}
                if actor in self.active or actor in self.cooldown or len(self.active) >= 1:
                    raise web.HTTPTooManyRequests()
                self.cooldown[actor] = now + 30
                ready = asyncio.get_running_loop().create_future()
                self.active[actor] = asyncio.create_task(self.run(actor, coach, ready))
                async with asyncio.timeout(10):
                    token = await ready
                return web.json_response({"url": URL, "token": token, "expiresIn": LIMIT},
                                         headers={"Cache-Control": "private, no-store"})
            except web.HTTPException:
                raise
            except PermissionError:
                raise web.HTTPForbidden() from None
            except Exception:
                raise web.HTTPServiceUnavailable() from None

    def presenter_for(self, coach):
        account, target = coach._allowed
        binding = self.bindings.get(target)
        if account != self.pilot[0] or not binding or not getattr(coach, "photo", None):
            return None
        if not hmac.compare_digest(hashlib.sha256(coach.photo.encode()).hexdigest(), binding):
            return None
        return self.presenters.get(target)

    async def attach(self, room, actor, coach, asset):
        target = coach._allowed[1]
        if self.cast.loading:
            await asyncio.shield(self.cast.loading)
        # A new session can start during preload or after a short, cancelled call.
        # Wait for that renderer to finish before loading this session's face.
        if not room.stop.is_set() and self.cast.key != target:
            self.cast.get(target, asset)
            if self.cast.loading:
                await asyncio.shield(self.cast.loading)
        if room.stop.is_set() or self.cast.key != target or not self.cast.current:
            return
        if await coach.authorize() != actor or self.presenter_for(coach) != asset:
            room.stop.set()
            return
        while not room.stop.is_set():
            if room.state == "listening":
                room.presenter = self.cast.current
                await room.mode()
                return
            await asyncio.sleep(.1)

    async def run(self, actor, coach, ready):
        room = engine = None
        started = time.monotonic()
        try:
            room = Room(URL, self.key, self.secret, coach, self.model, self.voice)
            target = coach._allowed[1]
            asset = self.presenter_for(coach)
            if asset:
                room.presenter = self.cast.get(target, asset)
            room.voice_id = self.voices.get(coach._allowed[1], "pf_dora")
            async with asyncio.timeout(10):
                token = await room.open(self.service)
            if ready.done():
                return
            if isinstance(coach, Mary) and self.local_model:
                engine = Interpreter()
                room.spawn(self.prepare_model(coach, engine))
            ready.set_result(token)
            async with asyncio.timeout(LIMIT):
                await asyncio.wait_for(room.joined.wait(), 25)
                if asset and not room.presenter:
                    room.spawn(self.attach(room, actor, coach, asset))
                while not room.stop.is_set():
                    try:
                        await asyncio.wait_for(room.stop.wait(), 10)
                    except TimeoutError:
                        if await coach.authorize() != actor or self.presenter_for(coach) != asset:
                            return
        except Exception as exc:
            log.warning("session terminated %s", type(exc).__name__)
        finally:
            if not ready.done():
                ready.set_exception(RuntimeError("unavailable"))
            try:
                if room:
                    await room.close(self.service)
                    log.info("session=%s total_s=%.2f spoken_s=%.2f turns=%d", room.name,
                             time.monotonic() - started, room.sent / 24000, room.turns)
            except Exception:
                log.error("room cleanup requires reconciliation")
            finally:
                try:
                    if engine:
                        await engine.close()
                    if isinstance(coach, (Pastor, Reception)):
                        await coach.finish()
                except Exception:
                    log.error("private cleanup requires reconciliation")
                finally:
                    self.active.pop(actor, None)

    def app(self):
        app = web.Application(client_max_size=1024)
        app.cleanup_ctx.append(self.lifecycle)
        app.router.add_get("/v1/office/room", self.handle, allow_head=False)
        app.router.add_post("/v1/office/room", self.handle)
        return app


if __name__ == "__main__":
    logging.basicConfig(level=logging.ERROR)
    log.setLevel(logging.INFO)
    logging.getLogger("livekit").setLevel(logging.CRITICAL)
    if os.getenv("OFFICE_RELAY") == "1":
        import fcntl
        lock = open(".office.lock", "a")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    gateway = Gateway(load_model(), *(os.environ[name] for name in (
        "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "OFFICE_GATEWAY_KEY", "SUPABASE_ANON_KEY", "OFFICE_ACCOUNT_ID", "OFFICE_COACH_ID")), voice=Voice(os.environ["KOKORO_DIR"]))
    gateway.desks = {_uuid(x) for x in os.getenv("OFFICE_DESK_IDS", "").split(",") if x}
    if os.getenv("MARY_ASSISTED") == "1":
        gateway.adapters[MARY] = Mary
        gateway.voices[MARY] = "mary"
    for role, adapter in (("pastor",Pastor),("reception",Reception)):
        if target := os.getenv("OFFICE_"+role.upper()+"_ID"):
            if target in gateway.desks or target in gateway.adapters or target == gateway.pilot[1]:
                raise ValueError("Conflicting identity")
            gateway.adapters[_uuid(target)] = adapter
            gateway.voices[target] = role
    if folder := os.getenv("OFFICE_PRESENTERS_DIR"):
        for target in [gateway.pilot[1], *gateway.desks, *gateway.adapters]:
            try:
                bind(gateway, folder, target)
            except (OSError, ValueError):
                log.warning("portrait unavailable")
    for target in os.getenv("OFFICE_MALE_IDS", "").split(","):
        if target in gateway.desks:
            gateway.voices[target] = "pm_alex"
    for role in ("manager","sdr","hr","cs"):
        if (target := os.getenv("OFFICE_"+role.upper()+"_ID")) in gateway.desks:
            gateway.voices[target] = role
    if os.getenv("OFFICE_RELAY") == "1":
        from relay import serve
        asyncio.run(serve(gateway, CRM))
    else:
        web.run_app(gateway.app(), host="127.0.0.1", port=17890, access_log=None)
