"""Single workstation only. No CRM, sign-in, uploads to third parties or disk capture."""
import asyncio
import os
from pathlib import Path
import secrets
import sys
import time

from aiohttp import web
from script_pt import LINES, response
from intent import offline, select_topic

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
MEDIA = ROOT / "artifacts/local/closer-pt"
ORIGIN = "http://127.0.0.1:3187"
MAX_BYTES = 10 * 16000 * 2
FILES = {"index.html": HERE / "index.html", "lab.js": HERE / "lab.js",
         "capture.js": HERE / "capture.js", "lia.png": MEDIA / "lia.png",
         **{name + ext: MEDIA / (name + ext) for name in LINES for ext in [".wav", ".mp4"]}}


def application(decode, engine=None):
    active = None
    end = 0
    generation = 0
    busy = False

    @web.middleware
    async def local(request, handler):
        if (request.headers.get("Host") != ORIGIN.split("//")[1]
                or request.headers.get("Sec-Fetch-Site") not in ("same-origin", "none", None)
                or (request.method == "POST" and request.headers.get("Origin") != ORIGIN)):
            raise web.HTTPForbidden()
        result = await handler(request)
        result.headers.update({
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer", "Permissions-Policy": "camera=(), microphone=(self)",
            "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        })
        return result

    async def asset(request):
        name = request.match_info["name"] or "index.html"
        path = FILES.get(name)
        if path is None or not path.is_file() or path.is_symlink():
            raise web.HTTPNotFound()
        return web.FileResponse(path)

    def authorized(request):
        return (active is not None and time.monotonic() < end
                and secrets.compare_digest(request.cookies.get("lab", "").encode(), active.encode()))

    async def start(request):
        nonlocal active, end, generation
        if request.headers.get("X-Lab-Consent") != "synthetic-pt-v1" or request.can_read_body:
            raise web.HTTPBadRequest()
        if busy or (active is not None and time.monotonic() < end):
            raise web.HTTPConflict()
        active, end, generation = secrets.token_hex(24), time.monotonic() + 120, 0
        result = web.json_response({"lines": LINES, "mic": decode is not None, "seconds": 120})
        result.set_cookie("lab", active, max_age=120, httponly=True, samesite="Strict")
        return result

    async def close(request):
        nonlocal active
        if authorized(request):
            active = None
        return web.Response(status=204)

    async def hear(request):
        nonlocal busy, generation
        typed = request.path.startswith("/ask/")
        if not authorized(request) or (not typed and not decode):
            raise web.HTTPForbidden()
        if busy:
            raise web.HTTPConflict()
        seq = request.match_info["seq"]
        size = request.content_length
        if size is None or request.headers.get("Content-Encoding"):
            raise web.HTTPBadRequest()
        if typed:
            if request.content_type != "text/plain" or not 1 <= size <= 1120:
                raise web.HTTPBadRequest()
        elif (request.content_type != "application/octet-stream"
              or not 3200 <= size <= MAX_BYTES or size % 2):
            raise web.HTTPBadRequest()
        if (not seq.isascii() or not seq.isdigit() or len(seq) > 4
                or not generation < int(seq) <= 1000):
            raise web.HTTPBadRequest()
        generation = int(seq)
        busy = True
        try:
            async with asyncio.timeout(15):
                body = await request.read()
                if not authorized(request):
                    raise web.HTTPForbidden()
                if typed:
                    try:
                        line = body.decode("utf-8").strip()
                    except UnicodeDecodeError:
                        raise web.HTTPBadRequest() from None
                    if not line or len(line) > 280 or not line.isprintable():
                        raise web.HTTPBadRequest()
                else:
                    line = await decode(body)
                if not authorized(request):
                    raise web.HTTPForbidden()
                topic = await select_topic(line, engine)
                if not authorized(request):
                    raise web.HTTPForbidden()
                return web.json_response(response(generation, topic))
        except web.HTTPException:
            raise
        except Exception:
            raise web.HTTPServiceUnavailable() from None
        finally:
            busy = False

    app = web.Application(middlewares=[local], client_max_size=MAX_BYTES + 1)
    app.router.add_get("/{name:[a-z0-9.]*}", asset)
    app.router.add_post("/start", start)
    app.router.add_post("/close", close)
    app.router.add_post("/hear/{seq}", hear)
    app.router.add_post("/ask/{seq}", hear)
    return app


if __name__ == "__main__":
    os.environ["HF_HUB_OFFLINE"] = "1"
    sys.path.insert(0, str(ROOT / "experiments/office_voice"))
    try:
        from speech import load_model, transcribe
        model = load_model()
        decoder = lambda pcm: transcribe(model, pcm, "pt")
    except Exception:
        print("Reconhecimento local indisponível. Use as perguntas na tela.")
        decoder = None
    try:
        engine = offline(Path.home() / ".local/share/axtro-office/mary-q4.gguf")
    except Exception:
        engine = None
    print("Classificação local com regras" if engine is None else "Classificador local verificado")
    web.run_app(application(decoder, engine), host="127.0.0.1", port=3187, access_log=None)
