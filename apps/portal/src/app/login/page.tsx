import type { Metadata } from "next";

import { calendarTime } from "@/lib/closers/mary-calendar";
import { LoginForm } from "./login-form";
import { AuthBrand } from "../auth-brand";
import { createPageMetadata, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = createPageMetadata({
  title: `Entrar | ${SITE_NAME}`,
  description: `Entre no workspace do ${SITE_NAME}.`,
  path: "/login",
  noIndex: true,
});

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ confirm?: string; mary_slot?: string; mary_test?: string }>;
}) {
  const { confirm, mary_slot, mary_test } = await searchParams;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <AuthBrand />
        <h1>Entrar</h1>
        <p className="subtitle">Acesse o painel da sua conta.</p>
        {confirm === "1" && (
          <p className="notice" role="status">
            Conta criada. Confirme seu e-mail antes de entrar: enviamos um link de verificação.
          </p>
        )}
        <LoginForm maryTest={mary_test === "1" && mary_slot === undefined} marySlot={calendarTime(mary_slot)} />
        <p className="auth-switch">
          <a href="/recuperar-senha">Esqueceu a senha?</a>
        </p>
        <p className="auth-switch">
          Ainda não tem conta? <a href="/signup">Criar conta</a>
        </p>
      </div>
    </div>
  );
}
