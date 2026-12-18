import { consentFor, type LiaLanguage } from "./consent.ts";

export type Phase = "idle" | "mic" | "connecting" | "resume" | "live" | "ended" | "denied" | "busy" | "error";
interface Session {
  stream(input: MediaStream): Promise<MediaStream[]>;
  stopStreaming(): Promise<void>;
  getActiveSessionId?(): string | null | undefined;
  interruptPersona(): void;
}
type Factory = (token: string, disconnected: () => void) => Session;

async function loadClient(): Promise<Factory> {
  const { createClient, AnamEvent } = await import("@anam-ai/js-sdk");
  return (token, disconnected) => {
    const session = createClient(token, {
      api: { retry: { maxAttempts: 1 }, requestTimeoutMs: 8000 },
      metrics: { disableClientMetrics: true },
    });
    session.addListener(AnamEvent.CONNECTION_CLOSED, disconnected);
    return session;
  };
}

const stopTracks = (stream?: MediaStream) => stream?.getTracks().forEach(track => track.stop());

// Each click owns one lifetime. A late result may release its own resources only.
export function createCall(video: HTMLVideoElement, update: (phase: Phase) => void, load = loadClient) {
  const abort = new AbortController();
  let client: Session | undefined;
  let mic: MediaStream | undefined;
  let remote: MediaStream | undefined;
  let timeout: ReturnType<typeof setTimeout>;
  let started = false;
  let pending = false;
  let playing = false;
  let muted = false;
  const active = () => !abort.signal.aborted;

  function close(phase: Phase = "ended") {
    if (!active()) return;
    abort.abort();
    clearTimeout(timeout);
    stopTracks(mic);
    stopTracks(remote);
    if (remote && video.srcObject === remote) {
      video.pause();
      video.srcObject = null;
    }
    const closing = client;
    if (closing) {
      // SDK 4.31 can allocate a transport *after* stopStreaming during POST /engine/session.
      // Cover its single 8 s request even when stream() never delivers any tracks.
      if (pending && closing.getActiveSessionId && !closing.getActiveSessionId()) {
        const until = performance.now() + 9000;
        const poll = setInterval(() => {
          const allocated = closing.getActiveSessionId?.();
          if (allocated || !pending || performance.now() >= until) clearInterval(poll);
          if (allocated) void closing.stopStreaming().catch(() => {});
        }, 100);
      }
      void closing.stopStreaming().catch(() => {});
    }
    update(phase);
  }
  function deadline(ms: number, phase: Phase) {
    clearTimeout(timeout);
    timeout = setTimeout(() => close(phase), ms);
  }
  async function play() {
    if (!active() || !remote || playing) return;
    try {
      await video.play();
      if (!active()) return;
      playing = true;
      deadline(120_000, "ended");
      mic?.getAudioTracks().forEach(track => { track.enabled = !muted; });
      update("live");
    } catch (error) {
      if (!active()) return;
      if ((error as Error)?.name === "NotAllowedError") update("resume");
      else close("error");
    }
  }
  async function start(language?: LiaLanguage) {
    if (started || !active()) return;
    started = true;
    update("mic");
    deadline(30_000, "denied");
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false,
      });
    } catch { close("denied"); return; }
    if (!active()) return stopTracks(mic);
    const input = mic.getAudioTracks()[0];
    if (!input || input.readyState !== "live") return close("denied");
    input.enabled = false;
    input.addEventListener("ended", () => close("denied"), { once: true, signal: abort.signal });
    update("connecting");
    deadline(30_000, "error");
    try {
      const factory = await load();
      if (!active()) return;
      const response = await fetch("/api/lia/session", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
        body: JSON.stringify(consentFor(crypto.randomUUID(), language)), signal: abort.signal,
        cache: "no-store", redirect: "error",
      });
      if (response.status !== 201) return close(response.status === 429 ? "busy" : "error");
      const { sessionToken } = await response.json();
      if (!active()) return;
      if (!sessionToken || typeof sessionToken !== "string") return close("error");
      client = factory(sessionToken, () => close(playing ? "ended" : "error"));
      pending = true;
      const streams = await client.stream(mic).finally(() => { pending = false; });
      if (!active()) {
        streams.forEach(stopTracks);
        void client.stopStreaming().catch(() => {});
        return;
      }
      const tracks = [...new Set(streams.flatMap(stream => stream.getTracks()))];
      remote = new MediaStream(tracks);
      if (!["audio", "video"].every(kind => tracks.some(t => t.kind === kind && t.readyState === "live"))) {
        return close("error");
      }
      for (const track of tracks) {
        track.addEventListener("ended", () => close(playing ? "ended" : "error"), { once: true, signal: abort.signal });
      }
      video.srcObject = remote;
      await play();
    } catch (error) {
      close((error as { statusCode?: number })?.statusCode === 429 ? "busy" : "error");
    }
  }
  return {
    start, close, play,
    mute(value: boolean) {
      muted = value;
      mic?.getAudioTracks().forEach(track => { track.enabled = active() && playing && !muted; });
    },
    interrupt() {
      if (active() && playing) {
        try { client?.interruptPersona(); } catch { close("error"); }
      }
    },
  };
}
