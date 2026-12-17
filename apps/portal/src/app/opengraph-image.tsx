import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/site";
import { CloserMark } from "./brand";

export const alt = `${SITE_NAME}. “Achei caro.” E agora? Veja como a IA responde em vídeo.`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          background: "linear-gradient(110deg, #090a0d 40%, #331310 100%)",
          color: "#f7f3ed",
          display: "flex",
          flexDirection: "column",
          fontFamily: "Arial, sans-serif",
          height: "100%",
          justifyContent: "space-between",
          padding: "60px 72px",
          position: "relative",
          width: "100%",
        }}
      >
        <div style={{ display: "flex", position: "absolute", right: 52, top: 96 }}>
          <CloserMark size={438} />
        </div>
        <span style={{ fontSize: 28, fontWeight: 700, letterSpacing: -1 }}>{SITE_NAME}</span>
        <div style={{ display: "flex", flexDirection: "column", fontWeight: 700, fontSize: 105, lineHeight: 1.04, letterSpacing: -6 }}>
          <span>“Achei caro.”</span>
          <span style={{ color: "#ff9787" }}>E agora?</span>
        </div>
        <span style={{ color: "#d1c9c4", fontSize: 30 }}>Veja como a IA responde em vídeo.</span>
      </div>
    ),
    size,
  );
}
