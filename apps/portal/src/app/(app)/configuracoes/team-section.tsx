import type { TeamOverview } from "@/lib/portal-data";

import { InviteForm } from "./invite-form";
import { InviteRevokeButton } from "./invite-revoke-button";
import { MemberRemoveButton } from "./member-remove-button";

const ROLE_LABELS: Readonly<Record<string, string>> = {
  tenant_admin: "Administrador",
  tenant_operator: "Operador",
};

export function TeamSection({ team, isAdmin }: { team: TeamOverview; isAdmin: boolean }) {
  return (
    <section className="card" aria-labelledby="equipe" style={{ gridColumn: "1 / -1" }}>
      <h2 id="equipe" className="section-title">Equipe</h2>

      <div className="records">
        <table className="data" role="table" aria-label="Membros da equipe">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">Membro</th>
              <th role="columnheader" scope="col">Papel</th>
              <th role="columnheader" scope="col">Entrou em</th>
              {isAdmin && <th role="columnheader" scope="col">Ações</th>}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {team.members.map((member) => (
              <tr key={member.user_id} role="row">
                <th scope="row" role="rowheader">
                  {member.email}
                  {member.is_you && <span className="badge badge-neutral" style={{ marginLeft: 8 }}>você</span>}
                </th>
                <td role="cell">
                  <span aria-hidden="true">Papel</span>
                  <span className={member.role === "tenant_admin" ? "badge badge-accent" : "badge badge-neutral"}>
                    {ROLE_LABELS[member.role] ?? member.role}
                  </span>
                </td>
                <td role="cell"><span aria-hidden="true">Entrou em</span><time dateTime={member.joined_at}>{new Date(member.joined_at).toLocaleDateString("pt-BR")}</time></td>
                {isAdmin && (
                  <td role="cell" className="record-actions">
                    {!member.is_you && <MemberRemoveButton userId={member.user_id} memberEmail={member.email} />}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {team.invites.length > 0 && (
        <>
          <h3 className="section-title">Convites pendentes</h3>
          <div className="records">
            <table className="data" role="table" aria-label="Convites pendentes">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">E-mail</th>
                  <th role="columnheader" scope="col">Papel</th>
                  <th role="columnheader" scope="col">Enviado em</th>
                  {isAdmin && <th role="columnheader" scope="col">Ações</th>}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {team.invites.map((invite) => (
                  <tr key={invite.id} role="row">
                    <th role="rowheader" scope="row">{invite.email}</th>
                    <td role="cell">
                      <span aria-hidden="true">Papel</span>
                      <span className="badge badge-warning">{ROLE_LABELS[invite.role] ?? invite.role}</span>
                    </td>
                    <td role="cell"><span aria-hidden="true">Enviado em</span><time dateTime={invite.created_at}>{new Date(invite.created_at).toLocaleDateString("pt-BR")}</time></td>
                    {isAdmin && (
                      <td role="cell" className="record-actions">
                        <InviteRevokeButton inviteId={invite.id} inviteEmail={invite.email} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {isAdmin ? (
        <InviteForm />
      ) : (
        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: 0 }}>
          Somente administradores podem convidar novos membros.
        </p>
      )}
    </section>
  );
}
