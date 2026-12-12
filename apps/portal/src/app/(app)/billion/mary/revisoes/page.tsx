import { isUuidV7 } from "@axtro/domain";
import { notFound } from "next/navigation";
import { calendarAdmin } from "@/lib/closers/mary-calendar";
import { fetchTenantOverview } from "@/lib/portal-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Revisões da Mary | Billion", referrer: "no-referrer" as const };

export default async function MaryReviewsPage() {
  if (!calendarAdmin(await fetchTenantOverview(), process.env.BILLION_INSURANCE_TENANT_ID)) notFound();
  const { data, error } = await (await createClient()).rpc("mary_my_reviews");
  const time = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/New_York" });
  return <div className="space-y-5">
    <h1 className="text-2xl font-semibold">Pedidos de revisão com agente licenciado</h1>
    <p>Últimos 60 pedidos dos seus convites com consulta nas últimas 24 horas. Horário de Nova York.
      Confira o código com o convite na Agenda. Cada pedido indica interesse e não autoriza contato automático ou contratação.</p>
    {error || !Array.isArray(data) ? <p role="alert">Não foi possível consultar os pedidos.</p>
      : !data.length ? <p>Nenhum pedido neste período.</p>
      : <ul className="space-y-3">{data.map(row => isUuidV7(row.invitation_id)
        && Number.isFinite(Date.parse(row.starts_at)) && Number.isFinite(Date.parse(row.requested_at))
        ? <li className="rounded-xl border p-4" key={row.invitation_id}>
          <strong>Consulta em {time.format(new Date(row.starts_at))}</strong>
          <p>Pedido em {time.format(new Date(row.requested_at))}</p>
          <code className="break-all">{row.invitation_id}</code>
        </li> : null)}</ul>}
  </div>;
}
