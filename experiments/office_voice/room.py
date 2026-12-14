"""Single ephemeral media session. No camera inference or media persistence."""
import asyncio
from pronunciation import phrases
from mary import Mary
import member_tasks
import json
import logging
import secrets
import textwrap
import time
from datetime import timedelta

from PIL import Image, ImageDraw, ImageFont
from livekit import api, rtc

from speech import Speech, transcribe

LIMIT = 120
RATE = 24000
WIDTH, HEIGHT = 960, 540
log = logging.getLogger("office")


def grant(key, secret, name, identity, *, worker=False):
    permissions = api.VideoGrants(
        room_join=True, room=name, can_publish=True, can_subscribe=True,
        can_publish_sources=["microphone", "camera"], can_publish_data=worker,
        can_update_own_metadata=False, can_manage_agent_session=False,
    )
    return (api.AccessToken(key, secret).with_identity(identity)
            .with_grants(permissions).with_ttl(timedelta(seconds=30)).to_jwt())


def board(state, caption, camera):
    image = Image.new("RGBA", (WIDTH, HEIGHT), "#102749")
    draw = ImageDraw.Draw(image)
    def label(x, y, words, size, color="#ffffff"):
        draw.text((x, y), words, font=ImageFont.load_default(size=size), fill=color)
    draw.rounded_rectangle((50, 46, 292, 96), 24, fill="#214678")
    label(74, 60, "BILLION   /   IA", 20)
    label(54, 158, {"listening": "Estou ouvindo", "thinking": "Preparando a resposta",
                     "speaking": "Vamos conversar", "error": "Conversa interrompida"}[state], 43)
    for i, line in enumerate(textwrap.wrap(caption, width=46)[:4]):
        label(56, 238 + i * 39, line, 32, "#d7e9ff")
    draw.line((55, 442, 902, 442), fill="#446589", width=2)
    label(55, 468, "Billion Insurance Group", 23, "#aacfff")
    label(610, 468, "Vídeo recebido" if camera else "Conversa por voz", 23, "#aacfff")
    return rtc.VideoFrame(WIDTH, HEIGHT, rtc.VideoBufferType.RGBA, image.tobytes())


class Room:
    presenter = None
    framed = 0
    rendering = None
    line_id = 0
    def __init__(self, url, key, secret, coach, model, voice):
        self.voice = voice
        self.url, self.key, self.secret = url, key, secret
        self.coach, self.model = coach, model
        self.name = "office-" + secrets.token_hex(16)
        self.member = secrets.token_hex(16)
        self.rtc = rtc.Room()
        self.stop = asyncio.Event()
        self.joined = asyncio.Event()
        self.audio = rtc.AudioSource(RATE, 1, queue_size_ms=80)
        self.video = rtc.VideoSource(WIDTH, HEIGHT)
        self.tasks = set()
        self.generation = 0
        self.response = None
        self.camera = False
        self.inputs = {}
        self.state = "listening"
        self.caption = "Como posso ajudar?"
        self.sent = 0
        self.seen = 0
        self.turns = 0
        self.serial = asyncio.Lock()

    def spawn(self, coroutine):
        task = asyncio.create_task(coroutine)
        self.tasks.add(task)
        def done(t):
            self.tasks.discard(t)
            if not t.cancelled() and t.exception():
                log.warning("session=%s stage=%s failure=%s", self.name,
                            coroutine.__name__, type(t.exception()).__name__)
                self.stop.set()
        task.add_done_callback(done)
        return task

    async def open(self, service):
        await service.room.create_room(api.CreateRoomRequest(
            name=self.name, empty_timeout=30, departure_timeout=5, max_participants=2))
        @self.rtc.on("participant_connected")
        def participant(p):
            (self.joined if p.identity == self.member else self.stop).set()
        @self.rtc.on("participant_disconnected")
        def left(p):
            self.stop.set()
        @self.rtc.on("disconnected")
        def disconnected(*args):
            self.stop.set()
        @self.rtc.on("track_subscribed")
        def incoming(track, publication, p):
            if self.stop.is_set():
                return
            if p.identity != self.member or track.kind in self.inputs:
                self.stop.set()
                return
            self.inputs[track.kind] = track.sid
            if track.kind == rtc.TrackKind.KIND_AUDIO:
                self.spawn(self.listen(track))
            else:
                self.spawn(self.consume_camera(track))
        @self.rtc.on("track_unsubscribed")
        def removed(track, publication, p):
            if self.inputs.get(track.kind) == track.sid:
                self.inputs.pop(track.kind)
                if track.kind == rtc.TrackKind.KIND_AUDIO:
                    self.stop.set()
                    self.interrupt()
        await self.rtc.connect(self.url, grant(self.key, self.secret, self.name, "coach", worker=True))
        local = self.rtc.local_participant
        await local.publish_track(rtc.LocalAudioTrack.create_audio_track("voice", self.audio),
                                  rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
        await local.publish_track(rtc.LocalVideoTrack.create_video_track("board", self.video),
                                  rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_CAMERA, simulcast=False))
        self.spawn(self.paint())
        return grant(self.key, self.secret, self.name, self.member)

    async def mode(self):
        await self.rtc.local_participant.publish_data(
            json.dumps({"kind": "presenter", "mode": "avatar" if self.presenter else "board"}), reliable=True)

    async def paint(self):
        prev = frame = None
        motion = isinstance(self.coach, Mary)
        since = time.monotonic()
        while not self.stop.is_set():
            if self.presenter:
                if self.state == "listening" and motion:
                    actor, generation = self.presenter, self.generation
                    try:
                        frame = await actor.rest(int((time.monotonic() - since)*25))
                    except Exception:
                        motion = False
                        log.warning("mary still portrait while listening")
                        continue
                    if (actor is self.presenter and self.state == "listening"
                            and generation == self.generation and not self.stop.is_set()):
                        self.video.capture_frame(frame)
                elif self.state != "speaking":
                    self.video.capture_frame(self.presenter.idle)
                await asyncio.sleep(.04 if motion else .12)
                continue
            current = self.state, self.caption, self.camera
            if current != prev:
                frame = board(*current)
                prev = current
            self.video.capture_frame(frame)
            await asyncio.sleep(0.2)

    async def consume_camera(self, track):
        stream = rtc.VideoStream(track, capacity=1)
        try:
            async for event in stream:
                if self.stop.is_set() or self.inputs.get(track.kind) != track.sid:
                    return
                self.camera = True
                self.seen += 1
                del event
        finally:
            if self.inputs.get(track.kind) in (None, track.sid):
                self.camera = False
            await stream.aclose()

    async def status(self, state, caption=""):
        self.state, self.caption = state, caption
        await self.rtc.local_participant.publish_data(
            json.dumps({"kind": "state", "state": state}), reliable=True)

    def interrupt(self):
        self.generation += 1
        if self.response and not self.response.done():
            self.response.cancel()
        self.audio.clear_queue()

    async def listen(self, track):
        await self.mode()
        stream = rtc.AudioStream(track, capacity=50, sample_rate=16000, num_channels=1)
        vad = Speech(self.model)
        try:
            if isinstance(self.coach, Mary):
                self.response = self.spawn(self.respond(self.generation, None))
            async for event in stream:
                if isinstance(self.coach, Mary) and self.coach.flow.stage == "closed":
                    continue
                for chunk in await vad.feed(event.frame.data.tobytes()):
                    if self.stop.is_set():
                        return
                    if not chunk:
                        self.interrupt()
                        await self.status("listening", "Pode continuar.")
                    else:
                        self.interrupt()
                        self.response = self.spawn(self.respond(self.generation, chunk))
        finally:
            self.stop.set()
            await stream.aclose()
            await vad.close()

    async def render(self, generation, line_id, plan, index):
        try:
            frame = await self.presenter.frame(plan, index)
            if (generation == self.generation and line_id == self.line_id
                    and not self.stop.is_set() and self.state == "speaking"):
                self.video.capture_frame(frame)
                self.framed += 1
        except Exception:
            if generation == self.generation and not self.stop.is_set():
                self.presenter = None
                await self.mode()

    async def respond(self, generation, chunk):
        def check():
            if generation != self.generation or self.stop.is_set():
                raise asyncio.CancelledError
        start = time.monotonic()
        check()
        await self.status("thinking")
        opening = chunk is None and isinstance(self.coach, Mary)
        if opening:
            text = self.coach.greeting
        elif isinstance(self.coach, Mary):
            # Keep one language until a spoken switch, avoiding code-switches on product names.
            text = await transcribe(self.model, chunk, self.coach.flow.lang)
        else:
            text = await transcribe(self.model, chunk)
        check()
        recognized = time.monotonic()
        if not text.strip():
            await self.status("listening", "Pode repetir, por favor?")
            return
        async with self.serial:
            check()
            if self.turns >= (12 if isinstance(self.coach, Mary) else 8):
                self.stop.set()
                return
            if not opening:
                self.turns += 1
            if opening:
                answer = self.coach.greeting
            elif getattr(self.coach, "allow_tasks", True) is True and member_tasks.matches(text):
                receipt, answer = await member_tasks.summary(self.coach, self.turns, check)
                check()
                await self.rtc.local_participant.publish_data(json.dumps(receipt), reliable=True)
            else:
                # Complete a committed CRM write even if playback is interrupted.
                self.committing = turn = self.spawn(self.coach.reply(text, check))
                try:
                    answer = await asyncio.shield(turn)
                except asyncio.CancelledError:
                    await turn
                    raise
                check()
                answer = await self.coach.claim_speech(answer)
        if isinstance(self.coach, Mary):
            check()
            await self.rtc.local_participant.publish_data(json.dumps(self.coach.flow.packet()), reliable=True)
        replied = time.monotonic()
        check()
        first = True
        step = RATE // 50 * 2
        async def prepare(line):
            check()
            if isinstance(self.coach, Mary) and hasattr(self, "voice_id"):
                pcm = await self.voice.speak(line, "mary", self.coach.flow.lang)
            elif hasattr(self, "voice_id"):
                pcm = await self.voice.speak(line, self.voice_id)
            else:
                pcm = await self.voice.speak(line)
            check()
            return pcm

        lines = list(phrases(answer))
        if isinstance(self.coach, Mary) and self.coach.flow.goal:
            from consultation import BRIDGES, LANG
            lead = BRIDGES[self.coach.flow.goal][LANG.index(self.coach.flow.lang)]
            if answer.startswith(lead + " "):
                lines = [lead, *phrases(answer[len(lead):])]
        upcoming = None
        try:
            for pos, line in enumerate(lines):
                check()
                pcm = await upcoming if upcoming else await prepare(line)
                check()
                upcoming = None
                presenter = self.presenter
                if presenter:
                    try:
                        plan = await presenter.plan(pcm)
                    except Exception:
                        check()
                        self.presenter = None
                        await self.mode()
                    check()
                if first:
                    await self.status("speaking", line)
                if pos+1 < len(lines):
                    upcoming = asyncio.create_task(prepare(lines[pos+1]))
                    pause = .24 if line.endswith((".", "!", "?")) else .10
                    pcm += bytes(2 * round(RATE*pause))
                self.caption = line
                self.line_id += 1
                for i in range(0, len(pcm), step):
                    check()
                    if (presenter and self.presenter is presenter and i % (step*2 if isinstance(self.coach, Mary) else step*4) == 0
                            and (self.rendering is None or self.rendering.done())):
                        self.rendering = self.spawn(self.render(generation, self.line_id, plan, i//(step*2)))
                    part = pcm[i:i+step]
                    await self.audio.capture_frame(rtc.AudioFrame(part, RATE, 1, len(part)//2))
                    self.sent += len(part)//2
                    if first:
                        log.info("session=%s stt_ms=%d reply_ms=%d first_voice_ms=%d", self.name,
                                 1000*(recognized-start), 1000*(replied-recognized), 1000*(time.monotonic()-replied))
                        first = False
        finally:
            if upcoming is not None:
                upcoming.cancel()
                await asyncio.gather(upcoming, return_exceptions=True)
        await self.audio.wait_for_playout()
        check()
        if isinstance(self.coach, Mary):
            self.coach.delivered = True
        if isinstance(self.coach, Mary) and self.coach.flow.stage == "closed":
            self.stop.set()
            return
        await self.status("listening", "Pode falar.")

    async def close(self, service):
        self.stop.set()
        self.interrupt()
        pending = list(self.tasks)
        for task in pending:
            if task is not getattr(self, "committing", None):
                task.cancel()
        try:
            await self.rtc.disconnect()
            await asyncio.gather(*pending, return_exceptions=True)
        finally:
            await self.audio.aclose()
            await self.video.aclose()
            await service.room.delete_room(api.DeleteRoomRequest(room=self.name))
