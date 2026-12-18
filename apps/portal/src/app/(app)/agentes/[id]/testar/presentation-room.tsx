"use client";

/**
 * Sala de apresentação ao vivo. Mensagens de tool do provider são tratadas
 * como não confiáveis no navegador: esta tela nunca altera o palco a partir
 * delas. Uma integração futura só poderá habilitar cena automática pelo
 * bridge ADR-038 (manifesto fechado, geração, fence e recibo durável).
 */

import { useCallback, useRef, useState } from "react";

import { followLifePresentation } from "@/lib/presentation/billion-life";
import type { Deck, DeckSlide, DeckSlideKind } from "@/lib/presentation/deck";
import { startPresentationConversation, stopPresentationConversation, type VideoChannelConsent } from "@/lib/actions/video-conversation";

import { CoverageEstimateCard } from "./coverage-estimate-card";
import { useCallLifecycle } from "./call-lifecycle";

const INITIAL_CONSENT: VideoChannelConsent = {
  disclosure: false,
  essentialProcessing: false,
  recording: false,
  transcription: false,
  behavioralAnalysis: false,
  visualAnalysis: false,
};

function allConsentConfirmed(consent: VideoChannelConsent): boolean {
  return Object.values(consent).every(Boolean);
}

// Id fixo e distinto do de video-call.tsx: as duas salas aparecem na mesma página.
const CONSENT_HINT_ID = "presentation-consent-hint";

/**
 * Ícones e cor de destaque por tipo de slide. Puramente decorativos/
 * metafóricos (bússola, colunas, balança), nunca um gráfico com trend
 * implícito, pra não parecer dado inventado (deck.ts: "zero dado inventado
 * também na tela"). SVG inline: sem asset externo pra hospedar/carregar.
 */
function SlideIcon({ kind, size = 22 }: { kind: DeckSlideKind; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (kind) {
    case "cover":
      return <svg {...common}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" /><path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z" /></svg>;
    case "agenda":
      return <svg {...common}><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1.4" fill="currentColor" stroke="none" /><circle cx="3.5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="3.5" cy="18" r="1.4" fill="currentColor" stroke="none" /></svg>;
    case "frame":
      return <svg {...common}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4.5-4.5" /></svg>;
    case "pillars":
      return <svg {...common}><path d="M4 21h16M6 21V10m4 11V10m4 11V10m4 11V10M3 10l9-6 9 6" /></svg>;
    case "proof":
      return <svg {...common}><path d="M12 3l7 3v6c0 4.6-3 8.2-7 9-4-.8-7-4.4-7-9V6l7-3z" /><path d="M9 12l2 2 4-4.2" /></svg>;
    case "investment":
      return <svg {...common}><path d="M12 3v18M7 7h10" /><path d="M4 7l3 6a3 3 0 006 0L10 7" /><path d="M14 7l3 6a3 3 0 006 0l-3-6" /></svg>;
    case "next":
      return <svg {...common}><rect x="3.5" y="5" width="17" height="15.5" rx="2.2" /><path d="M3.5 10h17M8 3v4M16 3v4" /><path d="M9 15.2l1.8 1.8L15.5 13" /></svg>;
    default:
      return null;
  }
}

const SLIDE_ACCENT: Record<DeckSlideKind, string> = {
  cover: "#8f7bff",
  agenda: "#7c93ff",
  frame: "#67a9ff",
  pillars: "#8f7bff",
  proof: "#5fd4a8",
  investment: "#ffc36b",
  next: "#5fd4a8",
};

function ProgressDots({ total, current }: { total: number; current: number }) {
  return (
    <div style={{ display: "flex", gap: 6 }} aria-hidden>
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          style={{
            width: index === current ? 16 : 6,
            height: 6,
            borderRadius: 3,
            background: index === current ? "var(--slide-dot, #c4bdff)" : "var(--slide-track, rgba(196,189,255,0.28))",
            transition: "width 220ms var(--ease, ease), background 220ms ease",
          }}
        />
      ))}
    </div>
  );
}

/** Conteúdo do slide varia por tipo: pilares viram cards em grade, prova vira selos, não apenas uma lista de texto repetida 7 vezes. */
function SlideBody({ slide, accent }: { slide: DeckSlide; accent: string }) {
  if (slide.kind === "pillars" && slide.bullets) {
    return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(156px, 100%), 1fr))", gap: 12, marginTop: 20 }}>
        {slide.bullets.map((bullet, index) => (
          <div
            key={bullet}
            style={{
              padding: "16px 14px",
              borderRadius: 12,
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(var(--slide-rgb, 143,123,255),0.22)",
            }}
          >
            <span
              style={{
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                width: 24, height: 24, borderRadius: "50%", fontSize: "0.72rem", fontWeight: 600,
                background: "rgba(var(--slide-rgb, 143,123,255),0.18)", color: "var(--slide-dot, #c4bdff)", marginBottom: 10,
              }}
            >
              {index + 1}
            </span>
            <p style={{ margin: 0, fontSize: "0.92rem", lineHeight: 1.4, color: "var(--slide-copy, rgba(233,230,255,0.92))" }}>{bullet}</p>
          </div>
        ))}
      </div>
    );
  }

  if (slide.kind === "proof" && slide.bullets) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 18 }}>
        {slide.bullets.map((bullet) => (
          <div key={bullet} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 999, background: "rgba(var(--slide-rgb, 95,212,168),0.1)", border: "1px solid rgba(var(--slide-rgb, 95,212,168),0.28)" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--slide-dot, #5fd4a8)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20 6L9 17l-5-5" /></svg>
            <span style={{ fontSize: "0.9rem", color: "var(--slide-copy, rgba(233,230,255,0.92))" }}>{bullet}</span>
          </div>
        ))}
      </div>
    );
  }

  if (slide.kind === "investment" && !slide.bullets?.length) {
    return (
      <div style={{ marginTop: 24, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
        <div style={{ width: 52, height: 52, borderRadius: "50%", background: "rgba(var(--slide-rgb, 255,195,107),0.12)", border: "1px solid rgba(var(--slide-rgb, 255,195,107),0.32)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--slide-dot, #ffc36b)" }}>
          <SlideIcon kind="investment" size={26} />
        </div>
      </div>
    );
  }

  if (!slide.bullets) return null;
  return (
    <ul style={{ margin: "18px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 10 }}>
      {slide.bullets.map((bullet, index) => (
        <li key={bullet} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: "1.0rem", color: "var(--slide-copy, rgba(233,230,255,0.92))" }}>
          <span
            aria-hidden
            style={{
              flexShrink: 0, marginTop: 2, width: 20, height: 20, borderRadius: "50%",
              background: `${accent}26`, color: accent, fontSize: "0.68rem", fontWeight: 700,
              display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            {index + 1}
          </span>
          {bullet}
        </li>
      ))}
    </ul>
  );
}

export function PresentationRoom({ tenantId, agentId, agentName, native, guided, pilotCommand, reconciledCommand, absentCommand, estimateLanguage = "portuguese" }: {
  native?: boolean;
  guided?: boolean;
  pilotCommand?: string | null | undefined;
  reconciledCommand?: string | undefined;
  absentCommand?: string | undefined;
  tenantId: string;
  agentId: string;
  agentName: string;
  /** Idioma da persona: a conta de cobertura aparece no idioma de quem está na chamada. */
  estimateLanguage?: "english" | "spanish" | "portuguese";
}) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [simulated, setSimulated] = useState(false);
  const [consent, setConsent] = useState<VideoChannelConsent>(INITIAL_CONSENT);
  const slideIndexRef = useRef(0);
  const deckRef = useRef<Deck | null>(null);
  const follow = useRef<ReturnType<typeof followLifePresentation> | null>(null);
  const manual = useRef(false);
  const [automatic, setAutomatic] = useState(true);
  const latest = useRef(0);
  const onSpeech = useCallback((event: unknown) => {
    const id = follow.current?.(event);
    if (!id) return;
    const index = deckRef.current?.slides.findIndex(item => item.id === id) ?? -1;
    if (index < 0) return;
    latest.current = index;
    if (!manual.current) {
      slideIndexRef.current = index;
      setSlideIndex(index);
    }
  }, []);
  const acceptResult = useCallback((result: Awaited<ReturnType<typeof startPresentationConversation>>) => {
    if (!result.deck) return false;
    if (pilotCommand && (!result.conversationId || result.deck.slides[0]?.id !== "life-open")) return false;
    follow.current = pilotCommand && result.conversationId ? followLifePresentation(result.conversationId) : null;
    manual.current = false;
    latest.current = 0;
    setAutomatic(true);
    deckRef.current = result.deck;
    setDeck(result.deck);
    slideIndexRef.current = 0;
    setSlideIndex(0);
    setSimulated(result.simulated === true);
    return true;
  }, [pilotCommand]);
  const { phase, error, muted, stopping, providerStopConfirmed, storageReady, start, end: leave, reset, toggleMute, remoteVideoRef, remoteAudioRef, localVideoRef, coverageEstimate } = useCallLifecycle({
    tenantId, agentId, mode: "presentation", consent, pilotCommand, reconciledCommand, absentCommand, onSpeech, startAction: startPresentationConversation, stopAction: stopPresentationConversation, acceptResult,
  });

  const goTo = useCallback((index: number, resume = false) => {
    manual.current = !resume;
    setAutomatic(resume);
    const currentDeck = deckRef.current;
    if (!currentDeck) return index;
    const clamped = Math.max(0, Math.min(currentDeck.slides.length - 1, index));
    slideIndexRef.current = clamped;
    setSlideIndex(clamped);
    return clamped;
  }, []);

  if (phase === "recovery") {
    return <section className="card" style={{ marginTop: 16 }}>
      <p role="status">{providerStopConfirmed
        ? "O fornecedor de vídeo confirmou o pedido de encerramento. Falta concluir a limpeza nesta aba."
        : stopping
          ? "Você saiu da tela da apresentação. Aguardando a confirmação do fornecedor. Se demorar, procure o suporte."
          : pilotCommand !== undefined
            ? "A abertura ou o encerramento ainda não foi confirmado. Não inicie outra chamada até a equipe verificar a tentativa."
            : "O encerramento da apresentação ainda não foi confirmado. Tente novamente antes de iniciar outra apresentação."}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="btn" onClick={leave} disabled={stopping}>
        {providerStopConfirmed ? "Tentar limpar registro local" : stopping ? "Confirmando encerramento…" : "Tentar encerrar apresentação pendente"}
      </button>
    </section>;
  }

  if (phase === "idle" && pilotCommand === null) {
    return <section className="card billion-result" role="status">
      {absentCommand ? <>
        <h2>A videochamada não foi iniciada</h2>
        <p>Uma restrição de cobrança impediu a abertura da sala (402). A verificação confirmou que nenhuma sala foi criada para esta tentativa.</p>
        <p>Não há chamada para encerrar. O teste está bloqueado. Depois de regularizar o saldo do serviço de vídeo, será necessária uma nova autorização.</p>
      </> : <>
        <h2>Videochamada indisponível</h2>
        <p>Não há uma nova autorização disponível. Se a chamada estiver aberta em outra aba, encerre por lá.</p>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>;
  }

  if (phase === "idle" || phase === "starting") {
    const consentMissing = !allConsentConfirmed(consent);
    return (
      <section className="card" style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: "min(240px, 100%)" }}>
          <h3 style={{ fontSize: "0.95rem", marginBottom: 4 }}>{pilotCommand !== undefined ? "Mary por vídeo · Piloto privado" : "Apresentação ao vivo 🎬"}</h3>
          <p style={{ color: "var(--text-muted)", fontSize: "0.84rem", margin: 0 }}>
            {pilotCommand === undefined ? agentName + " conduz a reunião com slides na tela. Você navega pelos temas enquanto conversa com a assistente de IA."
              : pilotCommand && native ? "Teste único de até 2 minutos. Serviços externos processam a conversa, a voz e o avatar e transmitem a chamada. Use dados fictícios. Confira o saldo de vídeo antes de iniciar. A tentativa usa créditos e não envia proposta."
              : pilotCommand && guided ? "Vídeo ao vivo de até 2 minutos com a Mary, assistente de IA. Serviços externos geram o avatar e transmitem a chamada. O roteiro local cobre Term Life e IUL. Perguntas fora do roteiro são limitadas. A chamada usa créditos. Use dados fictícios. Nenhuma proposta será enviada."
              : pilotCommand ? "Chamada real de até 2 minutos com uma assistente de IA. Serviços externos geram o avatar, transmitem a mídia e processam a conversa. Consome créditos. Use apenas dados fictícios. Nenhuma proposta será enviada."
              : "A chamada privada ainda não está liberada. Confira conta, perfil de seguros, cérebro e autorização do piloto."}
          </p>
        </div>
        <fieldset style={{ width: "100%", border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
          <legend style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", padding: 0 }}>
            Consentimento para esta apresentação
          </legend>
          <p style={{ color: "var(--text-muted)", fontSize: "0.78rem", margin: 0 }}>
            Você falará com uma representante virtual com IA. {native && "Neste piloto, a percepção visual da Mary está desativada. O portal ainda exige as autorizações padrão de vídeo. "}As confirmações são registradas por finalidade antes de uma sala de vídeo ser criada.
          </p>
          {[
            ["disclosure", "Li a identificação da IA e autorizo o processamento essencial desta apresentação."],
            ["recording", "Autorizo a gravação de áudio e vídeo desta apresentação."],
            ["transcription", "Autorizo a transcrição persistente da apresentação."],
            ["behavioralAnalysis", "Autorizo a análise comportamental declarada."],
            ["visualAnalysis", "Autorizo a análise visual declarada."],
          ].map(([key, label]) => {
            const consentKey = key as keyof VideoChannelConsent;
            const checked = consentKey === "disclosure"
              ? consent.disclosure && consent.essentialProcessing
              : consent[consentKey];
            return (
              <label key={key} style={{ display: "flex", alignItems: "flex-start", gap: 8, color: "var(--text-muted)", fontSize: "0.8rem", lineHeight: 1.4 }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => setConsent((current) => consentKey === "disclosure"
                    ? { ...current, disclosure: event.target.checked, essentialProcessing: event.target.checked }
                    : { ...current, [consentKey]: event.target.checked })}
                />
                {label}
              </label>
            );
          })}
        </fieldset>
        {error && <p className="form-error" role="alert" style={{ margin: 0, width: "100%" }}>{error}</p>}
        <button
          type="button"
          className="btn btn-primary"
          onClick={start}
          disabled={pilotCommand === null || !storageReady || phase === "starting" || consentMissing}
          aria-describedby={consentMissing ? CONSENT_HINT_ID : undefined}
          style={{ padding: "11px 20px" }}
        >
          {phase === "starting" ? "Montando a sala…" : pilotCommand !== undefined ? "Iniciar videochamada com Mary" : "Iniciar apresentação"}
        </button>
        {consentMissing && (
          <p id={CONSENT_HINT_ID} style={{ margin: 0, width: "100%", color: "var(--text-muted)", fontSize: "0.78rem" }}>
            Marque as cinco confirmações para iniciar.
          </p>
        )}
      </section>
    );
  }

  if (phase === "ended") {
    return (
      <section className="card" style={{ marginTop: 16, padding: 16 }}>
        <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.88rem" }}>
          {providerStopConfirmed
            ? "O fornecedor de vídeo confirmou o pedido de encerramento da apresentação."
            : "Apresentação finalizada nesta tela."} {pilotCommand !== undefined ? "O piloto permite uma única chamada." : <button type="button" className="btn" onClick={() => { setConsent(INITIAL_CONSENT); reset(); setDeck(null); setSimulated(false); }} style={{ marginLeft: 8 }}>Nova apresentação</button>}
        </p>
      </section>
    );
  }

  const slide = deck?.slides[slideIndex];
  const accent = pilotCommand !== undefined ? "#9ec5ff" : slide ? SLIDE_ACCENT[slide.kind] : "#8f7bff";

  return (
    <section className="card" style={{ marginTop: 16, padding: 12 }}>
      {deck?.slides[0]?.id === "life-open" && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <strong style={{ alignSelf: "center" }}>{pilotCommand && automatic ? "IA · Acompanhando Mary" : "IA · Controle manual"}</strong>
          {pilotCommand && !automatic && <button type="button" className="btn" disabled={stopping}
            onClick={() => goTo(latest.current, true)}>Acompanhar Mary</button>}
          {deck.slides.map((item, index) => {
            const label = new Map([["life-open", "Início"], ["life-term", "Term Life"], ["life-iul", "IUL"],
              ["life-compare", "Comparar"], ["life-next", "Próximo passo"]]).get(item.id);
            return label && <button key={item.id} type="button" className="btn" disabled={stopping}
              aria-pressed={slideIndex === index} onClick={() => goTo(index)}>{label}</button>;
          })}
        </div>
      )}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <div
          aria-live="polite"
          style={{
            position: "relative",
            overflow: "hidden",
            flex: "1 1 420px",
            minHeight: 380,
            borderRadius: 12,
            minWidth: 0,
            overflowWrap: "anywhere",
            padding: "clamp(16px, 4vw, 36px)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            background: pilotCommand !== undefined ? "#102b58" : "linear-gradient(160deg, #0d0e1c 0%, #161230 52%, #201a45 100%)",
            border: "1px solid rgba(var(--slide-rgb, 129,120,255),0.25)",
          }}
        >
          <div
            aria-hidden
            style={{
              position: "absolute", inset: 0, pointerEvents: "none",
              backgroundImage: `radial-gradient(560px 320px at 88% -10%, ${accent}22, transparent 60%), radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)`,
              backgroundSize: "auto, 22px 22px",
              transition: "background-image 260ms ease",
            }}
          />
          {slide ? (
            <div style={{ position: "relative" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: slide.kind === "cover" ? 22 : 14 }}>
                <span
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "center",
                    width: slide.kind === "cover" ? 52 : 36, height: slide.kind === "cover" ? 52 : 36,
                    borderRadius: "50%", background: `${accent}20`, border: `1px solid ${accent}45`, color: accent,
                    flexShrink: 0, transition: "all 220ms ease",
                  }}
                >
                  <SlideIcon kind={slide.kind} size={slide.kind === "cover" ? 26 : 18} />
                </span>
                <p style={{ margin: 0, fontSize: "0.72rem", letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--slide-copy, rgba(196,189,255,0.7))" }}>
                  {deck?.title} · {slideIndex + 1}/{deck?.slides.length}
                </p>
              </div>
              <h2 style={{ margin: 0, fontSize: slide.kind === "cover" ? "2.15rem" : "1.55rem", lineHeight: 1.15, color: "var(--slide-copy, #f4f2ff)", letterSpacing: "-0.01em" }}>{slide.title}</h2>
              {slide.subtitle && <p style={{ margin: "12px 0 0", fontSize: "1.02rem", color: "var(--slide-copy, rgba(226,222,255,0.85))" }}>{slide.subtitle}</p>}
              <SlideBody slide={slide} accent={accent} />
              {slide.note && (
                <p style={{ margin: "18px 0 0", fontSize: "0.78rem", color: "var(--slide-copy, rgba(196,189,255,0.55))", display: "flex", alignItems: "center", gap: 6 }}>
                  <span aria-hidden style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--slide-copy, rgba(196,189,255,0.55))", flexShrink: 0 }} />
                  {slide.note}
                </p>
              )}
              {deck && deck.slides.length > 1 && (
                <div style={{ marginTop: 26 }}>
                  <ProgressDots total={deck.slides.length} current={slideIndex} />
                </div>
              )}
            </div>
          ) : (
            <p style={{ color: "var(--slide-copy, rgba(226,222,255,0.7))" }}>Preparando os slides…</p>
          )}
        </div>

        <div style={{ flex: "0 1 280px", display: "flex", flexDirection: "column", gap: 10, minWidth: "min(240px, 100%)" }}>
          {simulated ? (
            <div
              role="note"
              style={{ width: "100%", aspectRatio: "3 / 4", borderRadius: 12, background: "#0c0c1c", border: "1px dashed rgba(var(--slide-rgb, 129,120,255),0.35)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18, textAlign: "center", color: "var(--text-muted)", fontSize: "0.82rem" }}
            >
              Modo demonstração: sem fornecedor de vídeo. Navegue o deck manualmente para revisar a apresentação de {agentName}.
            </div>
          ) : (
            <>
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                style={{ width: "100%", aspectRatio: "3 / 4", objectFit: "cover", borderRadius: 12, background: "#000" }}
                aria-label={`Vídeo de ${agentName}`}
              />
              <audio ref={remoteAudioRef} autoPlay />
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                style={{ width: 96, aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 8, background: "#111", alignSelf: "flex-end" }}
                aria-label="Sua câmera"
              />
            </>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn" onClick={() => goTo(slideIndexRef.current - 1)} disabled={stopping || slideIndex === 0} style={{ flex: 1 }}>
              ← Anterior
            </button>
            <button type="button" className="btn btn-primary" onClick={() => goTo(slideIndexRef.current + 1)} disabled={stopping || (deck !== null && slideIndex >= deck.slides.length - 1)} style={{ flex: 1 }}>
              Próximo →
            </button>
            {!simulated && (
              <button type="button" className="btn" onClick={toggleMute} disabled={stopping} style={{ flex: 1 }}>
                {muted ? "Ativar microfone" : "Silenciar"}
              </button>
            )}
            <button type="button" className="btn" onClick={leave} disabled={stopping} style={pilotCommand !== undefined ? { flex: 1 } : { flex: 1, borderColor: "rgba(255,120,120,0.4)", color: "#ff9d9d" }}>
              {stopping ? "Confirmando encerramento…" : "Encerrar"}
            </button>
          </div>
          {error && <p className="form-error" role="alert" style={{ margin: 0 }}>{error}</p>}
          <p style={{ fontSize: "0.74rem", color: "var(--text-faint)", margin: 0 }}>
            {simulated
              ? "Modo demonstração: navegue o deck manualmente para revisar a apresentação."
              : `Navegue os slides manualmente. Comandos de cena originados pelo modelo permanecem bloqueados até receberem manifesto, geração e recibo validados pelo servidor. Libere câmera e microfone quando o navegador pedir; a sala encerra em 15 minutos.`}
          </p>
        </div>
      </div>
      {coverageEstimate && <CoverageEstimateCard estimate={coverageEstimate} language={estimateLanguage} />}
    </section>
  );
}
