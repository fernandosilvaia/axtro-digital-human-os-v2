import type { Metadata } from "next";
import "../lists.css";

import { getActiveTenantDataGovernanceDisposition, type ActiveDataGovernanceDispositionResult } from "@/lib/actions/data-governance-disposition";
import { fetchGoogleCalendarConnection, type GoogleCalendarConnectionContext } from "@/lib/google-calendar/connection";
import { fetchBillingStatus, fetchTeam, fetchTenantOverview } from "@/lib/portal-data";
import { SITE_NAME } from "@/lib/site";
import { BillingSection } from "./billing-section";
import { CalendarSection } from "./calendar-section";
import { DataGovernanceSection } from "./data-governance-section";
import { TeamSection } from "./team-section";
import { TenantProfileForm } from "./tenant-profile-form";

export const metadata: Metadata = { title: `Configurações, ${SITE_NAME}` };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    billing_success?: string; billing_error?: string; calendar_status?: string; calendar_error?: string;
    governance_status?: string; governance_error?: string;
  }>;
}) {
  const {
    billing_success: billingSuccess,
    billing_error: billingError,
    calendar_status: calendarStatus,
    calendar_error: calendarError,
    governance_status: governanceStatus,
    governance_error: governanceError,
  } = await searchParams;

  let overview;
  let team;
  try {
    [overview, team] = await Promise.all([fetchTenantOverview(), fetchTeam()]);
  } catch {
    return (
      <div className="error-banner" role="alert">
        Não foi possível carregar as configurações agora. Recarregue a página; se persistir, contate o suporte.
      </div>
    );
  }

  // A leitura de cobrança degrada SOZINHA: uma falha aqui (RPC de billing
  // indisponível, ambiente sem a migration 0026) não pode derrubar perfil,
  // equipe e convites junto, só o card de plano mostra o aviso.
  let billing = null;
  try {
    billing = await fetchBillingStatus();
  } catch {
    billing = null;
  }

  // Mesma degradação isolada da cobrança acima: uma falha aqui (RPC
  // indisponível, ambiente sem a migration 0052) nunca derruba o resto da
  // página, só o card do Google Calendar mostra o aviso.
  let calendarConnection: GoogleCalendarConnectionContext | null = null;
  if (overview.tenant) {
    try {
      calendarConnection = await fetchGoogleCalendarConnection(overview.tenant.id);
    } catch {
      calendarConnection = null;
    }
  }

  // Mesma degradação isolada das duas leituras acima: a RPC exige
  // `tenant_admin` (outcome `unauthorized` pra qualquer outro papel, nunca
  // uma exceção), então uma falha de transporte aqui também nunca derruba
  // o resto da página, só o card de governança de dados mostra o aviso.
  let dataGovernance: ActiveDataGovernanceDispositionResult = { outcome: "service_unavailable" };
  try {
    dataGovernance = await getActiveTenantDataGovernanceDisposition();
  } catch {
    dataGovernance = { outcome: "service_unavailable" };
  }

  const tenant = overview.tenant;
  const isAdmin = overview.role === "tenant_admin";

  return (
    <>
      <header className="records-heading">
        <div>
          <h1>Configurações</h1>
          <p>As preferências da conta se aplicam a todos os agentes.</p>
        </div>
      </header>

      {tenant ? (
        <div className="grid account-settings">
          <nav aria-label="Seções das configurações">
            <a href="#perfil-conta">Perfil</a>
            <a href="#equipe">Equipe</a>
            <a href="#plano-conta">Cobrança</a>
            <a href="#google-calendar">Agenda</a>
            <a href="#governanca-de-dados">Privacidade</a>
          </nav>
          <section className="card" aria-labelledby="perfil-conta">
            <h2 id="perfil-conta" className="section-title">Perfil da conta</h2>
            {isAdmin ? (
              <TenantProfileForm
                key={tenant.id}
                legalName={tenant.legal_name}
                defaultLanguage={tenant.default_language}
                defaultTimezone={tenant.default_timezone}
              />
            ) : (
              <p style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>
                Somente administradores podem editar o perfil da conta.
                <br />
                <strong style={{ color: "var(--text)" }}>{tenant.legal_name}</strong> · {tenant.default_language} · {tenant.default_timezone}
              </p>
            )}
          </section>

          <section className="card" aria-labelledby="dados-tecnicos">
            <h2 id="dados-tecnicos" className="section-title">Dados técnicos</h2>
            <dl className="account-details">
              <TechRow label="ID da conta" value={tenant.id} />
              <TechRow label="Identificador" value={tenant.slug} />
              <TechRow label="Região de dados" value={tenant.home_region} />
            </dl>
            <p className="record-notice">
              O suporte e as integrações usam estes dados. A região é definida na criação da conta.
            </p>
          </section>

          <TeamSection team={team} isAdmin={isAdmin} />

          <BillingSection
            billing={billing}
            isAdmin={isAdmin}
            billingSuccess={billingSuccess === "1"}
            billingError={billingError ?? null}
          />

          <CalendarSection
            connection={calendarConnection}
            isAdmin={isAdmin}
            calendarStatus={calendarStatus ?? null}
            calendarError={calendarError ?? null}
          />

          <DataGovernanceSection
            active={dataGovernance}
            isAdmin={isAdmin}
            governanceStatus={governanceStatus ?? null}
            governanceError={governanceError ?? null}
          />
        </div>
      ) : (
        <div className="records-empty">
          <h2>Conta em preparação</h2>
          <p>Volte para a visão geral para concluir a configuração inicial.</p>
          <a className="btn btn-ghost" href="/dashboard">Ir para a visão geral</a>
        </div>
      )}
    </>
  );
}

function TechRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="mono">{value}</dd>
    </div>
  );
}
