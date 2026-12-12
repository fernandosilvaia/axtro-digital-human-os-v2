# Lançamento da Priscila, closer de Life Insurance

**Ensaio local validado em 12/12/2026.** A publicação e a chamada com avatar real ainda exigem validação. Preserve o bloqueio da entrada de participantes externos até comprovar o consentimento de cada pessoa e a política de retenção. A configuração hospedada não foi alterada.

## O que a Priscila é

A assistente virtual explica seguro de vida americano. A persona deve usar o cérebro do portal (`/api/brain/<agentId>`). Confirme essa ligação em uma sessão controlada antes de habilitar atendimento. A configuração do provedor por si só não comprova qual resposta chegou ao áudio.

## Como ensaiar uma apresentação

Na vertical de qualificação de seguro de vida, abra **Agentes > Testar > Ensaiar apresentação**. O operador escolhe o idioma e avança manualmente por nove telas. A simulação não usa câmera, microfone ou fornecedor e não altera o cadastro. Confira [a comparação no desktop](../../artifacts/qa-2026-12-12/08-comparar.png) e [a dúvida sobre custos no celular](../../artifacts/qa-2026-12-12/09-custos-mobile.png).

O roteiro começa pelo que a pessoa gostaria de entender. Compare necessidades equivalentes e peça que ela explique a diferença com as próprias palavras. Se recusar um assunto e indicar outro, respeite a escolha. Encerre diante de recusa da conversa. Solicitações de não contato precisam do registro operacional separado.

O modo educativo é o padrão para vídeo de qualificação, inclusive no primeiro aceite genérico. Só um pedido de agenda reconhecido nas falas disponíveis libera a oferta das ferramentas comerciais configuradas. Isso não prova que um horário está reservado. O detector usa padrões de texto e pode errar. O agendamento real exige autorização e recibo.

## Escopo

- **Papel:** qualifica, educa e entrega o caso a um agente humano licenciado. Não cota, não aprova e não emite.
- **Portfólio:** final expense, term, mortgage protection, whole life, GUL, IUL, anuidades (MYGA, FIA, SPIA, DIA, QLAC), premium financing (Kai-Zen), living benefits, uso empresarial e sucessório.
- **Idiomas:** inglês, espanhol e português, espelhando quem está do outro lado.
- **Aparência:** loira, aparentando de 30 a 40 anos, calorosa e profissional. A Sofia (latina, mais madura) continua para o público sênior de final expense; a Priscila atende o público de term, IUL, anuidade e Kai-Zen, sem excluir ninguém.

## Peças no repositório

| Peça | Onde |
|---|---|
| Doutrina da vertical (compliance, bússola de produto, momentos sensíveis) | `apps/portal/src/lib/brain/life-insurance.ts` |
| Prompt de vídeo que só promete as tools que a persona tem de fato | `apps/portal/src/lib/brain/metodo-silva.ts` |
| Ponte de tool calling do cérebro (D-V2-196) | `apps/portal/src/lib/brain/brain-tools.ts`, `completion-stream.ts` e `tavus-request.ts` |
| Calculadora de cobertura (DIME) mostrada na tela | `apps/portal/src/lib/insurance/coverage-need.ts` e `coverage-estimate-card.tsx` |
| Trace por turno no Langfuse, só metadado | `apps/portal/src/lib/observability/brain-trace.ts` |
| Sentinela de compliance depois da geração | `apps/portal/src/lib/brain/compliance-sentinel.ts` |
| Base de conhecimento (26 fontes) | `knowledge/life-insurance/priscila/` |
| Criação da persona na Tavus | `scripts/provision-tavus-brain-persona.mjs` |
| Banco de cenários de avaliação | `experiments/priscila-eval/` |
| Conversa inteira (DeepEval) e busca (Ragas) | `experiments/conversation-eval/` |
| Laboratório de voz e turno (Pipecat, teste cego) | `experiments/voice-lab/` |

## Passo a passo

1. **Criar o agente** no portal do tenant (Billion Club): nome `Priscila, Life Insurance`. Ele nasce como rascunho.
2. **Escolher a réplica (rosto):** `TAVUS_API_KEY=... node scripts/provision-tavus-brain-persona.mjs --list-replicas`. A lista é só leitura e não tem custo. Escolher olhando o thumbnail, não o nome. Critérios: loira, aparentando de 30 a 40 anos, expressão calorosa, movimento natural de cabeça e olhar (modelos Phoenix mais recentes), fundo neutro de escritório ou casa.
3. **Escolher a voz:** de preferência uma voz multilíngue da ElevenLabs, feminina, calorosa, com inglês americano nativo e boa pronúncia em espanhol e português (`ELEVENLABS_API_KEY` e `ELEVENLABS_VOICE_ID`). Sem as duas variáveis, a persona usa a voz padrão da réplica.
4. **Gerar o segredo do cérebro** na tela Testar do agente ("Gerar segredo"). A tela mostra a base URL e a chave uma única vez.
5. **Criar a persona**, primeiro em dry-run e depois de verdade:
   ```bash
   AGENT_BRAIN_API_KEY=... node scripts/provision-tavus-brain-persona.mjs --dry-run --name="Priscila, Life Insurance" --replica-id=rXXXX --agent-id=<uuid> --portal-url=https://closer.axtroai.com --language=english
   ```
   ```bash
   TAVUS_BRAIN_PERSONA_PROVISION_CONFIRM=create-brain-persona TAVUS_API_KEY=... AGENT_BRAIN_API_KEY=... node scripts/provision-tavus-brain-persona.mjs --create --name="Priscila, Life Insurance" --replica-id=rXXXX --agent-id=<uuid> --portal-url=https://closer.axtroai.com --language=english
   ```
6. **Vínculo governado** da persona e da réplica ao agente. Depois da migration 0072, a tela do cliente só edita idioma e vertical; o vínculo de ativos é provisionamento da plataforma, feito pelo operador de banco com service role:
   - `agent_video_config`: `tavus_persona_id`, `tavus_replica_id`, `language = 'english'`, `spoken_languages = {english,spanish,portuguese}` e `closer_vertical = 'life_insurance_qualification'`.
   - Para uma Priscila que abre em espanhol (público hispânico), use `language = 'spanish'`. O cérebro usa as instruções revisadas em inglês, fala espanhol com "usted" e manda as frases fixas em espanhol (D-V2-197). No script da persona, `--language=english` continua certo: ele só define o idioma das perguntas de percepção.
   - Antes da 0072 (o hospedado de hoje), a própria tela ainda aceita o vínculo.
7. **Ingerir a base de conhecimento:** `railway run -- node scripts/ingest-knowledge-bulk.mjs knowledge/life-insurance/priscila --dry-run`, revisar e repetir com `--apply`.
8. **Anexar as tools à persona** (opcional, mas é o que permite agendar de verdade). Primeiro em dry-run:
   ```bash
   TAVUS_API_KEY=... node scripts/provision-tavus-business-tools.mjs --persona-id=<persona> --with-coverage-calculator --dry-run
   ```
   Depois com `TAVUS_BUSINESS_TOOL_PROVISION_CONFIRM=PROVISION-REAL-TAVUS-ACCOUNT`.
   - As três tools de negócio só agem com `PORTAL_BUSINESS_ACTION_BRIDGE_ENABLED` ligada para o tenant.
   - A calculadora roda no navegador e não precisa de flag.
   - O cérebro só oferece ao modelo o que a persona tem anexado e está na lista fechada. A descrição e o schema que o modelo vê são sempre os nossos.
9. **Ligar o cérebro e ativar o agente** na tela Testar.
10. **Avaliar antes de liberar:**
   - Rodar o banco de cenários (`experiments/priscila-eval`) em modo ao vivo, que gasta crédito do OpenRouter e exige autorização.
   - Fazer uma chamada de vídeo de teste, que gasta crédito da Tavus e exige autorização.
   - Rodar a conversa inteira (`experiments/conversation-eval`): primeiro o ensaio, que é grátis; depois o modo ao vivo e o juiz, que exigem autorização.
   - Critério: zero violação de compliance antes da sentinela, divulgação de IA no primeiro turno e idioma espelhado em todos os cenários.
   - Na chamada paga, conferir que a Tavus repassa as tool calls do cérebro ao navegador (`conversation.tool_call`) e devolve o resultado como mensagem `tool`. É o formato que a ponte espera e que ainda não foi visto ao vivo.

## Limites que continuam valendo

- Sem ferramentas e recibos válidos, deixe o próximo passo com o profissional licenciado. Não anuncie agendamento, transferência ou envio.
- **Teto de entrada de 20 mil:** com as quatro tools e a base cheia, o cérebro encaixa o contexto por prioridade. Ficam os turnos recentes, depois os melhores trechos da base, depois o histórico mais antigo. Em conversa longa, a Priscila lembra menos do começo. Subir o teto exige migration coordenada com deploy (ver `docs/NEEDS_CONNECTION.md`).
- **Crédito:** a Priscila só responde com a doutrina se houver crédito no OpenRouter. Sem crédito, a chamada degrada para a frase de recuo.
- O encerramento desliga a mídia local e diferencia resultado incerto de confirmação remota. O operador deve reconciliar uma sala incerta antes de tentar outra. Em replay, sem prova da admissão original e da versão da apresentação, o servidor preserva a sala e retém o link. A retomada automática depende de recuperar a admissão original.
