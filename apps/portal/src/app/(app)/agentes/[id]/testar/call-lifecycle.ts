"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DailyCall as DailyClient, DailyEventObjectAppMessage, DailyEventObjectParticipantLeft, DailyEventObjectTrack } from "@daily-co/daily-js";
import type { PrivateVideoAccess, PortalVideoStartEffect } from "@axtro/contracts-ts";
import { isTrustedTavusConversationUrl } from "@axtro/provider-tavus";
import type { VideoChannelConsent } from "@/lib/actions/video-conversation";
import { coverageNeedToolOutput, estimateCoverageNeed, type CoverageNeedEstimate } from "@/lib/insurance/coverage-need";
import { classifyToolCallName } from "@/lib/runtime/tool-call-names";
import { dispatchToolCall, type ToolCallMessage } from "./tool-call-dispatcher";

type DailyCall = {
  join(options: { url: string; token?: string }): Promise<unknown>;
  leave(): Promise<unknown>;
  destroy(): Promise<unknown>;
  participants: DailyClient["participants"];
  setLocalAudio(enabled: boolean): unknown;
  setLocalVideo(enabled: boolean): unknown;
  sendAppMessage(message: unknown, to?: string): unknown;
  on(event: string, handler: (event: never) => void): unknown;
};
type Phase = "idle" | "starting" | "live" | "ended" | "recovery";
type Slot = "remoteVideo" | "remoteAudio" | "localVideo" | "localAudio";
type StopResult = { stopped: boolean; error: string | null };
type StartResult = {
  privateAccess?: PrivateVideoAccess;
  url: string | null;
  conversationId: string | null;
  error: string | null;
  effect?: PortalVideoStartEffect;
  simulated?: boolean;
};
type Attempt = {
  epoch: number;
  commandId: string;
  conversationId: string | null;
  call: DailyCall | null;
  disposed: boolean;
  simulated: boolean;
  stopInFlight?: boolean;
  stopAccepted?: boolean;
  restored?: boolean;
  presenterSession?: string;
  seenTools?: Set<string>;
  businessPending?: boolean;
  tracks: Partial<Record<Slot, MediaStreamTrack>>;
};
// Never evict an id and accidentally authorize a late replay in the same call.
const MAX_TOOL_IDS = 64;
const TOOL_ID = /^[A-Za-z0-9_.:-]{1,200}$/;
const REMOTE_SESSION = /^[A-Za-z0-9_-]{1,128}$/;
const STORAGE_ERROR = "Não foi possível preservar a intenção desta chamada nesta aba. Permita o armazenamento da sessão e recarregue a página.";
const STOP_ERROR = "Não foi possível confirmar o encerramento agora. Tente novamente. Se persistir, solicite reconciliação ao suporte.";
const COMMAND_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Only a typed completion, never storage absence, releases another mounted owner.
const completionSubscribers = new Map<string, Set<(commandId: string) => void>>();
// A manual retry after remount can join an outstanding stop for this exact command.
const pendingStops = new Map<string, Promise<StopResult>>();
// Keep the acceptance only in this JS runtime until its owner clears storage.
const acceptedStops = new Map<string, string>();
const trackOwners = new WeakMap<MediaStreamTrack, DailyCall>();

function stopInput(track: MediaStreamTrack) {
  try { track.enabled = false; } catch { /* Still attempt stop. */ }
  try { track.stop(); } catch { /* Leave and destroy remain independent. */ }
}

function stopCapture(call: DailyCall, tracks: Attempt["tracks"]) {
  // Snapshot before muting. Daily may still own a persistent input when muted.
  const local = new Set([tracks.localAudio, tracks.localVideo]);
  try {
    const inputs = call.participants().local?.tracks;
    for (const input of [inputs?.audio, inputs?.video]) {
      local.add(input?.track);
      local.add(input?.persistentTrack);
    }
  } catch { /* A partially joined call may have only event tracks. */ }
  try { call.setLocalAudio(false); } catch { /* Still stop the tracks and leave. */ }
  try { call.setLocalVideo(false); } catch { /* Same for a missing camera. */ }
  for (const track of local) {
    if (track && (!trackOwners.has(track) || trackOwners.get(track) === call)) stopInput(track);
  }
}

// daily-js 0.91 keeps one global registry of call objects. destroy() awaits leave()
// and only then frees the entry, so while a previous teardown is pending (or its
// leave never settles) createCallObject() throws "Duplicate DailyIframe instances".
// That throw would land AFTER the paid start. The next start therefore waits, before
// any paid effect, for the previous teardown to settle, and refuses if it does not.
const TEARDOWN_WAIT_MS = 4_000;
let previousTeardown: Promise<unknown> = Promise.resolve();
// join() can hang (blocked network, stalled call machine) with the paid room already
// committed. Without a deadline the screen stays in "starting" with no way to stop it.
const JOIN_TIMEOUT_MS = 30_000;
function withDeadline<T>(operation: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("call join deadline exceeded")), milliseconds); });
  return Promise.race([operation, deadline]).finally(() => { if (timer !== undefined) clearTimeout(timer); });
}
const PREVIOUS_CALL_STILL_CLOSING = "A chamada anterior ainda está sendo encerrada neste navegador. Aguarde alguns segundos e tente de novo.";
async function previousCallReleased(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), TEARDOWN_WAIT_MS); });
  try {
    return await Promise.race([previousTeardown.then(() => true, () => true), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
function closedEffect(result: StartResult) {
  const effect = result.effect;
  if (effect?.schema_version !== "2.0.0" || Object.keys(effect).length !== 2) return null;
  return ["not_started", "possible", "committed"].includes(effect.remoteEffect) ? effect.remoteEffect : null;
}
function isProvenNotStarted(result: StartResult) { return closedEffect(result) === "not_started"; }

/** Argumentos de tool chegam como string JSON ou objeto; qualquer outra coisa vira objeto vazio. */
function parseToolArguments(value: unknown): unknown {
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return {}; }
  }
  return value ?? {};
}

/** ADR-047: the stored UUID is correlation only; server actions retain authority. */
export function callRecoveryKey(tenantId: string, agentId: string, mode: "video" | "presentation") {
  return `axtro:call:${encodeURIComponent(tenantId)}:${encodeURIComponent(agentId)}:${mode}`;
}

export function useCallLifecycle<T extends StartResult>({ tenantId, agentId, mode, consent, startAction, stopAction, acceptResult, pilotCommand, reconciledCommand, absentCommand, onSpeech }: {
  pilotCommand?: string | null | undefined;
  reconciledCommand?: string | undefined;
  absentCommand?: string | undefined;
  onSpeech?: (message: unknown) => void;
  tenantId: string;
  agentId: string;
  mode: "video" | "presentation";
  consent: VideoChannelConsent;
  startAction: (agentId: string, commandId: string, consent: VideoChannelConsent) => Promise<T>;
  stopAction: (agentId: string, commandId: string) => Promise<StopResult>;
  acceptResult?: (result: T) => boolean;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [providerStopConfirmed, setProviderStopConfirmed] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  // Última conta de cobertura pedida pela persona nesta chamada: aparece na tela.
  const [coverageEstimate, setCoverageEstimate] = useState<CoverageNeedEstimate | null>(null);
  const mounted = useRef(false);
  const epoch = useRef(0);
  const attemptRef = useRef<Attempt | null>(null);
  const elements = useRef<Partial<Record<Slot, HTMLMediaElement | null>>>({});
  const storageRef = useRef<Storage | null>(null);
  const key = callRecoveryKey(tenantId, agentId, mode);

  const current = useCallback((attempt: Attempt) => mounted.current && attemptRef.current === attempt && attempt.epoch === epoch.current, []);
  const currentCall = useCallback((attempt: Attempt, call: DailyCall) => current(attempt) && attempt.call === call && !attempt.disposed, [current]);
  const bind = useCallback((slot: Slot, element: HTMLMediaElement | null) => {
    const previous = elements.current[slot];
    if (previous && previous !== element) previous.srcObject = null;
    elements.current[slot] = element;
    const track = attemptRef.current?.tracks[slot];
    if (element) element.srcObject = track ? new MediaStream([track]) : null;
  }, []);
  const remoteVideoRef = useCallback((element: HTMLVideoElement | null) => bind("remoteVideo", element), [bind]);
  const remoteAudioRef = useCallback((element: HTMLAudioElement | null) => bind("remoteAudio", element), [bind]);
  const localVideoRef = useCallback((element: HTMLVideoElement | null) => bind("localVideo", element), [bind]);

  const dispose = useCallback((attempt: Attempt) => {
    if (attempt.disposed) return;
    attempt.disposed = true;
    const call = attempt.call;
    if (call) stopCapture(call, attempt.tracks);
    attempt.tracks = {};
    attempt.seenTools?.clear();
    if (attemptRef.current === attempt) {
      for (const element of Object.values(elements.current)) {
        if (!element) continue;
        try { element.srcObject = null; } catch { /* Continue disposing the other streams. */ }
      }
    }
    if (!call) return;
    // Both operations are attempted once, including when leave rejects or throws.
    // destroy() itself awaits leave() in daily-js, so the registry entry is only
    // freed once the pair settles: the next start waits on previousTeardown.
    const leaving = (async () => { try { await call.leave(); } catch { /* local cleanup remains best effort */ } })();
    const destroying = (async () => { try { await call.destroy(); } catch { /* remote recovery remains independent */ } })();
    previousTeardown = Promise.all([previousTeardown, leaving, destroying]);
  }, []);

  const clearCommand = useCallback((commandId: string) => {
    const storage = storageRef.current;
    if (!storage) throw new Error(STORAGE_ERROR);
    const storedCommand = storage.getItem(key);
    if (storedCommand !== null && storedCommand !== commandId) throw new Error(STORAGE_ERROR);
    if (storedCommand === commandId) {
      storage.removeItem(key);
      if (storage.getItem(key) !== null) throw new Error(STORAGE_ERROR);
    }
  }, [key]);

  const finishAcceptedStop = useCallback((attempt: Attempt) => {
    if (!current(attempt)) return;
    attempt.stopAccepted = true;
    setProviderStopConfirmed(true);
    setStopping(false);
    try {
      clearCommand(attempt.commandId);
    } catch {
      setError("Não foi possível limpar o registro nesta aba. Verifique o armazenamento do navegador e tente novamente.");
      return;
    }
    acceptedStops.delete(key);
    attemptRef.current = null;
    epoch.current += 1;
    setPhase("ended");
  }, [clearCommand, current, key]);

  useEffect(() => {
    mounted.current = true;
    epoch.current += 1;
    setStorageReady(false);
    setPhase("idle");
    setStopping(false);
    setError(null);
    setProviderStopConfirmed(false);
    setCoverageEstimate(null);
    try {
      if (!tenantId || !agentId) throw new Error(STORAGE_ERROR);
      const storage = window.sessionStorage;
      storageRef.current = storage;
      // Only retire the exact prior intent that the operator reconciled as absent.
      if (mode === "presentation" && pilotCommand && COMMAND_UUID.test(pilotCommand)
        && reconciledCommand && COMMAND_UUID.test(reconciledCommand) && reconciledCommand !== pilotCommand
        && storage.getItem(key) === reconciledCommand) {
        storage.removeItem(key);
      }
      if (mode === "presentation" && pilotCommand === null && absentCommand
        && COMMAND_UUID.test(absentCommand) && storage.getItem(key) === absentCommand) {
        storage.removeItem(key);
      }
      const commandId = storage.getItem(key);
      if (acceptedStops.get(key) !== commandId) acceptedStops.delete(key);
      if (commandId !== null) {
        if (!COMMAND_UUID.test(commandId)) throw new Error(STORAGE_ERROR);
        const restored: Attempt = { epoch: epoch.current, commandId, conversationId: null, call: null, disposed: false, simulated: false, restored: true, tracks: {} };
        attemptRef.current = restored;
        setPhase("recovery");
        if (acceptedStops.get(key) === commandId) {
          finishAcceptedStop(restored);
        } else {
          // Subscribe without dispatching. An explicit retry joins the same request.
          void pendingStops.get(`${key}:${commandId}`)?.then((result) => {
            if (!restored.stopInFlight && result.stopped === true && result.error === null) finishAcceptedStop(restored);
          }).catch(() => { /* Manual recovery remains available. */ });
        }
      }
      setStorageReady(true);
    } catch {
      storageRef.current = null;
      setStorageReady(false);
      setError(STORAGE_ERROR);
    }
    const releaseDeniedCommand = (commandId: string) => {
      const attempt = attemptRef.current;
      // Only restored recovery owners can consume a denial for an earlier attempt.
      if (!attempt?.restored || attempt.commandId !== commandId || attempt.call || !current(attempt)) return;
      dispose(attempt);
      attemptRef.current = null;
      epoch.current += 1;
      setStopping(false);
      setPhase("idle");
      setError("A tentativa anterior não iniciou uma sala. Você pode iniciar uma nova chamada.");
    };
    const listeners = completionSubscribers.get(key) ?? new Set<(commandId: string) => void>();
    listeners.add(releaseDeniedCommand);
    completionSubscribers.set(key, listeners);
    return () => {
      listeners.delete(releaseDeniedCommand);
      if (!listeners.size) completionSubscribers.delete(key);
      mounted.current = false;
      epoch.current += 1;
      const attempt = attemptRef.current;
      if (attempt) dispose(attempt);
      attemptRef.current = null;
      storageRef.current = null;
    };
  }, [agentId, current, dispose, finishAcceptedStop, key, mode, pilotCommand, reconciledCommand, absentCommand, tenantId]);

  const sendToolResult = useCallback((attempt: Attempt, call: DailyCall, toolCallId: string, output: string, status: string) => {
    if (!currentCall(attempt, call) || !attempt.conversationId || !attempt.presenterSession) return;
    try {
      call.sendAppMessage({ message_type: "conversation", event_type: "conversation.tool_result", conversation_id: attempt.conversationId,
        properties: { tool_call_id: toolCallId, output, status } }, attempt.presenterSession);
    } catch {
      if (currentCall(attempt, call)) setError("Não foi possível entregar a resposta da ação nesta chamada.");
    }
  }, [currentCall]);

  const handleTool = useCallback((attempt: Attempt, call: DailyCall, message: ToolCallMessage) => {
    if (!currentCall(attempt, call) || !attempt.conversationId) return;
    // Older provider envelopes omit the label; the captured Daily object and
    // command still identify the session. A supplied label must agree.
    if (message.conversation_id !== undefined && message.conversation_id !== attempt.conversationId) return;
    const toolCallId = message.properties?.tool_call_id;
    if (typeof toolCallId !== "string" || !TOOL_ID.test(toolCallId)) return;
    const category = classifyToolCallName(message.properties?.name ?? "");
    if (category === "unknown") return;
    const seen = attempt.seenTools ??= new Set<string>();
    if (seen.has(toolCallId)) return;
    if (seen.size >= MAX_TOOL_IDS) {
      setError("Limite de ações desta chamada atingido. Continue a conversa sem novas ações.");
      return;
    }
    seen.add(toolCallId);
    if (category === "scene") {
      sendToolResult(attempt, call, toolCallId, "Comando de cena recusado: não há manifesto, geração e recibo validados pelo servidor.", "error");
    } else if (category === "calculation") {
      // Roda aqui mesmo: determinístico, sem servidor, sem custo, sem guardar dado.
      const estimate = estimateCoverageNeed(parseToolArguments(message.properties?.arguments));
      if (estimate.outcome === "estimated") setCoverageEstimate(estimate);
      sendToolResult(attempt, call, toolCallId, coverageNeedToolOutput(estimate), estimate.outcome === "estimated" ? "success" : "error");
    } else if (category === "business_action") {
      // One outstanding request and no deferred payloads. A queued side effect
      // could otherwise execute after the client changes their mind or exits.
      if (attempt.businessPending) {
        sendToolResult(attempt, call, toolCallId, "Outra ação ainda está em andamento. Esta solicitação foi recusada.", "error");
        return;
      }
      attempt.businessPending = true;
      void (async () => {
        try {
          const result = await dispatchToolCall({ agentId, commandId: attempt.commandId, mode, message });
          if (result?.toolCallId !== toolCallId) throw new Error("Mismatched action result");
          sendToolResult(attempt, call, toolCallId, result.output, result.status);
        } catch {
          // Failure cannot become a success receipt, and cannot reach a later call.
          if (currentCall(attempt, call)) sendToolResult(attempt, call, toolCallId, "Não foi possível confirmar o resultado desta ação. Consulte o histórico antes de repetir.", "error");
        } finally {
          attempt.businessPending = false;
        }
      })();
    }
  }, [agentId, currentCall, mode, sendToolResult]);

  const start = useCallback(() => {
    if (!storageReady || !storageRef.current || attemptRef.current || phase !== "idle") return;
    if (pilotCommand !== undefined && (!pilotCommand || !COMMAND_UUID.test(pilotCommand))) return;
    const commandId = pilotCommand ?? crypto.randomUUID();
    try {
      const pendingCommand = storageRef.current.getItem(key);
      if (pendingCommand !== null) {
        if (!COMMAND_UUID.test(pendingCommand)) throw new Error(STORAGE_ERROR);
        attemptRef.current = {epoch: ++epoch.current, commandId: pendingCommand, conversationId: null, call: null, disposed: false, simulated: false, restored: true, tracks: {}};
        setPhase("recovery");
        setError("Há uma intenção pendente nesta aba. Confirme o pedido de encerramento antes de iniciar outra chamada.");
        return;
      }
      storageRef.current.setItem(key, commandId);
      if (storageRef.current.getItem(key) !== commandId) throw new Error(STORAGE_ERROR);
    } catch {
      setStorageReady(false);
      setError(STORAGE_ERROR);
      return;
    }
    const attempt: Attempt = { epoch: ++epoch.current, commandId, conversationId: null, call: null, disposed: false, simulated: false, tracks: {} };
    attemptRef.current = attempt;
    setError(null);
    setProviderStopConfirmed(false);
    setMuted(false);
    setCoverageEstimate(null);
    setPhase("starting");
    void (async () => {
      const forgetNotStartedCommand = () => {
        const storage = storageRef.current;
        if (storage) clearCommand(commandId);
        else {
          const recoveryStorage = window.sessionStorage;
          if (recoveryStorage.getItem(key) === commandId) recoveryStorage.removeItem(key);
        }
        for (const listener of completionSubscribers.get(key) ?? []) listener(commandId);
      };
      try {
        // Nothing paid has been dispatched yet, so every early exit may forget the intent.
        const released = await previousCallReleased();
        if (!released || !current(attempt)) {
          forgetNotStartedCommand();
          if (current(attempt)) {
            attemptRef.current = null;
            setError(released ? "A chamada não foi iniciada." : PREVIOUS_CALL_STILL_CLOSING);
            setPhase("idle");
          }
          return;
        }
        const result = await startAction(agentId, commandId, consent);
        // An explicit predispatch denial can be forgotten even after unmount.
        if (isProvenNotStarted(result)) forgetNotStartedCommand();
        if (!current(attempt)) return;
        if (!pilotCommand && result.simulated && isProvenNotStarted(result) && acceptResult?.(result)) {
          attempt.simulated = true;
          setPhase("live");
          return;
        }
        if (isProvenNotStarted(result)) {
          attemptRef.current = null;
          setError(result.error ?? "A chamada não foi iniciada.");
          setPhase("idle");
          return;
        }
        const ticket = result.privateAccess;
        const privateOK = ticket?.schema_version === "2.0.0" && ticket.conversationId === result.conversationId
          && ticket.url === result.url && /^https:\/\/tavus[.]daily[.]co\/[A-Za-z0-9_-]+$/.test(ticket.url)
          && typeof ticket.meetingToken === "string" && /^[A-Za-z0-9_.-]{16,8192}$/.test(ticket.meetingToken)
          && !ticket.url.includes(ticket.meetingToken);
        if ((pilotCommand ? !privateOK : ticket !== undefined) || result.simulated || closedEffect(result) !== "committed" || !result.url || !result.conversationId || !isTrustedTavusConversationUrl(result.url) || (acceptResult && !acceptResult(result))) {
          setError(result.error ?? "A sala não pôde ser aberta com segurança. A intenção foi preservada para encerramento ou reconciliação.");
          setPhase("recovery");
          return;
        }
        attempt.conversationId = result.conversationId;
        const DailyIframe = (await import("@daily-co/daily-js")).default;
        if (!current(attempt)) return;
        const call = DailyIframe.createCallObject() as unknown as DailyCall;
        // A muted track may become playable again. Once a different instance
        // takes its place, even a delayed start from the old one is stale.
        const generations = new WeakMap<MediaStreamTrack, number>();
        const latest = {audio: 0, video: 0};
        attempt.call = call;
        call.on("track-started", ((event: DailyEventObjectTrack) => {
          if (!event.track) return;
          if (!currentCall(attempt, call)) {
            const owner = trackOwners.get(event.track);
            if (attempt.disposed && attempt.call === call && event.participant?.local === true && (!owner || owner === call)) {
              stopInput(event.track);
            }
            return;
          }
          const { participant, track, type } = event;
          if (!participant || typeof participant.local !== "boolean" || track.readyState === "ended") return;
          if ((type !== "video" && type !== "audio") || type !== track.kind) return;
          if (!participant.local) {
            // Pin both media kinds to the first remote camera/mic source. This
            // is session continuity, not an identity assertion or tool grant.
            const session = participant.session_id;
            if (typeof session !== "string" || !REMOTE_SESSION.test(session)) return;
            attempt.presenterSession ??= session;
            if (attempt.presenterSession !== session) return;
            const generation = generations.get(track);
            if (generation === undefined) generations.set(track, ++latest[type]);
            else if (generation !== latest[type]) return;
          }
          const slot = type === "video" ? (participant.local ? "localVideo" : "remoteVideo")
            : (participant.local ? "localAudio" : "remoteAudio");
          if (attempt.tracks[slot] === track) return;
          trackOwners.set(track, call);
          attempt.tracks[slot] = track;
          if (slot !== "localAudio") bind(slot, elements.current[slot] ?? null);
        }) as never);
        call.on("track-stopped", ((event: DailyEventObjectTrack) => {
          if (!currentCall(attempt, call) || !event.track) return;
          if (event.participant?.local === false && event.participant.session_id !== attempt.presenterSession) return;
          for (const slot of Object.keys(attempt.tracks) as Slot[]) {
            // Daily can reuse a track id across replacements. The event points
            // at the exact MediaStreamTrack instance that stopped.
            if (attempt.tracks[slot] === event.track) {
              delete attempt.tracks[slot];
              bind(slot, elements.current[slot] ?? null);
            }
          }
        }) as never);
        call.on("app-message", ((event: DailyEventObjectAppMessage<ToolCallMessage>) => {
          if (!currentCall(attempt, call) || !attempt.presenterSession || event.fromId !== attempt.presenterSession) return;
          if (pilotCommand) { onSpeech?.(event.data); return; }
          const data = event.data;
          if (data?.message_type === "conversation" && data.event_type === "conversation.tool_call") handleTool(attempt, call, data);
        }) as never);
        const disconnect = () => {
          if (!currentCall(attempt, call)) return;
          dispose(attempt);
          setPhase("recovery");
          setError("A sala foi desconectada nesta tela. Confirme o pedido de encerramento para liberar uma nova chamada.");
        };
        call.on("participant-left", ((event: DailyEventObjectParticipantLeft) => {
          if (attempt.presenterSession && event.participant?.session_id === attempt.presenterSession) disconnect();
        }) as never);
        call.on("left-meeting", disconnect);
        await withDeadline(call.join({ url: result.url, ...(ticket ? {token: ticket.meetingToken} : {}) }), JOIN_TIMEOUT_MS);
        if (currentCall(attempt, call)) setPhase("live");
        else dispose(attempt);
      } catch {
        dispose(attempt);
        if (current(attempt)) {
          setError("Não foi possível entrar na sala. A intenção foi preservada para encerramento ou reconciliação.");
          setPhase("recovery");
        }
      }
    })();
  }, [acceptResult, pilotCommand, onSpeech, agentId, bind, clearCommand, consent, current, currentCall, dispose, handleTool, key, phase, startAction, storageReady]);

  const end = useCallback(async () => {
    const attempt = attemptRef.current;
    if (!attempt || !current(attempt) || attempt.stopInFlight) return;
    if (attempt.simulated) {
      dispose(attempt);
      attemptRef.current = null;
      setPhase("ended");
      return;
    }
    attempt.stopInFlight = true;
    // Local exit must not wait on the network or sessionStorage. Keep the
    // command owner alive for reconciliation, but reject further media/tools.
    dispose(attempt);
    setPhase("recovery");
    setStopping(true);
    setError(null);
    try {
      if (!attempt.stopAccepted) {
        const stopKey = `${key}:${attempt.commandId}`;
        let pending = pendingStops.get(stopKey);
        if (!pending) {
          const requestStop = async () => await stopAction(agentId, attempt.commandId);
          pending = requestStop().then((result) => {
            if (result.stopped === true && result.error === null) acceptedStops.set(key, attempt.commandId);
            return result;
          }).finally(() => { pendingStops.delete(stopKey); });
          pendingStops.set(stopKey, pending);
        }
        const result = await pending;
        if (!current(attempt)) return;
        if (!result.stopped) { setError(result.error ?? STOP_ERROR); return; }
        if (result.stopped !== true || result.error !== null) { setError(STOP_ERROR); return; }
      }
      finishAcceptedStop(attempt);
    } catch {
      if (current(attempt)) setError(STOP_ERROR);
    } finally {
      attempt.stopInFlight = false;
      if (current(attempt)) setStopping(false);
    }
  }, [agentId, current, dispose, finishAcceptedStop, key, stopAction]);

  const reset = useCallback(() => {
    if (attemptRef.current || !storageReady) return;
    setProviderStopConfirmed(false);
    setError(null);
    setPhase("idle");
  }, [storageReady]);
  const toggleMute = useCallback(() => {
    const attempt = attemptRef.current;
    if (!attempt?.call || !currentCall(attempt, attempt.call)) return;
    const next = !muted;
    try { attempt.call.setLocalAudio(!next); setMuted(next); } catch { setError("Não foi possível alterar o microfone agora."); }
  }, [currentCall, muted]);

  return { phase, error, muted, stopping, providerStopConfirmed, storageReady, start, end, reset, toggleMute, remoteVideoRef, remoteAudioRef, localVideoRef, coverageEstimate };
}
