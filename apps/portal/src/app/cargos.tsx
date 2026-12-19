import { RevealOnScroll } from "@/components/reveal-on-scroll";
import type { Locale } from "../lib/i18n/region";
import { roles as en } from "./i18n/en";
import { roles as es } from "./i18n/es";
import "./cargos.css";

// Catálogo de cargos da agente em vídeo. "ready" marca o que entra no ar com
// a implantação padrão. O restante usa o mesmo sistema, com escopo próprio.
const pt = {
  kicker: "Cargos · Uma funcionária de IA em vídeo",
  title: ["Closer hoje. ", "O time inteiro depois."],
  lead: "A agente que fecha vendas pode assumir outros cargos de atendimento em vídeo. Você começa por um, mede o resultado e amplia.",
  ready: "Pronto para piloto",
  project: "Sob projeto",
  groups: [
    {
      name: "Receita",
      roles: [
        { title: "Closer", ready: true, text: "Entra na reunião, apresenta a oferta, responde às objeções com conteúdo aprovado e pede a decisão." },
        { title: "SDR de entrada", ready: true, text: "Atende quem chega pelo site ou pelo anúncio, qualifica com perguntas e encaminha para o vendedor certo." },
        { title: "Demonstradora de produto", ready: false, text: "Mostra o produto no ritmo do cliente, a qualquer hora, e registra as dúvidas que ficaram." },
        { title: "Recuperação de vendas", ready: false, text: "Retoma propostas paradas e reuniões perdidas pelo link que a sua equipe envia." },
        { title: "Renovação e expansão", ready: false, text: "Conversa com clientes antes do vencimento e apresenta o próximo plano." },
      ],
    },
    {
      name: "Clientes",
      roles: [
        { title: "Onboarding", ready: false, text: "Guia o cliente novo nos primeiros passos e confirma o que foi combinado na venda." },
        { title: "Sucesso do cliente", ready: false, text: "Faz as conversas de acompanhamento e registra os sinais de risco para a sua equipe agir." },
        { title: "Suporte de primeiro nível", ready: false, text: "Responde às dúvidas frequentes em vídeo e passa o caso para uma pessoa quando precisa." },
        { title: "Cobrança amigável", ready: false, text: "Lembra o vencimento, explica as opções disponíveis e registra o que foi combinado." },
      ],
    },
    {
      name: "Operação e pessoas",
      roles: [
        { title: "Recepção e agendamento", ready: false, text: "Recebe, entende o motivo do contato, marca e confirma horários." },
        { title: "Triagem de candidatos", ready: false, text: "Faz a primeira conversa com o mesmo roteiro para todos e entrega um resumo ao recrutador." },
        { title: "Treinadora de vendas", ready: false, text: "Seu time ensaia objeções contra a IA antes de falar com o cliente." },
      ],
    },
  ],
  legend: "Pronto para piloto entra no ar com a implantação padrão. Sob projeto usa o mesmo sistema, com escopo, prazo e orçamento próprios.",
  note: "Em setores regulados, como seguros, crédito, saúde e jurídico, a agente explica, coleta informações e agenda. Um profissional habilitado conclui. Em qualquer cargo, ela se identifica como IA e segue apenas o conteúdo aprovado pela sua equipe.",
  cta: "Quero um cargo para a minha empresa",
};
export type RolesCopy = typeof pt;
const copy: Record<Locale, RolesCopy> = { pt, en, es };

export function Roles({ locale = "pt" }: { locale?: Locale }) {
  const t = copy[locale];
  return (
    <section className="landing-section roles" id="cargos" aria-labelledby="roles-title">
      <RevealOnScroll className="section-heading closer-section-heading">
        <span className="section-kicker">{t.kicker}</span>
        <h2 id="roles-title">{t.title[0]}<em>{t.title[1]}</em></h2>
        <p>{t.lead}</p>
      </RevealOnScroll>
      <RevealOnScroll className="roles-groups">
        {t.groups.map(group => (
          <div key={group.name}>
            <h3>{group.name}</h3>
            <ul role="list">
              {group.roles.map(role => (
                <li key={role.title} data-ready={role.ready}>
                  <strong>{role.title}</strong>
                  <span>{role.ready ? t.ready : t.project}</span>
                  <p>{role.text}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </RevealOnScroll>
      <div className="roles-foot">
        <p>{t.legend}</p>
        <p>{t.note}</p>
        <a className="text-link" href="#agendar" data-contact="specialist">{t.cta} <span aria-hidden="true">→</span></a>
      </div>
    </section>
  );
}
