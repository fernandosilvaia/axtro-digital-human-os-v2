// Compartilhado pelo formulário e pelo servidor, sem importar providers no cliente.
export const MAX_CONTENT_CHARS = 80_000;
const TARGET_CHUNK_CHARS = 1200;
// Teto da reserva menos a margem de protocolo. Testado contra o cálculo do servidor.
export const MAX_INGESTION_BYTES = 20_000 - 64;

/**
 * Quebra o conteúdo em chunks de até ~1200 chars respeitando parágrafos:
 * parágrafos curtos são agrupados, parágrafos longos são fatiados. Nunca
 * produz chunk vazio.
 */
export function chunkContent(content: string): string[] {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (normalized.length === 0) return [];

  const paragraphs = normalized.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 0);
  const chunks: string[] = [];
  let current = "";

  const flush = () => {
    if (current.length > 0) {
      chunks.push(current);
      current = "";
    }
  };

  for (const paragraph of paragraphs) {
    if (paragraph.length > TARGET_CHUNK_CHARS) {
      flush();
      for (let offset = 0; offset < paragraph.length;) {
        let end = Math.min(offset + TARGET_CHUNK_CHARS, paragraph.length);
        // Um par UTF-16 quebrado vira dois caracteres de substituição em UTF-8.
        if (end < paragraph.length && /[\uD800-\uDBFF]/.test(paragraph.charAt(end - 1))) end--;
        const slice = paragraph.slice(offset, end);
        offset = end;
        // Uma sequência longa de espaços dentro do parágrafo gera uma fatia em
        // branco, que o provider recusaria depois de a reserva cruzar a fence.
        if (slice.trim().length > 0) chunks.push(slice);
      }
      continue;
    }
    if (current.length === 0) {
      current = paragraph;
    } else if (current.length + 2 + paragraph.length <= TARGET_CHUNK_CHARS) {
      current = `${current}\n\n${paragraph}`;
    } else {
      flush();
      current = paragraph;
    }
  }
  flush();
  return chunks;
}

export function measureKnowledgeContent(content: string) {
  const normalized = content.trim();
  if (normalized.length > MAX_CONTENT_CHARS) {
    return { bytes: null, error: "Texto longo demais. Divida o conteúdo em mais de uma fonte." };
  }
  const encoder = new TextEncoder();
  const bytes = chunkContent(normalized).reduce((sum, text) => sum + encoder.encode(text).length, 0);
  return {
    bytes,
    error: bytes > MAX_INGESTION_BYTES ? "Divida o conteúdo em mais de uma fonte." : null,
  };
}
