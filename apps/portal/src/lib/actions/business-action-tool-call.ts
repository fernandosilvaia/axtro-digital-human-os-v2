"use server";

/**
 * ADR-041, "O funil ponta a ponta de uma tool call de negócio". Server
 * Action nova que o dispatcher cliente (tool-call-dispatcher.ts) chama para
 * as tools next_slide/previous_slide/go_to_slide -- não, para
 * register_lead/propose_meeting_slots/confirm_meeting_slot; cena continua
 * fora deste arquivo, tratada localmente pelos componentes (ADR-038, fora
 * do escopo desta ADR).
 *
 * Passo a passo (numeração da própria ADR-041):
 *   1. Resolve tenantId via fetchTenantOverview()/fetchAgents(), confirma
 *      que agentId pertence ao tenant autenticado -- nunca aceita tenantId
 *      do chamador, mesmo padrão de startVideoConversation.
 *   2. Resolve o contexto da chamada viva (sessionId/presenterId/generation)
 *      via resolveLiveBusinessActionCallContext, a partir da MESMA chave de
 *      idempotência que start/stopVideoConversation já usam
 *      (paidEffectIntentKey(commandId, "tavus:video"|"tavus:presentation")).
 *   3. Valida toolName contra BUSINESS_ACTION_TOOL_NAMES -- defensivo, o
 *      dispatcher cliente já filtrou antes de chamar esta Server Action.
 *   4. Faz parse de rawArguments e valida contra o schema fechado da tool
 *      (os 3 JSON Schemas da ADR-041, "Contrato das tools") -- validação
 *      manual campo a campo, sem lib de JSON Schema nova.
 *   5. Deriva um commandId de admissão determinístico a partir do
 *      tool_call_id do Tavus (deterministicBusinessActionCommandId) e
 *      chama admitBusinessAction.
 *   6. Se o grant for issued/replayed, despacha para a RPC de negócio
 *      correspondente ao actionKind.
 *   7. Traduz o outcome (tabela "Texto de resposta ao modelo por categoria
 *      de outcome" da ADR-041, textos copiados literalmente) e devolve.
 *   8. Tudo roda sob um timeout interno de 8s -- um timeout nunca deixa a
 *      tool call sem tool_result (Art. 14): sempre volta a categoria
 *      "Handoff".
 *
 * propose_meeting_slots chama proposeGoogleCalendarMeetingSlots (consulta
 * real de FreeBusy ao Google via computeGoogleCalendarAvailableSlots +
 * persistência pela RPC 0052), e confirm_meeting_slot resolve a POSICAO
 * 1-based que o modelo leu em voz alta para o slot_id real via
 * resolveSessionBusinessActionMeetingSlot (migration 0061, que acha sozinha a
 * proposta viva da sessao) antes de chamar reserveBusinessMeetingSlot. Se a
 * reserva nascer "reserved"/"replayed" (auto_confirm_scheduling=true pro
 * agente), dispatchMeetingReservation faz o resto: adquire a fence, insere o
 * evento real no Google Calendar e comita -- a orquestração que ADR-039/041
 * já descreviam como trabalho separado, fechada nesta revisão. Sem ela,
 * "reserved" nunca virava reunião de fato confirmada no Google (só
 * auto_confirm_disabled, um código de Handoff, era alcançável antes).
 */

import { createHash } from "node:crypto";

import { formatDateTime } from "@/lib/format-date";
import { dispatchMeetingReservation } from "@/lib/google-calendar/dispatch-meeting-reservation";
import { proposeGoogleCalendarMeetingSlots } from "@/lib/google-calendar/propose-meeting-slots";
import { paidEffectIntentKey } from "@/lib/paid-effects";
import { fetchAgents, fetchTenantOverview } from "@/lib/portal-data";
import { deterministicBusinessActionCommandId } from "@/lib/runtime/business-action-command-id";
import {
  admitBusinessAction,
  registerBusinessLead,
  requestBusinessCheckout,
  resolveSessionBusinessActionMeetingSlot,
  reserveBusinessMeetingSlot,
  type PortalBusinessActionKind,
  type PortalBusinessActionRejectionCode,
} from "@/lib/runtime/portal-business-action-bridge";
import { isBusinessActionToolName } from "@/lib/runtime/tool-call-names";
import { resolveLiveBusinessActionCallContext } from "@/lib/runtime/portal-live-call-context";

export interface BusinessActionToolCallResult {
  readonly status: "success" | "error";
  readonly output: string;
}

/**
 * Injeção de dependência opcional, mesmo padrão que
 * portal-business-action-bridge.ts (PortalBusinessActionBridgeDependencies)
 * e portal-live-call-context.ts (ResolveLiveBusinessActionCallContextDependencies)
 * já usam: em produção, cada campo assume o import real (Server Action de
 * verdade, sessão HTTP real); em teste, um chamador injeta fakes e nunca
 * toca rede/Supabase. timeoutMs existe só para o teste de timeout não
 * precisar esperar 8s de verdade.
 */
export interface BusinessActionToolCallDependencies {
  readonly fetchTenantOverview?: typeof fetchTenantOverview;
  readonly fetchAgents?: typeof fetchAgents;
  readonly resolveLiveBusinessActionCallContext?: typeof resolveLiveBusinessActionCallContext;
  readonly admitBusinessAction?: typeof admitBusinessAction;
  readonly registerBusinessLead?: typeof registerBusinessLead;
  readonly proposeGoogleCalendarMeetingSlots?: typeof proposeGoogleCalendarMeetingSlots;
  readonly resolveSessionBusinessActionMeetingSlot?: typeof resolveSessionBusinessActionMeetingSlot;
  readonly reserveBusinessMeetingSlot?: typeof reserveBusinessMeetingSlot;
  readonly dispatchMeetingReservation?: typeof dispatchMeetingReservation;
  readonly requestBusinessCheckout?: typeof requestBusinessCheckout;
  readonly timeoutMs?: number;
}

const INTERNAL_TIMEOUT_MS = 8_000;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** RFC 5321 sec. 4.5.3.1.3 total-length bound -- same constant already used by lib/google-calendar/id-token.ts. Achado real de revisão adversarial: contactEmail era o único campo de contato sem limite de tamanho em nenhuma das camadas do funil (contactName/contactPhone/qualificationSummary já tinham bound). */
const MAX_EMAIL_CHARS = 320;
const MEETING_DURATIONS_MINUTES = new Set([15, 30, 45, 60]);
const RETRYABLE_REJECTION_CODES: ReadonlySet<PortalBusinessActionRejectionCode> = new Set(["slot_not_offered", "proposal_expired", "slot_conflict"]);
/** Same shape the catalog RPC/Server Action already enforce (stripe-checkout-catalog.ts). */
const CHECKOUT_PRODUCT_ID_PATTERN = /^[a-z][a-z0-9_]{1,79}$/;
const MAX_CHECKOUT_QUANTITY = 100;
/** Kill switch dedicado de pagamento (ADR-040, "Duas camadas de flag"), distinto de PORTAL_BUSINESS_ACTION_BRIDGE_ENABLED: desligar só este nunca afeta register_lead/propose_meeting_slots/confirm_meeting_slot. Começa ausente (portanto desligado) em todo ambiente até o gate de segurança/compliance pré-lançamento. */
const PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED_ENV = "PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED";

function checkoutEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED_ENV] === "true";
}

/** Textos da tabela "Texto de resposta ao modelo por categoria de outcome" (ADR-041), copiados literalmente. */
const OUTCOME_TEXT = Object.freeze({
  registerLeadSuccess: "Lead registrado.",
  meetingConfirmedSuccess: "Reunião confirmada.",
  checkoutPendingApproval: "Cobrança recebida para aprovação interna. Diga que o link de pagamento chega por e-mail assim que o time confirmar.",
  retryable: "Esse horário não está mais disponível. Ofereça consultar novos horários com propose_meeting_slots.",
  handoff: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida.",
  sessionNotFound: "Sessão desta chamada não está pronta para esta ação. Não repita a tentativa; ofereça o handoff.",
});

function successResult(output: string): BusinessActionToolCallResult {
  return Object.freeze({ status: "success", output });
}

function declaredOutcome(category: "retryable" | "handoff" | "session_not_found"): BusinessActionToolCallResult {
  if (category === "retryable") return Object.freeze({ status: "error", output: OUTCOME_TEXT.retryable });
  if (category === "session_not_found") return Object.freeze({ status: "error", output: OUTCOME_TEXT.sessionNotFound });
  return Object.freeze({ status: "error", output: OUTCOME_TEXT.handoff });
}

/** Every declared rejection reason not explicitly "retomável" in the ADR-041 table defaults to Handoff -- the safe bucket. */
function categorizeRejection(code: PortalBusinessActionRejectionCode): "retryable" | "handoff" {
  return RETRYABLE_REJECTION_CODES.has(code) ? "retryable" : "handoff";
}

/**
 * ADR-041 ("Sucesso" row) só prescreve texto literal para register_lead;
 * para propose_meeting_slots pede "lista formatada dos horários oferecidos,
 * para o modelo ler em voz alta" -- sem string fixa.
 *
 * A numeração é 1-based, e isso é deliberado. A versão anterior imprimia
 * "Horário 0" para casar com o índice 0-based do banco, o que produzia duas
 * falhas na call real: soava quebrado quando a agente lia em voz alta, e
 * obrigava o modelo a fazer aritmética de índice no meio de uma conversa.
 * Hoje o contrato falado e o contrato da tool são o mesmo número ("opção 2"
 * é `slotNumber: 2`), e a conversão para 0-based acontece no servidor, em
 * validateConfirmMeetingSlotArgs.
 */
function formatProposedSlotsText(slots: readonly { readonly startAt: string; readonly timezone: string }[]): string {
  const lines = slots.map((slot, index) => `Opção ${index + 1}: ${formatDateTime(slot.startAt, slot.timezone)}`);
  return `Horários disponíveis:\n${lines.join("\n")}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function parseRawArguments(rawArguments: string | Record<string, unknown>): Record<string, unknown> | null {
  if (typeof rawArguments === "string") {
    try {
      const parsed: unknown = JSON.parse(rawArguments);
      return isPlainObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isPlainObject(rawArguments) ? rawArguments : null;
}

interface RegisterLeadArgs {
  readonly contactName: string;
  readonly contactEmail?: string;
  readonly contactPhone?: string;
  readonly qualificationSummary?: string;
}

/**
 * Manual, field-by-field validation against the register_lead JSON Schema
 * ("Contrato das tools", ADR-041) -- same explicit style
 * portal-business-action-bridge.ts already uses, no schema-validator
 * dependency. The schema itself only requires contactName; the extra
 * "contactEmail or contactPhone" rule mirrors registerBusinessLead's own
 * business rule, checked HERE (not left to throw inside the wrapper) so a
 * model call missing both is a normal, testable "argumento fora do schema"
 * outcome instead of an internal exception.
 */
function validateRegisterLeadArgs(value: Record<string, unknown>): RegisterLeadArgs | null {
  const contactName = value.contactName;
  if (typeof contactName !== "string" || contactName.trim().length < 1 || contactName.length > 200) return null;
  const contactEmail = value.contactEmail;
  if (contactEmail !== undefined && (typeof contactEmail !== "string" || contactEmail.length > MAX_EMAIL_CHARS || !EMAIL_PATTERN.test(contactEmail))) return null;
  const contactPhone = value.contactPhone;
  if (contactPhone !== undefined && (typeof contactPhone !== "string" || contactPhone.length === 0 || contactPhone.length > 32)) return null;
  if (contactEmail === undefined && contactPhone === undefined) return null;
  const qualificationSummary = value.qualificationSummary;
  if (qualificationSummary !== undefined && (typeof qualificationSummary !== "string" || qualificationSummary.length > 2_000)) return null;
  return Object.freeze({
    contactName,
    ...(typeof contactEmail === "string" ? { contactEmail } : {}),
    ...(typeof contactPhone === "string" ? { contactPhone } : {}),
    ...(typeof qualificationSummary === "string" ? { qualificationSummary } : {}),
  });
}

interface ProposeMeetingSlotsArgs {
  readonly durationMinutes: 15 | 30 | 45 | 60;
  readonly contactName?: string;
  readonly contactEmail?: string;
}

function validateProposeMeetingSlotsArgs(value: Record<string, unknown>): ProposeMeetingSlotsArgs | null {
  const durationMinutes = value.durationMinutes;
  if (typeof durationMinutes !== "number" || !Number.isInteger(durationMinutes) || !MEETING_DURATIONS_MINUTES.has(durationMinutes)) return null;
  const contactName = value.contactName;
  if (contactName !== undefined && (typeof contactName !== "string" || contactName.length > 200)) return null;
  const contactEmail = value.contactEmail;
  if (contactEmail !== undefined && (typeof contactEmail !== "string" || !EMAIL_PATTERN.test(contactEmail))) return null;
  return Object.freeze({
    durationMinutes: durationMinutes as 15 | 30 | 45 | 60,
    ...(typeof contactName === "string" ? { contactName } : {}),
    ...(typeof contactEmail === "string" ? { contactEmail } : {}),
  });
}

interface ConfirmMeetingSlotArgs {
  /** Já convertido para 0-based, que é o que portal_business_action_proposal_slots.slot_index guarda. O modelo fala em 1-based. */
  readonly slotIndex: number;
  readonly contactEmail: string;
}

/** Upper bound mirrors portal_business_action_proposal_slots_index_chk (0052: "slot_index between 0 and 49") -- rejecting here, before the RPC, keeps an out-of-range slot out of Postgres as a normal schema violation. */
const MAX_SLOT_INDEX = 49;

/**
 * O contrato anterior exigia `proposalId` do modelo, que nunca o recebeu:
 * propose_meeting_slots devolve só a lista formatada, então a única saída era
 * alucinar um uuid e cair em not_found, o que jogava a agente de volta em
 * "ofereça horários" num loop infinito bem na hora do sim. Agora o servidor
 * resolve a proposta pela sessão (0061) e o modelo manda só a POSIÇÃO que leu
 * em voz alta.
 *
 * `slotNumber` é 1-based de propósito: é o número que a agente fala ("o
 * primeiro horário", "opção 2") e que formatProposedSlotsText imprime. A
 * conversão para o índice 0-based do banco acontece aqui, no servidor, nunca
 * na cabeça do modelo.
 */
function validateConfirmMeetingSlotArgs(value: Record<string, unknown>): ConfirmMeetingSlotArgs | null {
  const slotNumber = value.slotNumber;
  if (typeof slotNumber !== "number" || !Number.isInteger(slotNumber)) return null;
  const slotIndex = slotNumber - 1;
  if (slotIndex < 0 || slotIndex > MAX_SLOT_INDEX) return null;
  const contactEmail = value.contactEmail;
  if (typeof contactEmail !== "string" || contactEmail.length > MAX_EMAIL_CHARS || !EMAIL_PATTERN.test(contactEmail)) return null;
  return Object.freeze({ slotIndex, contactEmail });
}

interface RequestCheckoutArgs {
  readonly productId: string;
  readonly quantity?: number;
  readonly contactEmail?: string;
}

/**
 * Contrato fechado do request_checkout (ADR-040): `productId` precisa
 * existir e estar `active` no catálogo do tenant (a RPC de reserva confere
 * de novo, esta validação é só a forma, nunca a existência), nunca preço ou
 * nome de produto por texto livre. `quantity` opcional (padrão 1, a RPC
 * confere contra `max_quantity` da linha de catálogo).
 */
function validateRequestCheckoutArgs(value: Record<string, unknown>): RequestCheckoutArgs | null {
  const productId = value.productId;
  if (typeof productId !== "string" || !CHECKOUT_PRODUCT_ID_PATTERN.test(productId)) return null;
  const quantity = value.quantity;
  if (quantity !== undefined && (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_CHECKOUT_QUANTITY)) return null;
  const contactEmail = value.contactEmail;
  if (contactEmail !== undefined && (typeof contactEmail !== "string" || contactEmail.length > MAX_EMAIL_CHARS || !EMAIL_PATTERN.test(contactEmail))) return null;
  return Object.freeze({
    productId,
    ...(typeof quantity === "number" ? { quantity } : {}),
    ...(typeof contactEmail === "string" ? { contactEmail } : {}),
  });
}

/**
 * Achado real de revisão de segurança adversarial (ADR-041 onda B): `Promise.race`
 * entre o trabalho real e o timeout de 8s NUNCA cancela a promise perdedora --
 * quando o timeout vence, `runBusinessActionToolCall` continua rodando no
 * servidor até o fim, inclusive escrevendo no banco (`admitBusinessAction`/
 * `registerBusinessLead`), MESMO DEPOIS de a Server Action já ter devolvido
 * "Handoff" ao Tavus. Se o modelo, ouvindo esse "Handoff", decidir tentar de
 * novo com um `tool_call_id` GENUINAMENTE NOVO (o comportamento que a própria
 * ADR-041, linha 113, já define como correto -- "uma nova decisão do modelo"
 * merece um grant novo), a tentativa nova deriva um `commandId`/
 * `commandFingerprint` diferente da original e é admitida como uma intenção
 * legitimamente nova -- enquanto a tentativa original, nunca cancelada,
 * eventualmente completa e grava SUA PRÓPRIA linha também. Resultado: dois
 * leads para o mesmo contato na mesma sessão, exatamente a duplicação de PII
 * que o design de `commandId` determinístico existe para eliminar (linha 216
 * da ADR).
 *
 * Fix: um lock em memória de processo por `(tenantId, sessionId, actionKind)`
 * -- mesmo mecanismo e mesma ressalva operacional já documentada e aceita em
 * `oauth-state.ts`/`rate-limit.ts` (processo único no Railway hoje). Uma
 * segunda chamada simultânea só pode aproveitar o recibo da primeira quando
 * o contexto e os argumentos validados coincidirem. Em conflito, devolve
 * Handoff sem nova admissão. Quando a primeira termina, libera a próxima.
 */
const inFlightBusinessActions = new Map<string, {
  fingerprint: string;
  attempt: Promise<BusinessActionToolCallResult>;
}>();

function inFlightBusinessActionKey(tenantId: string, sessionId: string, actionKind: string): string {
  return `${tenantId}:${sessionId}:${actionKind}`;
}

async function admitAndDispatchBusinessAction(
  tenantId: string,
  agentId: string,
  sessionId: string,
  presenterId: string,
  generation: number,
  actionKind: PortalBusinessActionKind,
  toolCallId: string,
  validatedArgs: RegisterLeadArgs | ProposeMeetingSlotsArgs | ConfirmMeetingSlotArgs | RequestCheckoutArgs,
  dependencies: Required<Omit<BusinessActionToolCallDependencies, "timeoutMs">>,
  expired: () => boolean,
): Promise<BusinessActionToolCallResult> {
  // Passo 5: commandId de admissão determinístico a partir do tool_call_id do Tavus -- replay do mesmo tool_call_id sempre deriva o mesmo commandId.
  const admissionCommandId = deterministicBusinessActionCommandId(tenantId, agentId, sessionId, actionKind, toolCallId);
  // Última barreira antes da primeira escrita. Uma vez iniciada a admissão,
  // deixamos a tentativa produzir seu recibo mesmo se a resposta expirar.
  if (expired()) return declaredOutcome("handoff");
  const admission = await dependencies.admitBusinessAction({
    tenantId,
    agentId,
    sessionId,
    presenterId,
    actionKind,
    commandId: admissionCommandId,
    // admitBusinessAction canonicalizes args itself (sha256Canonical) before
    // hashing it into commandFingerprint -- no need to pre-canonicalize here.
    // validatedArgs is already a flat, frozen record of primitives; the cast
    // below only widens its structural type, it does not change its shape.
    args: validatedArgs as unknown as Readonly<Record<string, unknown>>,
    generation,
  });
  if (admission.outcome === "rejected") return declaredOutcome(categorizeRejection(admission.code));
  const { grant } = admission;

  // Passo 6: despacha para a RPC de negócio correspondente ao actionKind.
  if (actionKind === "register_lead") {
    const args = validatedArgs as RegisterLeadArgs;
    const result = await dependencies.registerBusinessLead({
      grant,
      contactName: args.contactName,
      contactEmail: args.contactEmail ?? null,
      contactPhone: args.contactPhone ?? null,
      ...(args.qualificationSummary !== undefined ? { qualificationSummary: args.qualificationSummary } : {}),
    });
    if (result.outcome === "registered") return successResult(OUTCOME_TEXT.registerLeadSuccess);
    return declaredOutcome(categorizeRejection(result.code));
  }

  if (actionKind === "propose_meeting_slots") {
    const args = validatedArgs as ProposeMeetingSlotsArgs;
    const result = await dependencies.proposeGoogleCalendarMeetingSlots({
      tenantId,
      agentId,
      sessionId,
      presenterId,
      grantId: grant.grantId,
      durationMinutes: args.durationMinutes,
      contactName: args.contactName ?? null,
      contactEmail: args.contactEmail ?? null,
    });
    if (result.outcome === "succeeded") return successResult(formatProposedSlotsText(result.slots));
    if (result.outcome === "rejected") return declaredOutcome(categorizeRejection(result.reason as PortalBusinessActionRejectionCode));
    // not_connected/no_availability/reauth_required/provider_error/service_unavailable: nenhum é
    // retentável com um novo propose_meeting_slots (Art. 3 -- nenhum é "o horário já não vale mais",
    // é a conexão/o provider/o serviço que não está disponível agora) -- mesmo bucket Handoff que a
    // ADR-041 já usa para calendar_not_connected/service_unavailable em confirm_meeting_slot.
    return declaredOutcome("handoff");
  }

  if (actionKind === "confirm_meeting_slot") {
    const args = validatedArgs as ConfirmMeetingSlotArgs;
    const resolved = await dependencies.resolveSessionBusinessActionMeetingSlot({
      tenantId,
      sessionId,
      slotIndex: args.slotIndex,
    });
    if (resolved.outcome === "service_unavailable") return declaredOutcome("handoff");
    if (resolved.outcome === "not_found") {
      // portal_business_action_resolve_session_meeting_slot_service (0061) colapsa de propósito toda causa de
      // "não encontrado" (sessão sem proposta viva, proposta expirada, ou posição fora do que foi ofertado) no
      // mesmo outcome anti-oráculo -- tratado aqui como slot_not_offered, o bucket retomável da ADR-041
      // que já cobre exatamente essa situação: "ofereça consultar novos horários com propose_meeting_slots".
      return declaredOutcome(categorizeRejection("slot_not_offered"));
    }
    const reservation = await dependencies.reserveBusinessMeetingSlot({
      grant,
      proposalId: resolved.proposalId,
      slotId: resolved.slotId,
      contactEmail: args.contactEmail,
    });
    if (reservation.outcome === "rejected") return declaredOutcome(categorizeRejection(reservation.code));
    // "reserved"/"replayed": a reserva existe no banco, mas só é uma reunião
    // de fato confirmada no Google depois do dispatch. Nunca declara sucesso
    // sozinho a partir do outcome da reserva.
    const dispatched = await dependencies.dispatchMeetingReservation({ tenantId, reservationId: reservation.reservationId });
    if (dispatched.outcome === "committed" || dispatched.outcome === "already_committed") return successResult(OUTCOME_TEXT.meetingConfirmedSuccess);
    // in_progress/not_dispatchable/not_connected/ambiguous/service_unavailable:
    // nenhum é retomável com uma nova confirm_meeting_slot (a reserva já
    // existe, tentar de novo só colidiria com o próprio grant) -- mesmo
    // bucket Handoff que o resto do funil já usa pra "algo está errado, mas
    // não é algo que o modelo resolva tentando de novo".
    return declaredOutcome("handoff");
  }

  // actionKind === "request_checkout"
  const args = validatedArgs as RequestCheckoutArgs;
  const checkout = await dependencies.requestBusinessCheckout({
    grant,
    productId: args.productId,
    ...(args.quantity !== undefined ? { quantity: args.quantity } : {}),
    ...(args.contactEmail !== undefined ? { contactEmail: args.contactEmail } : {}),
  });
  if (checkout.outcome === "rejected") return declaredOutcome(categorizeRejection(checkout.code));
  // "pending_approval" é o único sucesso possível (ADR-040): a reserva nunca
  // nasce aprovada, nunca toca a Stripe aqui -- um tenant_admin aprova antes
  // de qualquer link existir. O texto avisa o modelo disso explicitamente,
  // nunca implica que o pagamento já pode ser feito.
  return successResult(OUTCOME_TEXT.checkoutPendingApproval);
}

async function runBusinessActionToolCall(
  agentId: string,
  commandId: string,
  mode: "video" | "presentation",
  toolName: string,
  toolCallId: string,
  rawArguments: string | Record<string, unknown>,
  dependencies: Required<Omit<BusinessActionToolCallDependencies, "timeoutMs">>,
  expired: () => boolean,
): Promise<BusinessActionToolCallResult> {
  // Passo 1: tenantId sempre resolvido do lado do servidor, nunca aceito do chamador.
  const [overview, agents] = await Promise.all([dependencies.fetchTenantOverview(), dependencies.fetchAgents()]);
  if (expired() || !overview.provisioned || !overview.tenant) return declaredOutcome("handoff");
  const tenantId = overview.tenant.id;
  if (!agents.some((candidate) => candidate.id === agentId)) return declaredOutcome("handoff");

  // Passo 2: contexto da chamada viva, pela mesma chave de idempotência que start/stopVideoConversation já usam.
  const idempotencyKey = paidEffectIntentKey(commandId, mode === "video" ? "tavus:video" : "tavus:presentation");
  const liveContext = await dependencies.resolveLiveBusinessActionCallContext({ tenantId, agentId, idempotencyKey });
  if (expired()) return declaredOutcome("handoff");
  if (liveContext.outcome !== "found") return declaredOutcome("session_not_found");
  const { sessionId, presenterId, generation } = liveContext.context;

  // Passo 3: defensivo -- o dispatcher cliente já só encaminha nomes de BUSINESS_ACTION_TOOL_NAMES até aqui.
  if (!isBusinessActionToolName(toolName)) return declaredOutcome("handoff");

  // Passo 4: parse + validação de schema fechado por tool. Nunca chega à RPC com argumento fora do contrato.
  const parsedArguments = parseRawArguments(rawArguments);
  if (parsedArguments === null) return declaredOutcome("handoff");

  const actionKind: PortalBusinessActionKind = toolName;
  // Kill switch dedicado de pagamento (ADR-040): desligado por padrão em todo
  // ambiente até o gate de segurança/compliance pré-lançamento, checado ANTES
  // de admitir qualquer grant -- nunca gasta uma admissão para uma feature
  // que a própria plataforma ainda não decidiu ligar.
  if (actionKind === "request_checkout" && !checkoutEnabled()) return declaredOutcome("handoff");

  let validatedArgs: RegisterLeadArgs | ProposeMeetingSlotsArgs | ConfirmMeetingSlotArgs | RequestCheckoutArgs | null;
  if (actionKind === "register_lead") validatedArgs = validateRegisterLeadArgs(parsedArguments);
  else if (actionKind === "propose_meeting_slots") validatedArgs = validateProposeMeetingSlotsArgs(parsedArguments);
  else if (actionKind === "confirm_meeting_slot") validatedArgs = validateConfirmMeetingSlotArgs(parsedArguments);
  else validatedArgs = validateRequestCheckoutArgs(parsedArguments);
  if (validatedArgs === null) return declaredOutcome("handoff");

  const key = inFlightBusinessActionKey(tenantId, sessionId, actionKind);
  // Os validadores constroem os campos em ordem fixa. Guardamos só o hash,
  // sem dados de contato. Uma repetição pode vir com outro toolCallId.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([idempotencyKey, agentId, presenterId, generation, validatedArgs]))
    .digest("hex");
  const existing = inFlightBusinessActions.get(key);
  if (existing !== undefined) return existing.fingerprint === fingerprint ? existing.attempt : declaredOutcome("handoff");

  const attempt = admitAndDispatchBusinessAction(tenantId, agentId, sessionId, presenterId, generation, actionKind, toolCallId, validatedArgs, dependencies, expired).finally(() => {
    if (inFlightBusinessActions.get(key)?.attempt === attempt) inFlightBusinessActions.delete(key);
  });
  inFlightBusinessActions.set(key, { fingerprint, attempt });
  return attempt;
}

/**
 * Passo 8: timeout interno de 8s (proposto na ADR-041, a validar contra o
 * timeout real de tool call da Tavus). runBusinessActionToolCall nunca
 * lança para um caminho de negócio esperado (todo outcome declarado é
 * devolvido, nunca um throw); o catch abaixo é só a última rede de
 * segurança para um erro genuinamente inesperado -- garante que esta Server
 * Action SEMPRE devolve um tool_result (Art. 14), nunca deixa a tool call
 * pendurada.
 */
export async function executeBusinessActionToolCall(
  agentId: string,
  commandId: string,
  mode: "video" | "presentation",
  toolName: string,
  toolCallId: string,
  rawArguments: string | Record<string, unknown>,
  dependencies: BusinessActionToolCallDependencies = {},
): Promise<BusinessActionToolCallResult> {
  // An internal rehearsal can never create a real lead, appointment or checkout.
  if (agentId === process.env.MARY_PILOT_AGENT_ID) return declaredOutcome("handoff");
  const resolved = {
    fetchTenantOverview: dependencies.fetchTenantOverview ?? fetchTenantOverview,
    fetchAgents: dependencies.fetchAgents ?? fetchAgents,
    resolveLiveBusinessActionCallContext: dependencies.resolveLiveBusinessActionCallContext ?? resolveLiveBusinessActionCallContext,
    admitBusinessAction: dependencies.admitBusinessAction ?? admitBusinessAction,
    registerBusinessLead: dependencies.registerBusinessLead ?? registerBusinessLead,
    proposeGoogleCalendarMeetingSlots: dependencies.proposeGoogleCalendarMeetingSlots ?? proposeGoogleCalendarMeetingSlots,
    resolveSessionBusinessActionMeetingSlot: dependencies.resolveSessionBusinessActionMeetingSlot ?? resolveSessionBusinessActionMeetingSlot,
    reserveBusinessMeetingSlot: dependencies.reserveBusinessMeetingSlot ?? reserveBusinessMeetingSlot,
    dispatchMeetingReservation: dependencies.dispatchMeetingReservation ?? dispatchMeetingReservation,
    requestBusinessCheckout: dependencies.requestBusinessCheckout ?? requestBusinessCheckout,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutMs = dependencies.timeoutMs ?? INTERNAL_TIMEOUT_MS;
  const deadline = performance.now() + timeoutMs;
  let timedOut = false;
  // O event loop pode processar o retorno do contexto antes de um timer já vencido.
  const expired = () => timedOut || performance.now() >= deadline;
  try {
    return await Promise.race([
      new Promise<BusinessActionToolCallResult>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(declaredOutcome("handoff"));
        }, timeoutMs);
      }),
      runBusinessActionToolCall(agentId, commandId, mode, toolName, toolCallId, rawArguments, resolved, expired),
    ]);
  } catch {
    return declaredOutcome("handoff");
  } finally {
    clearTimeout(timer);
  }
}
