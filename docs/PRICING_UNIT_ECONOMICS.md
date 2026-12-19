# Unit economics e preço: Axtro Digital Human OS (revisto em 2026-08-13)

> Todo número tem fonte e data. Estimativas de mercado/premissas (razão de fala
> do agente, turnos/minuto) são marcadas como tal, nunca apresentadas como
> medição (Art. 16). Ver também `docs/COST_OPTIMIZATION.md` (inventário de
> tetos já implementados) e o rate card já em produção
> (`database/supabase-only/0017_rate_card.sql`, D-V2-078, 2026-07-22).

## 1. O que realmente custa gerar 1 minuto de conversa em vídeo

| Componente | Custo/min | Fonte | Data |
|---|---|---|---|
| Tavus (replica + STT + percepção + orquestração) | US$ 0,32–0,37 (uso: US$ 0,35) | [tavus.io/pricing](https://www.tavus.io/pricing): Growth US$397/mês/1.250min (US$0,32/min overage), Starter US$59/mês/100min (US$0,37/min overage) | 2026-08-03 |
| ElevenLabs (voz da agente, `eleven_turbo_v2_5`, chave própria) | ~US$ 0,017 | [elevenlabs.io/pricing](https://elevenlabs.io/pricing) US$0,05/1.000 chars (Turbo/Flash) × ~750 chars/min de fala × ~45% do tempo de call com a agente falando (estimativa) | 2026-08-03 |
| OpenRouter (cérebro, Claude Haiku 4.5) | ~US$ 0,014 | Rate card do repo (US$1/US$5 por 1M tokens in/out) × ~5.000 tokens de entrada/turno (prompt de vídeo ~10,4k chars medido + blocos de contexto) × ~2,5 turnos/min (estimativa) | rate card 2026-07-22 |
| **Total: vídeo sob demanda / portal** | **~US$ 0,38/min** (faixa 0,36–0,43) | soma acima | |
| + Recall.ai (reunião externa, `web_4_core` + transcript) | US$ 0,60/h de bot + US$ 0,15/h de transcrição | [Output Media](https://docs.recall.ai/docs/stream-media): `web_4_core` PAYG US$0,60/h; [usage](https://docs.recall.ai/docs/calculating-usage): runtime inclui waiting room. O adapter limita waiting room/no-one-joined a 5min, recording/non-recording a 30min e permission-denied a 1min; a reserva conservadora permanece 40min = US$0,50 | 2026-08-13 |
| **Total: reunião externa (Zoom/Meet/Teams)** | **até US$ 13,40 por conversa de 30min** | topo do vídeo (30 × US$0,43) + reserva Recall de 40min (US$0,50) | |

**Achado real desta análise**: o custo do ElevenLabs não entra em `cost_events`
hoje: é pago com chave própria (`ELEVENLABS_API_KEY`) fora do ledger. A
margem real é um pouco menor do que o painel mostra. Candidato de correção
futura: logar esse custo também (ou aceitar a imprecisão por ser ~4% do
custo total do minuto).

### Custo de uma call de referência (12 minutos)

**~US$ 4,55** (faixa US$ 4,30–5,15): este é o número mais importante da
análise: **uma conversa de vídeo custa ~10-15× o que custa um e-mail ou
mensagem de LinkedIn** que ferramentas de "AI SDR" tradicionais mandam. A
estrutura de custo deste produto se parece mais com telefonia/API de vídeo
medida (tipo Twilio) do que com SaaS de texto.

## 2. O efeito dos planos mínimos dos providers (importa MUITO em baixo volume)

Tavus e ElevenLabs cobram por PLANO com minutos/créditos incluídos, não por
uso puro desde a primeira unidade. Em baixo volume, o custo EFETIVO por
minuto é muito maior que a tabela acima:

| Cenário | Plano Tavus | Uso real | Custo efetivo/min |
|---|---|---|---|
| 1 piloto testando (20 calls × 12min = 240min/mês) | Growth US$397/mês | 240min | **US$ 1,65/min** |
| 5 clientes ativos (100 calls × 12min = 1.200min/mês) | Growth US$397/mês | 1.200min | US$ 0,33/min |
| 20 clientes ativos (400 calls × 12min = 4.800min/mês) | Growth + overage | 4.800min | ~US$ 0,34/min |

**Implicação prática**: até acumular volume agregado (todos os tenants
somados) perto de ~150–200 min/mês, vale ficar no plano **Starter** do Tavus
(US$59/mês) + Recall/ElevenLabs pay-as-you-go, e só migrar pra Growth
quando o uso real justificar, evita pagar US$397/mês por um punhado de
chamadas de teste durante o piloto controlado.

## 3. Referência de mercado (ferramentas comparáveis, levantado 2026-08-03)

| Categoria | Faixa de preço | Por quê não serve de âncora direta |
|---|---|---|
| AI SDR (texto: e-mail/LinkedIn), AiSDR, Reply.io Jason, Salesforge | US$250–900/mês entrada, US$1.500–3.000/mês médio | [artisan.co](https://www.artisan.co/blog/how-much-does-an-ai-sdr-cost-pricing-compared-to-human-sdrs), [whitespacesolutions.ai](https://www.whitespacesolutions.ai/content/ai-sdr-pricing-guide-2026): custo marginal por lead é ~zero (mensagem de texto); o nosso não é |
| AI SDR enterprise, 11x, Artisan | US$1.500–10.000+/mês | mesmos, mas com mais volume/features |
| API de avatar/vídeo pura (sem wrapper SaaS) | US$0,10–0,37/min | [veed.io](https://www.veed.io/learn/best-avatar-apis): confirma a ordem de grandeza do nosso custo Tavus isolado |

**Leitura**: nosso produto tem diferenciação real (presença em vídeo ao
vivo, leitura comportamental, entra em reunião de verdade) que justifica
preço na faixa média de AI SDR, mas a estrutura de custo NÃO permite
"ilimitado" barato como os concorrentes de texto fazem. Preço tem que
carregar metragem de uso.

## 4. Catálogo vigente: conversas incluídas + overage por conversa

> **Situação em 2026-12-19 (D-V2-252).** Este catálogo por conversa, em dólar, nunca teve
> assinante nem checkout iniciado e está fechado para novas assinaturas. O catálogo comercial
> é a tabela regional da seção 8, contratada por proposta. Os números abaixo continuam sendo
> o contrato do motor de cobrança (`apps/portal/src/lib/billing/plans.ts`) e só voltam a ser
> oferecidos com decisão registrada e `BILLING_SELF_SERVE_CHECKOUT=open` no serviço.

Preço em USD (custos são 100% USD-denominados, evita a margem sangrar com
câmbio; ofereça fatura em BRL como conversão de referência, não como preço
nativo, e com cláusula de reajuste cambial se faturar em BRL).

Desde D-V2-101, a unidade faturável implementada é **conversa**, não minuto:
o sistema ainda não reconcilia duração real com invoice. O adapter Tavus fecha
cada conversa em no máximo 30 minutos; por isso o preço flat do overage precisa
suportar o pior caso inteiro, inclusive reunião externa.

| Plano | Preço/mês | Conversas incluídas | Overage/conversa | Custo variável modelado a 30min | Margem variável no pior caso |
|---|---|---|---|---|---|---|
| **Piloto** | US$ 497 | 7 | **US$ 30** | até US$ 13,40 | **55,33%** |
| **Crescimento** | US$ 1.497 | 30 | **US$ 30** | até US$ 13,40 | **55,33%** |
| **Escala** | US$ 3.997 | 85 | **US$ 30** | até US$ 13,40 | **55,33%** |

Reunião externa (Recall) conta no mesmo pool: ela é usada como cenário
conservador: topo da faixa total documentada de US$0,43/min mais a reserva
Recall `web_4_core` + transcript inteira de 40 minutos (US$0,50), mesmo que
a conversa Tavus termine em 30 minutos. A conta versionada em
`apps/portal/src/lib/billing/plans.ts` é:

`(US$30 - (30 × US$0,43 + US$0,50)) ÷ US$30 = 55,33%`.

Uma sala Tavus começa a gerar custo antes de existir prova de entrega humana.
M5-01 limita essa exposição a três efeitos no total entre `held` e efeitos
despachados sem ativação por tenant/período; a transição de um estado ao outro
não reabre uma vaga. No pior envelope de 30 minutos, isso limita o custo
modelado não faturável a `3 × US$11,10 = US$33,30` por
período, sem consumir o orçamento de conversas ativadas nem bloquear overage
legítimo. É um guardrail de custo estimado; a tarifa real ainda deve ser
reconciliada com a fatura Tavus.

**Por que o preço anterior foi corrigido**: os valores de US$14/US$12/US$10
por conversa só preservavam margem numa chamada média de 12 minutos. No teto
real de 30 minutos, o plano Escala teria margem variável negativa. O preço
único de US$30 mantém pelo menos 55% em todas as combinações testadas de
plano × superfície × duração suportada.

Esta é margem **modelada**, não invoice-grade. Não inclui impostos, taxas de
pagamento, Railway/Supabase, suporte, capacidade ociosa dos planos mínimos nem
desconto negociado. O gate de Stripe live continua humano: antes de ativar,
os três Prices metered precisam ser recriados/atualizados e seus IDs revistos.

**Referência, o que um flat ilimitado exigiria**: se algum dia quiser
oferecer "ilimitado" (linguagem de marketing), o teto de uso justo tem que
ficar perto de `preço ÷ US$0,38`. Num plano de US$497/mês isso é ~1.300
min/mês (~109 calls). Acima disso a conta vira prejuízo.

## 5. Enquadramento por valor (para a conversa comercial, não só custo)

Um plano Crescimento (US$1.497/mês, 30 conversas) custa menos que UM SDR
júnior por semana. Se o ticket médio do cliente for de alguns milhares de
dólares por venda fechada, uma única venda influenciada já paga o plano do
ano inteiro, é o mesmo enquadramento que a HubSpot usou ao lançar preço
por lead qualificado (~US$1/lead) em vez de por assento.

## 6. O que este documento NÃO tem (honestidade estrutural, Art. 16)

- **CAC e LTV reais**: não existe cliente pagante ainda, qualquer número
  aqui seria inventado. Framework para quando houver dados: meta LTV:CAC
  ≥ 3:1, payback ajustado à margem bruta < 12 meses. Revisitar depois dos
  primeiros 3–5 clientes do piloto.
- **Taxa negociada com providers**: os preços acima são de tabela pública
  (list price), igual ao rate card já em produção: a taxa negociada real
  (se/quando houver volume pra negociar) deixa a margem melhor do que aqui.
- **Custo de infra fixa** (Railway, Supabase, domínio): baixo e não medido
  isoladamente nesta análise: soma poucas centenas de dólares/mês no
  estágio atual, imaterial frente aos planos de provider de IA.

## 7. Próximos passos sugeridos

1. Reprovisionar os Prices metered de teste para **US$30/conversa**, validar
   lookup keys e só então promover IDs novos. Stripe live permanece gate
   humano (ver `docs/NEEDS_CONNECTION.md`).
2. Manter Tavus no plano Starter até o uso agregado passar de ~150min/mês;
   migrar pra Growth quando compensar.
3. Considerar logar o custo do ElevenLabs em `cost_events` pra o painel de
   custo refletir a margem real, não só Tavus+OpenRouter.
4. Depois dos primeiros clientes pagantes, substituir as estimativas de
   "turnos/minuto" e "razão de fala do agente" por números medidos reais.

## 8. Closer por assinatura: tabela regional e margem (2026-12-19)

> Esta seção cobre o piloto do Closer vendido no site (planos por franquia de
> conversas). As seções 1 a 7 descrevem o catálogo anterior em dólar por
> conversa, que continua no sistema de cobrança e **diverge** desta tabela.
> A tabela desta seção foi aprovada pelo responsável em 2026-12-19. Alinhar o
> catálogo de cobrança a ela continua pendente e passa por gate humano. Fonte dos números de tabela:
> `apps/portal/src/lib/lia/offer.ts` (`CATALOG`). Preços de fornecedor são de
> tabela pública, levantados em 2026-12-18.

### 8.1 Custo por minuto de conversa

| Componente | Custo/min | Base |
|---|---|---|
| Vídeo da agente | US$ 0,12 | minuto adicional do plano de vídeo de US$ 299/mês com 2.000 min e 5 conversas simultâneas (US$ 0,15/min dentro da franquia). O plano de US$ 999/mês com 8.000 min sai a US$ 0,125/min |
| Voz, modelo e sala | US$ 0,05 | estimativa, sem medição própria |
| Reconexões e desperdício | 10% | estimativa |
| **Total usado na trava de margem** | **US$ 0,187** | `COST_PER_MINUTE_USD` |

Câmbio de referência R$ 6,00 por dólar (`REFERENCE_BRL_PER_USD`), conservador
de propósito. Dólar comercial em 16/12/2026: R$ 5,77.

### 8.2 Tabela e margem variável

Franquias iguais nos três mercados: Essencial 75 min, Comercial 245 min,
Equipe 490 min, Operação dedicada 1.800 min. Margem variável = receita menos
custo de minutos, com a franquia inteira usada. A coluna "60% de uso" mostra o
caso em que o cliente usa 60% da franquia. A última coluna desconta imposto e
taxa de pagamento estimados (Brasil 10% + 3,99%, América Latina 6% + 4,4%,
Estados Unidos 2,9%), com 100% de uso.

| Mercado | Plano | Mensalidade | Preço/min | Margem 100% | Margem 60% | Após imposto e taxa |
|---|---|---|---|---|---|---|
| Brasil | Essencial | R$ 397 | R$ 5,29 | 78,8% | 87,3% | 64,8% |
| Brasil | Comercial | R$ 897 | R$ 3,66 | 69,4% | 81,6% | 55,4% |
| Brasil | Equipe | R$ 1.597 | R$ 3,26 | 65,6% | 79,3% | 51,6% |
| Brasil | Operação dedicada | R$ 5.000 | R$ 2,78 | 59,6% | 75,8% | 45,6% |
| América Latina | Esencial | US$ 79 | US$ 1,05 | 82,2% | 89,3% | 71,8% |
| América Latina | Comercial | US$ 179 | US$ 0,73 | 74,4% | 84,6% | 64,0% |
| América Latina | Equipo | US$ 319 | US$ 0,65 | 71,3% | 82,8% | 60,9% |
| América Latina | Operación dedicada | US$ 997 | US$ 0,55 | 66,2% | 79,7% | 55,8% |
| Estados Unidos | Essential | US$ 197 | US$ 2,63 | 92,9% | 95,7% | 90,0% |
| Estados Unidos | Commercial | US$ 447 | US$ 1,82 | 89,8% | 93,9% | 86,9% |
| Estados Unidos | Team | US$ 797 | US$ 1,63 | 88,5% | 93,1% | 85,6% |
| Estados Unidos | Dedicated operation | US$ 2.497 | US$ 1,39 | 86,5% | 91,9% | 83,6% |

Minuto extra: R$ 2,50 (margem 55,1%), US$ 0,50 na América Latina (62,6%) e
US$ 1,25 nos Estados Unidos (85,0%). Implantação única: R$ 990, US$ 199 e
US$ 990 no piloto; R$ 5.000, US$ 997 e US$ 2.500 na Operação dedicada. A
implantação remunera horas de configuração (roteiro, objeções, base de
conhecimento, avatar e voz próprios, testes). Não há medição de horas ainda.

Por que o Brasil não é dólar vezes seis: US$ 197 convertidos dariam cerca de
R$ 1.180 no plano de entrada. A R$ 397 o Brasil paga o equivalente a US$ 69 e
ainda fica acima do piso de margem. O excedente brasileiro (R$ 2,50) é o item
mais apertado da tabela, a 0,1 ponto do piso.

Trava: `tests/ui/portal-i18n.test.mjs` falha se qualquer plano ou minuto extra
ficar abaixo de 55% de margem variável (`MINIMUM_VARIABLE_MARGIN`).

### 8.3 Custo fixo e ponto de equilíbrio

Fixo mensal estimado em US$ 449 (plano de vídeo de US$ 299 mais cerca de
US$ 150 de hospedagem, banco e domínio, não medidos). Com cliente no plano
Comercial usando 60% da franquia, a contribuição depois de imposto e taxa é de
cerca de R$ 613 no Brasil, US$ 407 nos Estados Unidos e US$ 133 na América
Latina. O fixo se paga com 5 clientes no Brasil, 2 nos Estados Unidos ou 4 na
América Latina.

### 8.4 A alavanca principal: minutos em pool

O plano de vídeo cobra por franquia. Comprar um plano por cliente desperdiça
os minutos não usados. Em pool, o plano de 2.000 min atende cerca de 13
clientes Comercial a 60% de uso, e o de 8.000 min atende cerca de 54. O limite
real passa a ser o número de conversas simultâneas (5 no plano de US$ 299), não
os minutos.

Operação dedicada no Brasil a R$ 5.000, câmbio de R$ 5,77:

| Modelo de custo | Custo/mês | Margem | Por sócio (50/50) | 100 clientes, por sócio |
|---|---|---|---|---|
| Proposta de 12/2026: plano de vídeo dedicado por cliente | R$ 2.968 | 40,6% | R$ 1.016 | R$ 101.600 |
| Pool, franquia inteira usada | R$ 2.722 | 45,6% | R$ 1.139 | R$ 113.900 |
| Pool, 60% da franquia usada | R$ 1.945 | 61,1% | R$ 1.528 | R$ 152.800 |

As linhas de pool incluem suporte de R$ 80 e 13,99% de imposto e taxa de
cartão. O suporte de R$ 80 por cliente é fino para uma operação de R$ 5.000 e
tende a ser o primeiro custo a estourar.

### 8.5 O que falta para estes números virarem medição

- Uso real da franquia por cliente. Tudo acima de 60% é hipótese.
- Custo real de voz, modelo e sala por minuto, hoje estimado em US$ 0,05.
- Regime tributário e alíquota efetiva no Brasil. Os 10% vêm da proposta e o
  Simples Nacional pode passar disso conforme a faixa.
- Horas reais de implantação e de suporte por cliente.
- CAC, churn e LTV. Não há cliente pagante. Cenário ilustrativo, não medição:
  Comercial no Brasil com contribuição de R$ 613 e cancelamento de 5% ao mês
  daria LTV perto de R$ 12 mil e CAC máximo de R$ 4 mil na regra de 3 para 1.
