"""Use only the loopback server in smoke.py and synthetic voices."""
import asyncio
import base64
import json
import logging
import os
from livekit import rtc, api
import smoke
from mary import Mary, MARY
from presenter import Presenter
from room import Room
from voice import Voice
from interpreter import Interpreter, verified, Path
from consultation import speech
from speech import load_model


async def exercise(url,key,secret):
    assert url == 'ws://127.0.0.1:17880'
    agent=Mary(None,"https://crm.invalid","anon","fixture","00000000-0000-4000-8000-000000000001",MARY)
    voice=Voice(os.environ["KOKORO_DIR"])
    presenter=Presenter(os.environ["OFFICE_TEST_FACE"])
    room=Room(url,key,secret,agent,load_model(),voice)
    room.presenter,room.voice_id=presenter,"mary"
    peer=rtc.Room()
    service=api.LiveKitAPI(url,key,secret)
    mic=rtc.AudioSource(24000,1,queue_size_ms=80)
    heard=asyncio.Event()
    seen=asyncio.Event()
    queue=asyncio.Queue()
    tracks=[]
    async def watch(track):
        audio=track.kind==rtc.TrackKind.KIND_AUDIO
        stream=rtc.AudioStream(track) if audio else rtc.VideoStream(track)
        try:
            async for evt in stream:
                if audio and max(evt.frame.data)>600:
                    heard.set()
                if not audio and evt.frame.width>=320:
                    seen.set()
        finally:
            await stream.aclose()
    @peer.on("track_subscribed")
    def subscribed(track,publication,participant):
        tracks.append(asyncio.create_task(watch(track)))
    @peer.on("data_received")
    def receive(data):
        packet=json.loads(data.data)
        if packet.get("kind")=="mary":
            print("event",packet,flush=True)
        if packet.get("state")=="listening":
            queue.put_nowait(True)

    engine = None
    try:
        if os.environ.get("MARY_REPLAY") == "1":
            rest_a, rest_b = await presenter.rest(0), await presenter.rest(42)
            assert bytes(rest_a.data) != bytes(rest_b.data)
            path = Path(os.environ["BASE"]) / "mary-q4.gguf"
            assert verified(path)
            engine = Interpreter()
            await engine.start(path)
            agent.interpreter = engine
            for topic in ("hello", "discover", "compare", "review", "requested"):
                line = speech(topic, "pt")
                voice.prepared["pt", line] = await voice.speak(line, "mary")
        prompts=[voice.render(x,"manager") for x in ("Sim, eu concordo.", "Quero comparar os dois seguros.", "Eu quero falar com um agente.", "Sim, eu concordo.")]
        token=await room.open(service)
        if os.environ.get("MARY_BROWSER") == "1":
            child=await asyncio.create_subprocess_exec(
                "node","browser_smoke.cjs",stdin=asyncio.subprocess.PIPE)
            try:
                await child.communicate(json.dumps(dict(url=url,token=token,
                    prompts=[base64.b64encode(p).decode() for p in prompts])).encode())
                assert child.returncode == 0 and room.framed>10 and not room.seen
            finally:
                if child.returncode is None:
                    child.terminate()
                    await child.wait()
            return
        await peer.connect(url,token)
        await peer.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("fixture",mic),
                            rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
        await asyncio.wait_for(queue.get(),25)
        assert heard.is_set() and seen.is_set()
        for prompt in prompts:
            pcm=bytes(24000)+prompt+bytes(48000)
            for i in range(0,len(pcm)-959,960):
                await mic.capture_frame(rtc.AudioFrame(pcm[i:i+960],24000,1,480))
            if agent.flow.stage=="closed" or prompt is prompts[-1]:
                await asyncio.wait_for(room.stop.wait(),20)
                break
            while not queue.empty(): queue.get_nowait()
            await asyncio.wait_for(queue.get(),23)
        print("local",agent.flow.packet(),room.turns,room.framed,room.sent//24000)
        assert agent.flow.outcome=="review" and room.framed>10
    finally:
        for t in tracks:t.cancel()
        await asyncio.gather(*tracks,return_exceptions=True)
        await peer.disconnect()
        await mic.aclose()
        await room.close(service)
        await service.aclose()
        if engine:
            await engine.close()
        presenter.close()
        voice.close()


if __name__=="__main__":
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("livekit").setLevel(logging.CRITICAL)
    smoke.exercise=exercise
    asyncio.run(smoke.run())
