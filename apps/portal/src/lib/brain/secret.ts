/**
 * Segredo por agente do cérebro customizado (M4-03). Gerado e hasheado na
 * aplicação, nunca em SQL: mesma disciplina de nunca gerar material
 * aleatório sensível no banco já usada no resto do projeto (ex.:
 * createUuidV7 sempre client-side). O banco (0018_agent_brain_config.sql)
 * só armazena e compara o hash; o segredo bruto é devolvido ao operador uma
 * única vez, na rotação, e nunca persistido.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SECRET_BYTES = 32;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/;

export function generateBrainSecret(): string {
  return randomBytes(SECRET_BYTES).toString("hex");
}

export function hashBrainSecret(rawSecret: string): string {
  if (typeof rawSecret !== "string" || rawSecret.length === 0) {
    throw new RangeError("rawSecret must be a non-empty string");
  }
  return createHash("sha256").update(rawSecret, "utf8").digest("hex");
}

export function isValidBrainSecretHash(value: string): boolean {
  return typeof value === "string" && SHA256_HEX_PATTERN.test(value);
}

// A private pilot command admits exactly one room. Rotate this extra LLM
// header with the command, so delayed deliveries cannot cross pilot attempts.
export function pilotVisualProof(secret: string, tenant: string, agent: string, command: string): string {
  if (!SHA256_HEX_PATTERN.test(secret) || !tenant || !agent || !command) throw new Error("Invalid visual binding");
  return createHmac("sha256", secret)
    .update(JSON.stringify(["mary-visual-v1", tenant, agent, command]))
    .digest("hex");
}

export function matchesPilotVisualProof(
  authorization: string | null, proof: string | null, tenant: string, agent: string, command: string,
  signingKey?: string,
): boolean {
  const bearer = authorization?.match(/^Bearer\s+([a-f0-9]{64})$/)?.[1];
  const secret = signingKey ?? bearer;
  if (!bearer || !secret || !SHA256_HEX_PATTERN.test(secret) || !proof || !SHA256_HEX_PATTERN.test(proof)) return false;
  return timingSafeEqual(Buffer.from(proof, "hex"), Buffer.from(pilotVisualProof(secret, tenant, agent, command), "hex"));
}
