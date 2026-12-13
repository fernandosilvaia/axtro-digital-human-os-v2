"use client";

import { useState } from "react";
import { callRecoveryKey } from "@/app/(app)/agentes/[id]/testar/call-lifecycle";
import { signOut } from "@/lib/actions/auth";

export function RoomSignOut({ tenantId, agentId }: { tenantId?: string; agentId?: string }) {
  const [blocked, setBlocked] = useState(false);
  return <form action={signOut} style={{ marginTop: 20 }} onSubmit={(event) => {
    if (!tenantId || !agentId) return;
    try {
      if (!sessionStorage.getItem(callRecoveryKey(tenantId,agentId,"presentation"))) return;
    } catch {
      // Storage failure also prevents starting a call. Keep sign-out available.
      return;
    }
    event.preventDefault();
    setBlocked(true);
  }}>
    <button className="btn" type="submit">Sair da conta nesta sala</button>
    {blocked && <p role="alert">Confirme o encerramento da chamada antes de sair.</p>}
  </form>;
}
