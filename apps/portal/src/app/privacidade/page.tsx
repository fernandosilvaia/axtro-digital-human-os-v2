import { PRIVACY_PATH } from "@/lib/i18n/region";
import { createPageMetadata, SITE_NAME } from "@/lib/site";
import { LegalLanguages } from "../legal-intl";

export const metadata = createPageMetadata({
  title: `Privacidade, ${SITE_NAME}`,
  description: `Como o ${SITE_NAME} trata dados pessoais.`,
  path: "/privacidade",
  languages: PRIVACY_PATH,
});

/**
 * Aviso de privacidade v1: descreve APENAS o que o produto realmente faz
 * hoje, sem promessas genéricas. Sujeito a revisão jurídica formal
 * (PENDENCIAS_EXTERNAS): esta página é transparência operacional, não
 * parecer de advogado.
 */
export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 24px", lineHeight: 1.65 }}>
      <h1 style={{ fontSize: "1.5rem", marginBottom: 8 }}>Aviso de Privacidade</h1>
      <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 8 }}>
        Versão 4 · 19/12/2026 · Este aviso descreve a prática real da plataforma e passará por
        revisão jurídica formal; a versão revisada substituirá esta.
      </p>
      <LegalLanguages kind="privacy" current="pt" />
      <section style={{ display: "grid", gap: 16, fontSize: "0.95rem" }}>
        <p><strong>Quem somos.</strong> O {SITE_NAME} é operado pela Axtro AI
        (contato: fernando@axtroai.com), e permite criar funcionárias digitais de vídeo para
        conversas de vendas.</p>
        <p><strong>O que coletamos.</strong> Dados de conta (e-mail, senha protegida por hash),
        dados do workspace que você cadastra (nome da empresa, agentes, fontes de conhecimento),
        transcrições persistentes somente quando essa finalidade for consentida especificamente e
        registros de uso (tokens de IA, conversas de vídeo) para medição e limites do plano.</p>
        <p><strong>Lia na página inicial.</strong> Ao escolher “Conversar com a Lia”, você autoriza o
        processamento da sua voz por serviços externos para receber respostas em vídeo da IA. Usamos somente o microfone.
        O reconhecimento da fala e a detecção automática do idioma processam o áudio nos Estados Unidos.
        Não habilitamos câmera, análise emocional, gravação nem transcrição persistente nessa experiência.
        Esses serviços podem manter registros técnicos de funcionamento. Não informe dados de clientes ou de pagamento.
        O Portal limita tentativas por endereço de rede em memória e guarda um identificador aleatório,
        o horário e a versão do aceite para controlar o uso. Clique em “Encerrar” para parar a transmissão.
        O limite é de dois minutos. Você também pode pedir uma proposta sem participar da conversa.</p>
        <p><strong>Idioma e preços por país.</strong> O site público existe em português, inglês e espanhol.
        Para abrir no idioma e na tabela de preços do seu país, o Portal consulta o país associado ao seu
        endereço de rede em uma base local, sem enviar o endereço a terceiros e sem guardar o resultado.
        A conversa ao vivo com a Lia recebe só o idioma e a tabela de preços, nunca o seu endereço de rede.
        Se você escolher um idioma no seletor, um cookie guarda só essa escolha por 180 dias. O pedido de contato
        registra o idioma e a tabela de preços exibidos, para a equipe responder na condição que você viu.</p>
        <p><strong>Vídeo de exemplo e pedido de contato.</strong> A reunião na página inicial é uma simulação
        pré-gravada com personagens fictícios gerados por IA. Assistir não ativa sua câmera ou microfone. Quando você solicita uma proposta, informações ou um
        agendamento, usamos seu nome, e-mail e eventual plano de interesse. Para uma conversa com o especialista,
        pedimos telefone, data e horário para agendar a ligação. Na agenda do Portal ficam apenas data, horário, identificador aleatório e instantes de reserva e confirmação. Não exibimos contatos na agenda pública. Nos demais pedidos, perguntamos a empresa. A mensagem segue pelo serviço de e-mail Resend para a
        caixa comercial da Axtro, onde permanece até exclusão manual. O Portal usa limites temporários
        de envio para evitar abuso. O pedido não cria uma conta nem inscreve você em campanhas.</p>
        <p><strong>Conversas no workspace.</strong> As agentes se identificam sempre como IA.
        A conversa em texto opera sem exigir nenhuma finalidade opcional. No workspace, a conversa em vídeo (voz
        e imagem processadas em tempo real para realizar a conversa) hoje exige consentimento
        simultâneo a todas as finalidades opcionais abaixo. Não é possível iniciar uma conversa em
        vídeo consentindo só parte delas; a análise visual ou comportamental é declarada nesse
        consentimento e não é usada para identificação biométrica.</p>
        <p><strong>Histórico de conversa.</strong> Quando você consente a transcrição persistente
        (hoje, sempre junto das demais finalidades opcionais de vídeo), a plataforma retém a
        transcrição da interação para revisão no workspace. A conversa em texto nunca cria esse
        histórico. O acesso ao histórico segue as permissões do workspace.</p>
        <p><strong>Com quem compartilhamos.</strong> A Axtro contrata serviços para hospedar o sistema,
        autenticar usuários, armazenar dados e enviar e-mails. Para as conversas com IA, serviços externos
        processam a voz, o texto e o vídeo necessários para gerar as respostas e transmitir a chamada.
        A transcrição persistente exige consentimento específico. Serviços de reunião externa só recebem
        dados quando a integração está habilitada e há consentimento individual aplicável.
        Para saber quais empresas processam seus dados e com qual finalidade, escreva para
        <a href="mailto:fernando@axtroai.com"> fernando@axtroai.com</a>. Não vendemos dados pessoais.</p>
        <p><strong>Seus direitos (LGPD).</strong> Você pode solicitar acesso, correção ou exclusão
        dos seus dados (incluindo o histórico de conversas) a qualquer momento pelo e-mail
        fernando@axtroai.com. Fontes de conhecimento podem ser revogadas diretamente no portal, com
        efeito imediato (os agentes param de citá-las na hora); a exclusão definitiva dos dados segue
        o pedido formal de disposição de dados da conta, em Configurações.</p>
        <p><strong>Retenção.</strong> Dados da conta permanecem enquanto a conta existir. Quando
        houver consentimento para transcrição persistente, o histórico segue a finalidade consentida
        (sem exclusão automática por tempo ainda); registros de uso são mantidos para auditoria e
        cobrança.</p>
      </section>
      <p style={{ marginTop: 32, fontSize: "0.85rem" }}>
        <a href="/" style={{ color: "var(--accent)" }}>← Voltar ao início</a>
      </p>
    </main>
  );
}
