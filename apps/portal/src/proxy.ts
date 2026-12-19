import { NextResponse, type NextRequest } from "next/server";

import { visitorOrigin } from "@/lib/i18n/geo";
import {
  decideHome, HOME_PATH, isLocalizedPublicPath, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, pageLocale, type Locale,
} from "@/lib/i18n/region";
import { updateSession } from "@/lib/supabase/middleware";

// Página inicial nos três idiomas. A raiz leva o visitante ao idioma do país
// do IP. Uma URL com idioma é sempre respeitada, e a escolha feita no seletor
// (?lang=) fica lembrada. O IP é consultado em memória e não é guardado.
function localizedHome(request: NextRequest, page: Locale) {
  const requested = request.nextUrl.searchParams.get("lang");
  const decision = decideHome({
    page, requested,
    cookie: request.cookies.get(LOCALE_COOKIE)?.value,
    ...visitorOrigin(request.headers),
    acceptLanguage: request.headers.get("accept-language"),
    userAgent: request.headers.get("user-agent"),
  });
  let response = NextResponse.next();
  if (decision.redirect && (decision.redirect !== page || requested !== null)) {
    const url = request.nextUrl.clone();
    url.pathname = HOME_PATH[decision.redirect];
    url.searchParams.delete("lang");
    response = NextResponse.redirect(url, 307);
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Accept-Language, Cookie");
  }
  if (decision.remember) {
    response.cookies.set(LOCALE_COOKIE, decision.remember, {
      path: "/", maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: "lax", httpOnly: true,
      // Atrás do proxy de borda o servidor pode ver http: vale o protocolo que o visitante usou.
      secure: request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https",
    });
  }
  return response;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  // Marketing and the isolated demo never read or refresh Supabase cookies.
  // This keeps the landing static and makes `/demo` a structurally separate
  // browser-carried simulation. Prefix lookalikes remain protected.
  // The exact appointment route authenticates a single-use invite in its action.
  if (pathname === "/assets/digital-human/reuniao.mp4" ||
      pathname === "/assets/digital-human/reuniao.vtt" ||
      pathname === "/assets/digital-human/reuniao.en.vtt" ||
      pathname === "/assets/digital-human/reuniao.es.vtt") return NextResponse.next();
  if (pathname === "/atendimento/mary") return NextResponse.next();
  if (pathname === "/" || pathname === "/demo" || pathname.startsWith("/demo/")) {
    // A raiz escolhe o idioma pelo país do visitante. A demo passa direto.
    return pathname === "/" ? localizedHome(request, "pt") : NextResponse.next();
  }
  // Páginas iniciais em inglês e espanhol: a URL fixa o idioma e o seletor grava a escolha.
  const page = pageLocale(pathname);
  if (page) return localizedHome(request, page);
  // Preços, termos, privacidade e imagem de compartilhamento em inglês e espanhol são públicos, como em português.
  if (isLocalizedPublicPath(pathname)) return NextResponse.next();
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
