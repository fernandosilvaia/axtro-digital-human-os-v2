# Backlog de reconciliação de uso de IA

Este runbook cobre a observação de reservas OpenRouter em estado `unknown` no
M5-01. Uma resposta ambígua do provider continua bloqueando novo gasto de IA
do tenant. Tempo não é evidência: não existe TTL, liberação automática ou retry
que limpe a barreira.

## Fronteira disponível no M5-01

- `GET /api/internal/ai-usage` observa somente contadores agregados pelo RPC
  service-only `portal_ai_usage_reconciliation_backlog_service()`.
- O GET exige `Authorization: Bearer <AI_USAGE_RECONCILE_SECRET>`. O segredo
  configurado deve ter no mínimo 24 caracteres e a comparação é feita em tempo
  constante.
- A resposta usa `Cache-Control: no-store`. A telemetria contém somente
  contadores agregados, nunca bearer, IDs, referência da fatura, tenant, actor
  ou corpo.
- `POST /api/internal/ai-usage/manual` está deliberadamente fechado com
  `404 {"error":"not_found"}` e `Cache-Control: no-store`. A rota não lê
  headers ou body e não toca o banco, mesmo quando recebe um bearer válido.

O bearer global é suficiente para observação agregada, mas não representa uma
identidade humana nem prova aprovação independente. Portanto, ele não pode
autorizar uma transição financeira `unknown -> released|committed`.

## Observar o backlog

Configure um segredo aleatório e exclusivo como `AI_USAGE_RECONCILE_SECRET` no
Railway. Não reutilize o segredo do dispatcher de billing nem do reconciler
Tavus/Recall.

```bash
curl --fail-with-body \
  -H "Authorization: Bearer $AI_USAGE_RECONCILE_SECRET" \
  https://closer.axtroai.com/api/internal/ai-usage
```

Resposta exata de sucesso:

```json
{
  "ok": true,
  "backlog": {
    "reserved": 0,
    "providerInFlight": 0,
    "unknown": 1,
    "unknownMaxTokens": 20512,
    "unknownMaxCostUsd": 0.05,
    "oldestProviderInFlightAgeSeconds": 0,
    "oldestUnknownAgeSeconds": 900,
    "receiptCount": 4
  }
}
```

`providerInFlight` e `unknown` não devem ser alterados por inferência ou idade.
Investigue um valor persistente e preserve a fatura e a correlação do provider
no registro restrito do incidente. O endpoint não lista reservas, tenants ou
referências do provider.

## Reconciliação por fatura adiada

Os contratos SQL service-only já distinguem as duas evidências possíveis:

- `provider_invoice_no_charge`, sem tokens ou custo;
- `provider_invoice_usage_confirmed`, com tokens e custo exatos da fatura.

Isso não torna o RPC uma superfície operacional remota. Não invoque o RPC
diretamente para contornar o `404`, não reutilize um segredo de scheduler e não
use `portal_release_ai_usage_service` para uma chamada que cruzou o dispatch
fence.

A exposição remota fica adiada até M5-02 introduzir, antes da mutação:

1. identidade de operador autenticada e autorizada;
2. dupla aprovação independente para a evidência da fatura;
3. receipt append-only ligando operadores, aprovação e fingerprint da
   evidência sem armazenar segredo ou PII em logs;
4. idempotência e replay conflitante fail-closed;
5. auditoria e testes negativos de tenant, abuso e denial of wallet.

Até essa fronteira existir, um `unknown` continua consumindo capacidade. Isso é
degradação segura, não incidente a ser resolvido com liberação manual ad hoc.

## Respostas do GET

| HTTP | `error` | Ação |
|---|---|---|
| `401` | `unauthorized` | Corrigir o bearer de observação. |
| `503` | `not_configured` | Configurar o segredo de observação antes de consultar. |
| `503` | `reconciliation_unavailable` | Verificar logs e disponibilidade do RPC; não assumir backlog zero. |

O POST retorna sempre `404 not_found`, independentemente de configuração,
autenticação ou conteúdo. Qualquer procedimento de reconciliação humana deve
aguardar a fronteira M5-02 descrita acima.

## Diagnóstico de recusas HTTP

As novas recusas HTTP de geração e busca registram apenas o código numérico, por exemplo `provider_rejected_http_401` ou `provider_unavailable_http_503`. Não persistir o corpo, o cabeçalho de autorização ou o texto do usuário. A classificação antiga `provider_rejected` não contém o status original e não admite preenchimento retroativo por inferência.

A verificação de credencial e o extrato administrativo têm permissões distintas. Um teste atual de autenticação e o saldo da conta não comprovam o custo de uma chamada histórica. Para reconciliar, obter evidência individualizada do provedor para a conta, horário UTC e operação em questão, com referência verificável. Não converter um teto de reserva em fatura nem interpretar a ausência em uma listagem parcial como custo zero. Seguir as exigências de aprovação independente descritas acima.

## Piloto da Mary e revisão da consulta recusada

A migração 0085 é uma proposta local. O portal continua com a rota manual fechada. Nenhuma parte desta migração altera a autorização de vídeo ou inicia a Tavus.

O escopo é a consulta de conhecimento recusada entre a criação da sala tentada e a emissão da autorização substituta. Confirmar conta, agente, modelo, horário UTC e vínculo com a tentativa da Tavus que teve ausência comprovada. Resposta de suporte que afirma apenas ausência de registro até o momento da consulta mantém a pendência. Um protocolo não substitui o comprovante final.

- A operação privada do serviço precisa de evidência individual verificada, referência definitiva e SHA-256 do documento armazenado em local restrito. Guardar o original fora do banco e dos logs. O banco valida consistência, limites e vínculos. A autenticidade do documento exige conferência independente.
- O serviço deve preparar a proposta somente depois dessa conferência. O resumo inclui reserva, agente, conta, recibo, referência, documento e valores. Propostas conflitantes são recusadas. Se houver erro, conservar o histórico e interromper o procedimento para revisão.
- Cada administrador precisa comparar o documento original e os dados da proposta em uma sessão própria. A função de voto aceita só o resumo. Ela obtém a identidade da sessão e nunca altera a reserva. A mesma conta de usuário não pode fornecer os dois votos.
- A checagem final exige duas identidades distintas ainda autorizadas. A confirmação de uso precisa caber na reserva e representar o valor exato no livro de custos. Uma repetição idêntica devolve o recibo existente. A divergência mantém o bloqueio.
- A 0085 não expõe uma interface de gestão de comprovantes nem substitui a aprovação do fluxo operacional. Preservar a proibição de invocar diretamente o procedimento financeiro. Sem liberação formal do fluxo, manter a reserva pendente e a rota manual fechada.

A validação local usa apenas dados sintéticos em PostgreSQL temporário, com transação revertida ao fim de cada cenário. Conferir novamente os contadores de conciliação, a versão efetivamente em tráfego e a validade da autorização antes do clique do titular.
