"use server";

import { fakeProvidersEnabled } from "@/lib/knowledge";
import { isPlanId, PLAN_CATALOG } from "@/lib/billing/plans";
import { fetchAgents, fetchTenantOverview } from "@/lib/portal-data";
import { isRateLimited } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { logEvent } from "@/lib/telemetry";

/** Apenas simulação. Checkout real exige intenção durável e reconciliação próprias. */

export interface ProposalActionState {
  readonly error: string | null;
  readonly done: boolean;
}

const PROSPECT_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendClosingProposal(
  _prevState: ProposalActionState,
  formData: FormData,
): Promise<ProposalActionState> {
  const agentId = String(formData.get("agent_id") ?? "").trim();
  const companyName = String(formData.get("prospect_company") ?? "").trim();
  const prospectEmail = String(formData.get("prospect_email") ?? "").trim();
  const planIdRaw = String(formData.get("plan_id") ?? "");

  if (companyName.length === 0 || companyName.length > 160) {
    return { error: "O nome da empresa precisa ter entre 1 e 160 caracteres.", done: false };
  }
  if (prospectEmail.length === 0 || prospectEmail.length > 255 || !PROSPECT_EMAIL_PATTERN.test(prospectEmail)) {
    return { error: "Informe um e-mail válido para o prospect.", done: false };
  }
  if (!isPlanId(planIdRaw)) {
    return { error: "Plano inválido. Escolha um dos planos listados.", done: false };
  }
  const plan = PLAN_CATALOG[planIdRaw];

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user === null) {
    return { error: "Sua sessão pode ter expirado. Recarregue a página e faça login de novo.", done: false };
  }

  const overview = await fetchTenantOverview();
  if (!overview.provisioned || !overview.tenant?.id) {
    return { error: "Conta ainda não provisionada.", done: false };
  }
  if (overview.role !== "tenant_admin") {
    return { error: "Somente administradores podem simular propostas.", done: false };
  }

  const agents = await fetchAgents();
  const agent = agents.find((candidate) => candidate.id === agentId);
  if (!agent) {
    return { error: "Agente não encontrado nesta conta.", done: false };
  }

  if (isRateLimited(`closing-proposal:${overview.tenant.id}`, 60_000, 6)) {
    return { error: "Muitas propostas em pouco tempo. Aguarde um minuto antes de tentar de novo.", done: false };
  }

  if (!fakeProvidersEnabled()) {
    // ADR-036 exige intent persistida, fence e reconciliação também para uma
    // assinatura iniciada por prospect. Esse fluxo ainda não possui a entidade
    // service-owned; não criar a sessão é mais seguro do que cobrar duas vezes
    // após timeout/retry do Server Action.
    logEvent("closing_proposal_checkout_blocked", { plan_id: plan.id, agent_id: agentId });
    return {
      error: "O checkout de proposta está temporariamente indisponível enquanto finalizamos a proteção de cobrança. Use o fluxo comercial assistido.",
      done: false,
    };
  }

  logEvent("closing_proposal_simulated", { plan_id: plan.id, agent_id: agentId });
  return { error: null, done: true };
}
