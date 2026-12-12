# Auditoria do Closer em 12 de dezembro de 2026

Base local `e7d3df1` igual à referência remota consultada no início. M6-04 continua aberto. Recomendo manter a entrada comercial automática de terceiros bloqueada. A prova cobre navegador, jornadas locais, falhas simuladas e PostgreSQL descartável. As integrações pagas e o banco hospedado ficaram intactos.

## Como repetir

- Execute `pnpm --filter @axtro/portal qa:cliente` com Chrome, Supabase local deste projeto em 58421 e a fixture de administrador em `apps/portal/.env.e2e-local.local`. A suíte exige servidor próprio em loopback 3101, falha sem fixture e recusa requisições HTTP externas observadas no contexto do navegador. Guarda cookies só na memória. Cria um agente pausado e uma fonte pendente por rodada no ambiente de teste. Use uma fixture com espaço na cota. Nunca apontar para o hospedado.
- Execute em seguida `pnpm --filter @axtro/portal e2e:public`. Usa o build otimizado, dados sintéticos e a configuração pública em 3102. Não rode os dois servidores na mesma pasta simultaneamente.
- Para as conversas use `node experiments/closer-lab/run.mjs --promptfoo` no ambiente isolado documentado no laboratório. Use os ensaios Priscila sem sinalizadores de gasto. Os resultados comprovam verificações e encadeamento, sem julgar a voz da agente.

## Evidência e limites

| Superfície | Observação | Limite |
|---|---|---|
| Site publicado | [Início](../../artifacts/qa-2026-12-12/01-inicio.jpg), [cadastro](../../artifacts/qa-2026-12-12/02-cadastro.jpg), [login](../../artifacts/qa-2026-12-12/03-acesso.jpg), [recuperação](../../artifacts/qa-2026-12-12/04-recuperar.jpg), [FAQ](../../artifacts/qa-2026-12-12/05-faq.jpg), [preços](../../artifacts/qa-2026-12-12/06-planos-mobile.jpg) e [tela estreita](../../artifacts/qa-2026-12-12/07-inicio-mobile.jpg) | Capturas anteriores ao patch. Abri os quatro itens da FAQ. Não submeti formulários hospedados. |
| Portal autenticado local | 20/20 no Chrome, 74 eventos de clique em controles, zero erros de página e zero tentativas externas registradas. Login, papéis, foco do menu, demo, criar, ativar, pausar, fontes e convites, revogação, planos em nova aba, idioma, perfil inválido, simular proposta, consentimentos, sete slides, reinício, logout. | Contagem inclui repetições. Histórico vazio, sem detalhe real. Não girei credenciais nem efetivei cadastro, pagamento, integração de calendário ou envio externo. |
| Público local | 14/14, inclusive duas larguras, teclado, isolamento, SEO e verificações automatizadas com axe. Painel privado em cinco rotas com axe. | Automação não comprova conformidade total. Em produção sem demo ativa a página oferecia teste antes de assinar. Ajustei chamada e limites de vídeo. Cor do cadastro difere da home, faltava continuidade. |
| Código e dados | 2.385 testes Node, 83 Python, 71 contratos sincronizados. Integrações de banco do núcleo e RLS, Supabase em ordem limpa e ordem hospedada até 0080 e perfil sem governança. Consertei a corrida no teste de liquidação usando uma barreira no lugar de espera fixa. | São reproduções locais. pgvector 0.8.5 com 15 documentos sintéticos, 3/3 perguntas naturais, 2/2 vetoriais e 5/5 exclusões. Não mede precisão na carteira real. |
| Qualidade da IA | Corrigida a compatibilidade do laboratório com Promptfoo 0.125.1 e libSQL. Dez cenários offline passaram, incluindo os negativos que mantêm a promoção bloqueada. O avaliador de seguros tinha 24 referências positivas e negativas, seis diálogos com 50 mensagens e oito referências de busca. | Nada de geração paga, avaliação acústica ou declaração de taxa de vendas. |
| Dependências | Next 16.4.2 passou para 16.4.5, lockfile atualizado. Sete alertas moderados no início e zero no novo levantamento do pnpm. | Resultado do inventário executado, sem garantia permanente. |

## Defeitos corrigidos

- P1. O mesmo turno podia narrar conclusão antes da ferramenta e duas escolhas conflitantes podiam compartilhar sucesso. Agora a fala misturada é suprimida, a identidade da tentativa é comparada e uma nova admissão expirada é rejeitada. O limite de saltos só reinicia com a pessoa.
- P1. O encerramento espera a confirmação remota com mídia local já desligada, inclusive quando a faixa chega tarde. Nova conversa limpa os consentimentos. A remontagem no mesmo processo pode consumir o recibo de parada do comando correspondente.
- P1. Governança confere escopo, titular e pedido. Chat e vídeo conferem a admissão do agente. A reserva preserva a referência no commit. Falha na confirmação do histórico em uma repetição preserva a sala que já pode estar em uso.
- P1. O consumo enviado ao medidor precisa coincidir com o evento validado. Corpo vazio ou divergente não vira confirmação. O retorno do navegador após checkout não prova assinatura. Ver [recibo da Stripe](https://docs.stripe.com/api/billing/meter-event/create?api-version=2025-03-31.basil).
- P1. Falha ao consultar a configuração de seguros impede a geração indevida com roteiro genérico. O rastreamento distingue indisponibilidade de busca vazia. A edição de fontes verifica o conteúdo antes do cadastro, respeita Unicode e informa o limite de 19.936 bytes.
- P2. A ação da demonstração podia regravar o cookie depois de sair. O botão aguarda a resposta pendente e o teste força essa ordem. O painel agora separa rascunho de recurso ativo e a proposta de teste não promete envio. O manual de teste de notificações deixou de apontar para o workflow real.

## Pendências priorizadas para ativação

Achados de código sobre a base auditada. Não representam constatação de vazamento, perda ou cobrança real.

| Prioridade | Área | Prova exigida antes de avançar |
|---|---|---|
| P0 | CRM e transcrição | Vincular consentimento individual por finalidade à admissão e conferir no webhook antes de persistir. Hoje a identificação da IA sozinha não demonstra consentimento. Ver `billion-admission.ts`, `video-session/route.ts` e `api/tavus/webhook/route.ts`. |
| P1 | Revogação e retenção | Serializar emissão e revogação, inclusive sem admissão anterior, e provar bloqueio de 24 h. Atualizar inventário, retenção independente de futuras emissões e prontidão para 0079 e 0080. Não reatribuir identificadores entre empresas. |
| P1 | Custos | Revalidar períodos vencidos e limites na reserva e no despacho, inclusive na mudança do dia UTC. Vincular valor, moeda e sessão na confirmação Connect. Ver 0069 e 0080. Reconciliar reservas antigas com referência divergente e eventos de medidor renomeado. |
| P1 | Disponibilidade | Medir atraso e entregas do worker além do heartbeat. Separar identidade por implantação para não invalidar o processo ativo durante troca. Ver `production-readiness-bootstrap.mjs`, migration 0057 e `api/ready`. |
| P1 | Concorrência | Controle durável por sessão para o limite de turnos de CRM e ações entre processos. O histórico truncado não conta uma sessão inteira. Testar perda de conexão, recarga completa e revogação com sala em andamento. |
| P2 | Conhecimento | Para versões A, B, A distinguir nova revisão de repetição do mesmo comando. Definir operação para contexto revogado que já chegou à sala. |
| P2 | Experiência | Conferir leitor de tela e voz com pessoas, medir interrupção física e latência de áudio. Meta de silêncio p95 abaixo de 250 ms. Comparar a primeira fala com as metas do produto. |

## Experimentos com código aberto

1. Usar o agente [Playwright](https://github.com/microsoft/playwright) com [axe-core](https://github.com/dequelabs/axe-core) já presente e o [Promptfoo](https://github.com/promptfoo/promptfoo) corrigido. Em cada atualização, repetir a mesma conversa mudando apenas o aceite, a recusa ou o recibo. A métrica principal é quantas ações ou afirmações aparecem sem autorização.
2. Comparar a detecção de interrupção do laboratório com [Silero VAD](https://github.com/snakers4/silero-vad) e medir transcrição com [JiWER](https://github.com/jitsi/jiwer). Separar erro de palavras, perda de negações e cortes indevidos em português, inglês e espanhol. Usar amostras sintéticas antes de qualquer áudio consentido.
3. Acrescentar [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci) só às páginas públicas no build local, sem publicar relatórios externos. Acompanhar o tempo até a primeira ação útil e o deslocamento dos elementos no celular. Nenhum provedor adicional foi escolhido.
4. Cruzar perguntas de compreensão com próximos passos verificados. Uma venda marcada sem recibo ou depois de uma recusa vale como falha. Comparar versões por entendimento, reclamações, encaminhamentos autorizados e comparecimento, antes de atribuir melhora de conversão.

## Complemento LIFE-01

O ensaio em três idiomas e a regressão da demo acrescentaram dois casos ao agente de QA. Na rodada integrada, 22 testes locais passaram em Chrome com dados de teste. A suíte registrou 101 interações, zero erros de página e zero requisições externas observadas. O build público passou nos 14 testes em separado. As capturas de [comparação](../../artifacts/qa-2026-12-12/08-comparar.png) e [custos](../../artifacts/qa-2026-12-12/09-custos-mobile.png) recortam o componente. Nenhuma delas registra uma chamada real.

Uma repetição perdeu o primeiro clique ao entrar na demonstração. Agora os comandos só ficam disponíveis com o React carregado. A regressão segura os arquivos JavaScript externos e confere os controles antes e depois de liberá-los. Sem JavaScript algum, a página inicial do servidor de desenvolvimento permaneceu no estado de carregamento. Esse modo não foi validado como utilizável.

O revisor reproduziu aceite genérico liberando agendamento, reconhecimento incorreto de recusas, confirmações verbais sem execução e reapresentação com configuração divergente. Foram acrescentados testes específicos. Em uma nova requisição sem prova da admissão anterior, a sala fica preservada para reconciliação. O bloqueio de entrada externa permanece. Veja o [guia de ensaio e limites](PRISCILA_LAUNCH.md).
