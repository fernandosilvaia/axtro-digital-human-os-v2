import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/site";
import { CloserMark } from "./brand";

export const OG_SIZE = { width: 1200, height: 630 };

/** Texto da imagem de compartilhamento, um conjunto por idioma. */
export interface OgCopy { kicker: string; quote: string; question: string; line: string; cta: string; note: string }

export const OG_PT: OgCopy = {
  kicker: "CLOSER DE IA EM VÍDEO",
  quote: "“Achei caro.”",
  question: "E agora?",
  line: "A agente de IA que responde a objeção e pede a decisão.",
  cta: "Veja em 18 segundos",
  note: "Simulação gravada com IA",
};

// Cena do filme de 18 segundos. A imagem é montada no build, com a pasta do
// Portal como diretório de trabalho. Sem o arquivo, o cartão sai sem a cena.
function scene() {
  for (const base of [process.cwd(), join(process.cwd(), "apps", "portal")]) {
    const file = join(base, "public", "assets", "digital-human", "reuniao-og.jpg");
    if (existsSync(file)) return "data:image/jpeg;base64," + readFileSync(file).toString("base64");
  }
}

const CORAL = "#ff9787";
const CARD = { width: 500, height: 372 };

// Cartão de 1200 x 630: a objeção à esquerda e a cena da reunião à direita,
// com o botão de play que convida ao vídeo. Mesmo desenho nos três idiomas.
export function ogCard(copy: OgCopy) {
  const photo = scene();
  // Frases mais longas que a original em português usam um corpo menor.
  const long = Math.max(copy.quote.length, copy.question.length) > 13;
  const headline = { fontSize: long ? 64 : 80, fontWeight: 700, lineHeight: 1.04, letterSpacing: long ? -3 : -4 };
  return new ImageResponse(
    (
      <div
        style={{
          background: "linear-gradient(115deg, #08090d 0%, #12090a 52%, #3b1511 100%)",
          color: "#f7f3ed",
          display: "flex",
          fontFamily: "Arial, sans-serif",
          height: "100%",
          justifyContent: "space-between",
          padding: "52px 60px",
          width: "100%",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 540 }}>
          <div style={{ alignItems: "center", display: "flex" }}>
            <CloserMark size={46} />
            <span style={{ fontSize: 27, fontWeight: 700, letterSpacing: -0.5, marginLeft: 14 }}>{SITE_NAME}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span
              style={{
                alignSelf: "flex-start", border: "2px solid rgba(255,151,135,.5)", borderRadius: 999, color: CORAL,
                display: "flex", fontSize: 19, fontWeight: 700, letterSpacing: 3, marginBottom: 24, padding: "8px 18px",
              }}
            >
              {copy.kicker}
            </span>
            <span style={headline}>{copy.quote}</span>
            <span style={{ ...headline, color: CORAL }}>{copy.question}</span>
            <span style={{ color: "#ddd5cf", fontSize: 29, lineHeight: 1.3, marginTop: 24 }}>{copy.line}</span>
          </div>
          <div style={{ alignItems: "center", color: "#b9b0aa", display: "flex", fontSize: 21 }}>
            {["Closer", "SDR", "Onboarding"].map(role => (
              <span
                key={role}
                style={{ border: "1px solid rgba(255,255,255,.22)", borderRadius: 999, display: "flex", marginRight: 10, padding: "6px 16px" }}
              >
                {role}
              </span>
            ))}
            <span style={{ marginLeft: 8 }}>PT · EN · ES</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: CARD.width }}>
          <div
            style={{
              background: "#17181d", border: "2px solid rgba(255,255,255,.18)", borderRadius: 30, display: "flex",
              height: CARD.height, overflow: "hidden", position: "relative", width: CARD.width,
            }}
          >
            {photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img alt="" src={photo} width={CARD.width} height={CARD.height} style={{ objectFit: "cover" }} />
            )}
            <span
              style={{
                background: "rgba(8,9,13,.78)", borderRadius: 999, color: "#f7f3ed", display: "flex", fontSize: 18,
                left: 18, padding: "7px 15px", position: "absolute", top: 18,
              }}
            >
              {copy.note}
            </span>
            <div
              style={{
                alignItems: "center", background: "rgba(255,255,255,.95)", borderRadius: 999, display: "flex",
                height: 96, justifyContent: "center", left: CARD.width / 2 - 48, position: "absolute",
                top: CARD.height / 2 - 48, width: 96,
              }}
            >
              <svg width="38" height="38" viewBox="0 0 24 24"><path fill="#12090a" d="M7 4.5v15l13-7.5z" /></svg>
            </div>
          </div>
          <div
            style={{
              alignItems: "center", background: "#d8492f", borderRadius: 999, color: "#fff", display: "flex",
              fontSize: 27, fontWeight: 700, justifyContent: "center", marginTop: 22, padding: "15px 24px",
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" style={{ marginRight: 12 }}><path fill="#fff" d="M7 4.5v15l13-7.5z" /></svg>
            {copy.cta}
          </div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
