import { NextResponse, type NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  // Marketing and the isolated demo never read or refresh Supabase cookies.
  // This keeps the landing static and makes `/demo` a structurally separate
  // browser-carried simulation. Prefix lookalikes remain protected.
  // The exact appointment route authenticates a single-use invite in its action.
  if (pathname === "/assets/digital-human/reuniao.mp4" ||
      pathname === "/assets/digital-human/reuniao.vtt") return NextResponse.next();
  if (pathname === "/atendimento/mary") return NextResponse.next();
  if (pathname === "/" || pathname === "/demo" || pathname.startsWith("/demo/")) {
    return NextResponse.next();
  }
  return updateSession(request);
}

export const config = {
  // Todo /api/* fica fora do middleware de auth por sessão de cookie: cada
  // rota ali (health, brain/chat-completions, leads/video-session, ...) já
  // implementa a própria autenticação servidor-a-servidor (bearer/segredo):
  // nenhuma depende de sessão de usuário no navegador. Excluir só api/health
  // deixava as outras caindo no 307 pro /login antes de tocar a lógica da
  // rota (achado real 2026-07-29: /api/brain e /api/leads/video-session
  // redirecionavam pro login em vez de responder). Mesma classe de bug do
  // llms.txt (SEO-AEO-01, 2026-07-24): a lição é excluir por padrão
  // estrutural (api/*), não listar rota por rota.
  // llms.txt/llms-full.txt (AEO) também precisam ser públicos.
  // /rosto-agente é renderizada pelo bot do Recall.ai como a câmera dele
  // dentro de reuniões externas (Output Media). O bot roda num navegador
  // sem sessão nossa, então a rota precisa ser pública. Ela só aceita salas
  // do próprio provider de vídeo (allowlist de host na própria página).
  // /precos (D-V2-101) precisa ser vista por quem ainda não tem conta,
  // é exatamente pra converter visitante em cadastro.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.json|opengraph-image|llms.txt|llms-full.txt|rosto-agente|termos|privacidade|precos|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
