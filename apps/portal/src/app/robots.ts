import type { MetadataRoute } from "next";

import { absoluteUrl } from "@/lib/site";

// Cada regra do array vira um bloco User-Agent independente no robots.txt
// gerado: por RFC 9309, um bot com bloco próprio usa SÓ esse bloco, sem
// herdar o do "*". Por isso os paths privados precisam ser repetidos em
// TODO bloco que permite crawling (achado da revisão da Auditoria 360:
// OAI-SearchBot/Claude-SearchBot/Claude-User tinham só `allow: "/"`, sem
// nenhum disallow, contradizendo docs/codex/SYSTEM_MAP.md).
const PRIVATE_PATHS = [
  "/dashboard",
  "/agentes",
  "/conversas",
  "/conhecimento",
  "/configuracoes",
  "/auth/",
  "/api/",
  "/rosto-agente",
];

// Páginas de login, criação e recuperação de conta usam `noindex` na
// metadata. Elas precisam poder ser lidas pelo crawler para que essa diretiva
// seja respeitada; já workspace, capability stage e API ficam fora do crawl.

// Robôs de busca, de resposta e de treinamento de IA leem a superfície pública
// (D-V2-250): a página é material de divulgação, e o produto precisa ser
// encontrado e descrito com precisão por assistentes. Cada um tem bloco próprio
// e repete os caminhos privados, pelo motivo explicado acima.
export const AI_AGENTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",
  "ClaudeBot", "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User",
  "Google-Extended", "Applebot-Extended", "CCBot", "Amazonbot", "Meta-ExternalAgent", "DuckAssistBot",
] as const;

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
      ...AI_AGENTS.map(userAgent => ({ userAgent, allow: "/", disallow: PRIVATE_PATHS })),
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
