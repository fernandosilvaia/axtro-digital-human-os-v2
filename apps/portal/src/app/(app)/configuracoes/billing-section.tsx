import { openBillingPortal, startCheckout } from "@/lib/actions/billing";
import { formatUsdCents, hasNonTerminalSubscription, isPlanId, PLAN_CATALOG, PLAN_ORDER, selfServeCheckoutOpen, type PlanId } from "@/lib/billing/plans";
import type { BillingStatus } from "@/lib/portal-data";
import { SubmitOnceButton } from "./submit-once-button";

const STATUS_LABEL: Record<string, string> = {
  active: "Ativa",
  trialing: "Em teste",
  past_due: "Pagamento pendente",
  canceled: "Cancelada",
  unpaid: "Pagamento recusado",
  incomplete: "Incompleta",
  incomplete_expired: "Expirada",
  paused: "Pausada",
};

const ERROR_MESSAGE: Record<string, string> = {
  plano_invalido: "Plano inválido, escolha um dos planos listados.",
  contratacao_assistida: "Os planos são contratados com a equipe. Veja a tabela do seu país e peça a proposta.",
  apenas_admin: "Só um administrador da conta pode assinar ou gerenciar o plano.",
  nao_configurado: "A cobrança ainda não está configurada neste ambiente. Fale com o suporte.",
  conta_nao_provisionada: "Sua conta ainda não terminou de ser provisionada, recarregue em instantes.",
  ja_assinante: "Não foi possível iniciar outra assinatura. Confira a situação do plano abaixo.",
  cancelado: "Ao sair do checkout, confira a situação do plano antes de tentar novamente.",
  falha_ao_criar_checkout: "Não foi possível abrir o checkout agora. Tente novamente em instantes.",
  checkout_pendente: "Aguarde a atualização do checkout antes de tentar novamente.",
  checkout_conflito: "Confira a tentativa anterior antes de iniciar outra.",
  sem_assinatura: "Não foi possível abrir o gerenciamento. Confira a situação do plano abaixo.",
  falha_ao_ler_status: "Não foi possível ler o status da assinatura agora. Tente novamente.",
  falha_ao_abrir_portal: "Não foi possível abrir o gerenciamento de assinatura agora. Tente novamente.",
};

export function BillingSection({
  billing,
  isAdmin,
  billingSuccess,
  billingError,
}: {
  /** null = leitura de cobrança indisponível agora (o resto da página segue funcionando). */
  readonly billing: BillingStatus | null;
  readonly isAdmin: boolean;
  readonly billingSuccess: boolean;
  readonly billingError: string | null;
}) {
  if (billing === null) {
    return (
      <section className="card" aria-labelledby="plano-conta">
        <h2 id="plano-conta" className="section-title">Plano e cobrança</h2>
        <p style={{ color: "var(--text-muted)", fontSize: "0.88rem", margin: 0 }}>
          As informações de plano estão indisponíveis neste momento. Recarregue a página em instantes,
          o restante das configurações continua funcionando normalmente.
        </p>
      </section>
    );
  }

  // The return URL is only a navigation hint. Chargeability and delivery
  // are not represented by the conversation count in portal_billing_status.
  const currentPlanId = isPlanId(billing.plan_id) && (billing.status === "active" || billing.status === "trialing")
    ? billing.plan_id
    : null;
  const needsAttention = hasNonTerminalSubscription(billing.status);
  const canManage = isAdmin && Boolean(billing.stripe_customer_id);

  return (
    <section className="card" aria-labelledby="plano-conta">
      <h2 id="plano-conta" className="section-title">Plano e cobrança</h2>

      {billingError && (
        <p className="form-error" role="alert" style={{ marginBottom: 14 }}>
          {Object.hasOwn(ERROR_MESSAGE, billingError) ? ERROR_MESSAGE[billingError] : "Não foi possível concluir a operação de cobrança."}
        </p>
      )}

      {currentPlanId ? (
        <CurrentPlanCard billing={billing} planId={currentPlanId} canManage={canManage} />
      ) : needsAttention ? (
        <NeedsAttentionCard billing={billing} isAdmin={isAdmin} canManage={canManage} />
      ) : billingSuccess || billingError === "checkout_pendente" || billingError === "checkout_conflito" ? (
        <p role="status" style={{ color: "var(--text-muted)", fontSize: "0.86rem", margin: 0 }}>
          Ainda não há confirmação da assinatura nesta conta. Se concluiu o pagamento, aguarde a atualização antes de tentar novamente.{" "}
          <a href="/configuracoes" style={{ textDecoration: "underline" }}>Consultar situação do plano</a>
        </p>
      ) : (
        <NoPlanCards isAdmin={isAdmin} />
      )}

      <p style={{ marginTop: 16, fontSize: "0.8rem", color: "var(--text-faint)" }}>
        Precisa de um volume diferente ou contrato anual?{" "}
        <a
          href="mailto:fernando@axtroai.com?subject=Plano%20sob%20medida"
          style={{ color: "var(--accent)", textDecoration: "underline" }}
        >
          Fale com o time
        </a>
        {" · "}
        <a
          href="/precos"
          target="_blank"
          rel="noopener"
          style={{ color: "var(--accent)", textDecoration: "underline" }}
        >
          Ver todos os planos
        </a>
      </p>
    </section>
  );
}

function CurrentPlanCard({ billing, planId, canManage }: { billing: BillingStatus; planId: PlanId; canManage: boolean }) {
  const plan = PLAN_CATALOG[planId];
  const now = Date.now();
  const periodCurrent = billing.current_period_start && billing.current_period_end
    && Date.parse(billing.current_period_start) <= now && now < Date.parse(billing.current_period_end);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
        <strong style={{ fontSize: "1.05rem" }}>{plan.name}</strong>
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
          {formatUsdCents(plan.priceUsdCents)}/mês · {periodCurrent && billing.status ? STATUS_LABEL[billing.status] : "Período a verificar"}
        </span>
      </div>

      <p style={{ color: "var(--text-muted)", fontSize: "0.86rem", margin: 0 }}>
        O plano inclui {plan.includedConversationsPerMonth} conversas por mês.
        {periodCurrent
          ? " Consulte a fatura para conferir o uso cobrado e eventuais excedentes."
          : " Não foi possível confirmar o período atual. Consulte a assinatura ou fale com o suporte."}
      </p>

      {canManage && (
        <form action={openBillingPortal} style={{ marginTop: 12 }}>
          <button type="submit" className="btn btn-ghost" style={{ padding: "9px 16px" }}>
            Gerenciar assinatura (forma de pagamento, faturas, trocar plano ou cancelar)
          </button>
        </form>
      )}
    </div>
  );
}

const NEEDS_ATTENTION_MESSAGE: Record<string, string> = {
  past_due: "Há um pagamento pendente. Verifique a forma de pagamento antes de iniciar novas conversas.",
  unpaid: "A cobrança da sua assinatura falhou e as tentativas automáticas da Stripe se esgotaram. Atualize a forma de pagamento para reativar.",
  paused: "Sua assinatura está pausada. Gerencie pelo Customer Portal para retomar quando quiser.",
  incomplete: "A confirmação do pagamento da sua assinatura ainda não foi concluída. Finalize pelo Customer Portal ou tente novamente.",
};

function NeedsAttentionCard({ billing, isAdmin, canManage }: { billing: BillingStatus; isAdmin: boolean; canManage: boolean }) {
  const message = billing.status !== null ? NEEDS_ATTENTION_MESSAGE[billing.status] : undefined;
  return (
    <div>
      <p style={{ color: "var(--text-muted)", fontSize: "0.86rem", margin: "0 0 14px" }}>
        {message ?? "Sua assinatura precisa de atenção, gerencie pelo Customer Portal."}
        {billing.status ? ` (status: ${STATUS_LABEL[billing.status] ?? billing.status})` : ""}
      </p>
      {canManage ? (
        <form action={openBillingPortal}>
          <button type="submit" className="btn btn-primary" style={{ padding: "9px 16px" }}>
            Gerenciar assinatura
          </button>
        </form>
      ) : (
        <span style={{ fontSize: "0.76rem", color: "var(--text-faint)" }}>{isAdmin ? "Fale com o suporte para regularizar a conta." : "Só um administrador pode gerenciar a assinatura"}</span>
      )}
    </div>
  );
}

function NoPlanCards({ isAdmin }: { isAdmin: boolean }) {
  // D-V2-252: a contratação é por proposta, na tabela do país do cliente.
  if (!selfServeCheckoutOpen()) {
    return (
      <div>
        <p style={{ color: "var(--text-muted)", fontSize: "0.86rem", margin: "0 0 14px" }}>
          Não há um plano ativo nesta conta. Conversas em vídeo exigem um plano ativo,
          um período de teste válido ou uma isenção da plataforma.
        </p>
        <p style={{ color: "var(--text-muted)", fontSize: "0.86rem", margin: "0 0 14px" }}>
          Os planos são contratados com a equipe, por proposta, na tabela do seu país.
          A implantação é cobrada uma única vez, à parte da mensalidade.
        </p>
        <a className="btn btn-primary" href="/precos" target="_blank" rel="noopener"
          style={{ padding: "8px 14px", fontSize: "0.84rem" }}>
          Ver planos e pedir proposta
        </a>
      </div>
    );
  }
  return (
    <div>
      <p style={{ color: "var(--text-muted)", fontSize: "0.86rem", margin: "0 0 14px" }}>
        Não há um plano ativo nesta conta. Conversas em vídeo exigem um plano ativo,
        um período de teste válido ou uma isenção da plataforma.
      </p>
      <div className="grid grid-3" style={{ gap: 12 }}>
        {PLAN_ORDER.map((id) => {
          const plan = PLAN_CATALOG[id];
          return (
            <div key={id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-sm)", padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              <strong style={{ fontSize: "0.92rem" }}>{plan.name}</strong>
              <span className="mono" style={{ fontSize: "1.1rem" }}>{formatUsdCents(plan.priceUsdCents)}<span style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "inherit" }}>/mês</span></span>
              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{plan.includedConversationsPerMonth} conversas incluídas</span>
              {isAdmin ? (
                <form action={startCheckout} style={{ marginTop: "auto" }}>
                  <input type="hidden" name="plan_id" value={plan.id} />
                  <SubmitOnceButton className="btn btn-primary" style={{ width: "100%", justifyContent: "center", padding: "8px 12px", fontSize: "0.84rem" }}>
                    Assinar
                  </SubmitOnceButton>
                </form>
              ) : (
                <span style={{ fontSize: "0.76rem", color: "var(--text-faint)" }}>Só um administrador pode assinar</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
