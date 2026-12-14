"""Offline two-party WebRTC check. Uses synthetic media, no CRM, no physical devices."""
import asyncio
import logging
import json
import os
from voice import Voice
import secrets
import subprocess
import tempfile
from pathlib import Path

from livekit import rtc, api
from room import Room, board
from speech import load_model


def fixture(*args):
    return subprocess.check_output(["ffmpeg", "-loglevel", "error", "-i", "-", *args, "-"],
        input=subprocess.check_output(["espeak-ng", "-v", "pt-br", "-s", "138", "--stdout",
                                       "Olá, eu quero aprender a vender seguro de vida."]))


class Stub:
    async def reply(self, text, check):
        check()
        assert "seguro" in text.lower() or "vida" in text.lower(), "unexpected transcript"
        return "Me conta, o cliente queria entender o Term Life ou o IUL?"

    async def claim_speech(self, answer):
        return answer


async def exercise(url, key, secret):
    model = load_model()
    service = api.LiveKitAPI(url, key, secret)
    voice = Voice(os.environ["KOKORO_DIR"])
    worker = Room(url, key, secret, Stub(), model, voice)
    if path := os.getenv("OFFICE_TEST_FACE"):
        from presenter import Presenter
        worker.presenter = Presenter(path)
        worker.voice_id = "office_coach"
    peer = rtc.Room()
    tracks = []
    mic = rtc.AudioSource(16000, 1, queue_size_ms=100)
    camera = rtc.VideoSource(960, 540)
    heard, seen = asyncio.Event(), asyncio.Event()

    async def watch(track):
        audio = track.kind == rtc.TrackKind.KIND_AUDIO
        stream = rtc.AudioStream(track) if audio else rtc.VideoStream(track)
        try:
            async for event in stream:
                if audio and max(event.frame.data) > 800:
                    heard.set()
                    return
                if not audio and event.frame.width >= 320:
                    seen.set()
                    return
        finally:
            await stream.aclose()

    @peer.on("track_subscribed")
    def subscribed(track, publication, participant):
        assert participant.identity == "coach"
        tracks.append(asyncio.create_task(watch(track)))

    try:
        token = await worker.open(service)
        if os.environ.get("CRM_DIR"):
            with tempfile.TemporaryDirectory() as fixtures:
                sound = Path(fixtures) / "speech.wav"
                sound.write_bytes(fixture("-af", "adelay=1600,apad=pad_dur=12", "-ar", "48000", "-ac", "1", "-f", "wav"))
                proc = await asyncio.create_subprocess_exec("node", "browser_smoke.cjs", stdin=asyncio.subprocess.PIPE)
                try:
                    await proc.communicate(json.dumps(dict(token=token, url=url, speech=str(sound))).encode())
                    assert proc.returncode == 0 and worker.seen and worker.sent
                    if path:
                        assert worker.presenter and worker.framed >= 5
                    print("PASS Chromium OfficeMediaSession", worker.framed)
                finally:
                    if proc.returncode is None:
                        proc.terminate()
                        await proc.wait()
            return
        await peer.connect(url, token)
        local = peer.local_participant
        await local.publish_track(rtc.LocalAudioTrack.create_audio_track("test", mic),
                                  rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
        await local.publish_track(rtc.LocalVideoTrack.create_video_track("test", camera),
                                  rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_CAMERA, simulcast=False))
        frame = board("listening", "Sinal de teste", False)
        pcm = bytes(32000) + fixture("-ar", "16000", "-ac", "1", "-f", "s16le") + bytes(40000)
        for i in range(0, len(pcm)-639, 640):
            if i % 6400 == 0:
                camera.capture_frame(frame)
            await mic.capture_frame(rtc.AudioFrame(pcm[i:i+640], 16000, 1, 320))
        await asyncio.wait_for(asyncio.gather(heard.wait(), seen.wait()), 20)
        assert worker.seen and worker.sent and worker.turns == 1
        print("PASS WebRTC audio/video both ways, Portuguese STT, board, reply fixture", worker.seen)
    finally:
        for task in tracks:
            task.cancel()
        await asyncio.gather(*tracks, return_exceptions=True)
        await peer.disconnect()
        await camera.aclose()
        await mic.aclose()
        await worker.close(service)
        await service.aclose()
        voice.close()


async def run():
    key, secret = secrets.token_hex(12), secrets.token_hex(32)
    with tempfile.TemporaryDirectory() as tmp:
        config = Path(tmp) / "local.yaml"
        config.write_text(f"""port: 17880
bind_addresses: ['127.0.0.1']
rtc:
  tcp_port: 17881
  udp_port: 17882
  node_ip: 127.0.0.1
  use_external_ip: false
  enable_loopback_candidate: true
  ips:
    includes: ['127.0.0.1/32']
keys:
  {key}: {secret}
""")
        config.chmod(0o600)
        proc = subprocess.Popen(["livekit-server", "--config", str(config)],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            await asyncio.sleep(1)
            if proc.poll() is not None:
                raise RuntimeError("local livekit startup failed")
            await asyncio.wait_for(exercise("ws://127.0.0.1:17880", key, secret), 150 if os.getenv("MARY_REPLAY") else 50)
        finally:
            proc.terminate()
            proc.wait(timeout=10)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("livekit").setLevel(logging.CRITICAL)
    asyncio.run(run())
