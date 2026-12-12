import type { ReactNode } from "react";
import styles from "./room.module.css";

export function MaryRoom({ children, demo = false, portrait = true, action, organization }: {
  children: ReactNode; demo?: boolean; portrait?: boolean; action?: ReactNode; organization?: string | undefined;
}) {
  return (
    <main className={styles.room} id="conteudo">
      <header className={styles.bar}>
        <div className={styles.identity}>
          {organization ? <strong className={styles.organization}>{organization}</strong> :
            <a href="/" aria-label="Axtro, página inicial"><span className="brand-mark" aria-hidden="true">A</span>Axtro</a>}
          <span>Seguro de vida</span>
        </div>
        {action}
      </header>
      <div className={portrait ? styles.layout : styles.live}>
        {portrait && <div className={styles.portrait}>
          <div className={styles.portraitCaption}>
            <span>{demo ? "Demonstração guiada" : "Consulta agendada"}</span>
            <strong>Mary</strong>
            <p>Assistente de IA</p>
          </div>
        </div>}
        <div className={styles.panel}>{children}</div>
      </div>
      <footer className={styles.foot}>
        <span>{demo ? "Simulação local. Sem câmera, microfone ou gravação." : "Atendimento educativo por IA. Sem contratação nesta sala."}</span>
        <a href="/privacidade" rel="noreferrer" target="_blank">Privacidade</a>
      </footer>
    </main>
  );
}
