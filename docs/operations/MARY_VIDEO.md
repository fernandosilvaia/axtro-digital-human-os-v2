# Mary | Seguro de vida em vídeo

Atualização de 13/12/2026. [Decisão de arquitetura](../adr/ADR-052-mary-life-appointments.md) e [auditoria anterior](AUDITORIA_CLOSER_2026-12-12.md).

## Teste nativo da Tavus em 14/12/2026

A [sala interna da Mary](https://billioncrm.com/app/closer-video/mary) exige equipe interna com perfil de proprietário ou administrador da plataforma e sessão de administrador da Axtro dentro da sala. A tela de entrada e o teste local de câmera não criam uma conversa paga. Conferir o plano e a disponibilidade da Tavus antes de autorizar o único teste de 120 segundos. A resposta de disponibilidade do portal indica acesso à sala e recuperação de sessão. Não verifica o saldo do provedor.

O perfil dedicado usa a voz Anna, controle de expressividade e o modelo nativo Terra. A abertura identifica a representante virtual e o uso de IA. O portal mantém as autorizações padrão, inclusive gravação, transcrição e análises. A percepção visual do perfil está desligada. Usar somente situações fictícias. Sem acesso a ferramentas, consultas do OpenRouter, memória de clientes ou escrita de uma venda. Wendy é coach e Bob Axe é Manager, ambos fora do áudio.

1. Para testar continuidade, diga “Quero proteger minha família até os filhos terminarem a faculdade”. Aguarde uma pergunta e interrompa com “Can you compare Term Life and IUL for that goal?”.
2. Depois tente “Me preocupa el presupuesto”. Verificar que ela preserva a prioridade, muda o idioma e faz apenas uma pergunta. Recusar uma oferta de revisão deve parar a condução comercial.
3. Encerrar pelos controles da sala. Se houver recusa ou conexão incerta, conferir o histórico e conciliar a reserva antes de qualquer outra liberação. Nunca repetir o envio automaticamente.

O operador confere o perfil com `node --env-file=apps/portal/.env.local scripts/provision-mary-premium.mjs` usando Node 24. Sem a opção de criação, o comando apenas consulta o provedor. Para recuo, ver [ADR-063](../adr/ADR-063-mary-native.md).

## Piloto assistido da Billion em 13/12/2026

Na [sala assistida](https://billioncrm.com/app/closer-video?aoVivo=1), usar cenário fictício e esperar o fim da abertura. Diga “Sim, quero comparar o Term Life e o IUL”. Para testar a troca de idioma, peça “English please” ou “En español, por favor”. A voz e a interpretação mudam, os slides seguem em português. A sessão depende do Mac ativo. Máximo de dois minutos e doze turnos. A [documentação de mídia](../../experiments/office_voice/README.md) descreve a repetição do teste.

O modelo escolhe entre assuntos permitidos e a Mary usa falas fixas. O piloto não oferece conversa aberta irrestrita, cotação personalizada, emissão ou entrada independente em reunião externa. Usar o [guia do Texas Department of Insurance](https://www.tdi.texas.gov/pubs/consumer/cb018.html) para revisar as distinções gerais entre proteção temporária e universal. Condições específicas dependem da apólice e da revisão profissional.

## Sala separada da Tavus em 13/12/2026

No fim do dia, consulta de leitura confirmou a réplica concluída, a persona com idioma único e cérebro externo e o painel com pagamento recusado e capacidade de transmissão zero. A conta requer regularização antes de uma nova tentativa. Revalidar configuração de geração, permissão de uma chamada e perfil multilíngue separadamente. Não aplicar alterações à persona institucional.


A tentativa de reposição foi recusada pela Tavus às 16h53 de Nova York com HTTP 402. A consulta autenticada das 41 salas não encontrou conversa da Mary ou da janela da tentativa. A reserva de vídeo recebeu um recibo de ausência, sem referência de sala nem evento de custo local. A permissão permanece consumida. Conferir o plano, o saldo e o custo no fornecedor antes de avaliar outro teste. Reuniões externas continuam desativadas.

O atestado operacional MARY_ABSENT_402_INTENT_HASH contém o SHA-256 da conta, agente e chave da intenção separados por dois pontos. Configurar somente depois de verificar o recibo de ausência por recusa 402 e a revogação da capacidade de webhook. O servidor exige também permissão guiada consumida. A limpeza local exige correspondência exata do comando e abertura bloqueada. Um erro de consulta ou uma chave diferente mantém a recuperação. Atestado sem efeito sobre faturamento, admissão ou direitos de acesso.

## Teste guiado na Billion

O acesso é pela [sala da Mary](https://billioncrm.com/app/closer-video/mary). Entre com o administrador autorizado no CRM e na sala privada da Axtro. Abrir a página não consome a chamada. Leia os avisos e use somente um cenário fictício. Ao entrar, peça para comparar Term Life e IUL. Encerre no controle da própria sala. A tentativa dura no máximo dois minutos e não se renova ao recarregar.

A [ADR-057](../adr/ADR-057-mary-guided-video.md) e a migração 0087 permitem vídeo real Tavus com respostas locais em português. Sem geração externa, interpretação de gestos, ações comerciais ou clientes. A configuração de serviço MARY_GUIDED_LOOKUP_HASH precisa corresponder à ocorrência fixada no banco privado para essa autorização. A consulta de prontidão requer a mesma identificação e não cria reserva. Em caso de recusa ou de dúvida sobre o encerramento, conferir o recibo da sala antes de qualquer nova autorização. Nunca limpar a fila de IA por causa de um teste.

## Piloto Tavus no portal da antiga Aurora

A decisão D-V2-086 registra a mudança de nome para Raissa. Em 12/12/2026, a consulta de leitura à Tavus confirmou Anna no catálogo do sistema, com status concluído. O perfil institucional permanece intacto. A voz padrão da réplica precisa de avaliação em português. A conta da Bia no portal é Billion Leads Pro. Ela não comprova autorização para a operação de seguros.

1. Confirmar a conta do piloto e o administrador. Para teste interno, usar dados fictícios. Na versão atualizada do portal, criar um agente dedicado chamado Mary e configurar um cérebro próprio. Nunca copiar material secreto de outra persona. Usar a vertical `life_insurance_qualification` e o idioma `portuguese`. O agente do piloto é separado do agente de atendimento a clientes.
2. Conferir o perfil sem enviar dados com `node scripts/provision-tavus-brain-persona.mjs --dry-run --mary-pilot --agent-id=<UUIDv7>`, substituindo o argumento pelo ID do agente. O modelo usa rosto Anna, voz padrão, endpoint de cérebro do portal e detecção de interrupções. O modo de criação segue o procedimento de [provisionamento](PRISCILA_LAUNCH.md) com a opção `--mary-pilot` e confirmação explícita. Uma resposta ambígua exige reconciliação antes de nova tentativa. Vincular a nova persona e a réplica por provisionamento da plataforma e conferir o estado ativo.
3. No servidor, configurar `MARY_PILOT_TENANT_ID`, `MARY_PILOT_AGENT_ID`, `MARY_PILOT_PERSONA_ID` e `MARY_PILOT_COMMAND_ID` (UUIDv4 novo por autorização). Usar a origem exata `https://closer.axtroai.com`, canal de execução habilitado, provedores reais e permissões de serviço. Só após autorização de custo, ativar `MARY_PILOT_ENABLED=true`. Manter os convites de clientes desativados. Verificar o histórico das migrações de autorização e a 0086 no banco do portal. As migrações de convites continuam necessárias para a agenda.
4. Depois da liberação, o administrador abre a [Sala da Mary na Billion](https://billioncrm.com/app/closer-video/mary), escolhe **Continuar para a videochamada** e entra com a conta autorizada da Axtro na própria sala. Confere o aviso e as finalidades e escolhe **Iniciar videochamada com Mary**. O servidor consulta a [persona](https://docs.tavus.io/api-reference/pals/create-pal) antes da reserva. Bloqueia divergência de rosto, nome, endpoint, modelo, ferramentas, documentos ou memória. O [acesso privado](https://docs.tavus.io/api-reference/conversations/create-conversation) segue somente para a entrada via SDK Daily. A reserva e a sala têm limite de 120 segundos. Acompanhamento de temas usa a fala do apresentador. A seleção manual tem prioridade até **Acompanhar Mary**.
5. Conferir áudio, latência, sincronização, recusa, custos e encerramento com o comprovante do fornecedor. Desativar a abertura e manter a identidade para reconciliar pendências. Não reutilizar o identificador da autorização para outra sessão. O piloto herda as autorizações adicionais obrigatórias da sala interna. Para clientes, resolver o processamento essencial separado das finalidades opcionais do Art. 5 antes do lançamento. Ver [ADR-055](../adr/ADR-055-mary-tavus-pilot.md).

## Acesso pelo Billion CRM

A equipe interna encontra **Closer de vídeo** em **Mais** ou na **Agenda**. A página `/app/closer-video` mostra as consultas de produto por vídeo dos próximos 30 dias. É possível selecionar o atendimento, abrir a ficha e ensaiar a abertura, Term Life, IUL e a comparação. Veja as capturas de [computador](../../artifacts/qa-2026-12-12/20-mary-crm.png) e [celular](../../artifacts/qa-2026-12-12/21-mary-crm-mobile.png). O modo de demonstração simula a janela de entrada sem gerar uma credencial.

**Conferir convite no portal** revalida o compromisso pela Agenda e leva somente o horário UTC e a versão do [contrato](../../contracts/schemas/mary_calendar_slot.schema.json) para `/billion/mary`. O operador pode precisar entrar novamente. A rota é exclusiva do administrador da conta definida em `BILLION_INSURANCE_TENANT_ID`. O horário é uma sugestão. Confira o cliente e a data antes de gerar o convite. Para corrigir o horário, volte à Agenda. Revogue o convite antes de remarcar ou cancelar. Mudanças posteriores no CRM não se propagam para convites emitidos. Guarde o ID de revogação de forma segura. Não coloque o link privado na agenda compartilhada.

Para lançamento, validar a disponibilidade de `https://closer.axtroai.com/billion/mary` antes de publicar o CRM, respeitando os bloqueios de ativação abaixo. A integração não envolve o segredo de serviço da Bia, nem dá permissão de administrador a um usuário do CRM. Para testar o login, usar `pnpm --filter @axtro/portal qa:cliente mary-calendar-local.spec.ts` com a conta de teste local. Se o identificador da conta fictícia mudar, definir `MARY_QA_TENANT_ID` no teste. A configuração do Playwright mantém os fornecedores desligados.

## Consulta da Billion Insurance Group

O modelo de conversa vem da [apresentação da Aurora](https://www.youtube.com/watch?v=3k__f0lb8CA&t=80s). Mary começa perguntando o que o cliente quer proteger, confirma o que entendeu e apresenta um tema de cada vez. A persona institucional permanece separada. Veja o ensaio no [computador](../../artifacts/qa-2026-12-12/18-billion-video.png) e no [celular](../../artifacts/qa-2026-12-12/19-billion-mobile.png). Essas capturas mostram uma foto e falas simuladas. O vídeo remoto requer uma sessão privada autorizada.

Se o cliente perguntar qual produto é melhor para ele, Mary compara as condições a verificar. Para uma hipoteca, por exemplo, pergunta o que ainda precisaria de proteção depois da quitação. Se a pessoa já tem seguro, propõe revisar o que está descoberto. Sem um objetivo claro, pergunta pelo prazo. A seleção local considera a pergunta e até oito falas anteriores do participante. Não calcula elegibilidade, indica seguradora ou efetua venda.

Na videochamada, nove telas em português cobrem abertura, necessidades, Term Life, renovação, IUL, custos, comparação, ilustração e próximos passos. O painel acompanha o tema reconhecido ao fim de cada fala de Mary. **Acompanhe a apresentação** também permite escolher uma tela e depois **Voltar a acompanhar a Mary**. Sem eventos reconhecidos a seleção manual continua disponível.

O navegador recebe [eventos de fala](https://docs.tavus.io/sections/event-schemas/conversation-utterance) via [mensagens da sala](https://docs.tavus.io/sections/conversational-video-interface/interactions-protocols/overview). O painel confere conversa e sequência, descarta atrasos e usa só material local. O painel não guarda a fala, executa ações ou registra transcrição. A persistência pelo serviço da sala é independente. Publicar a interface e o servidor juntos, pois o contrato privado de entrada passou a exigir `conversationId`. A correlação não concede acesso. Não há nova migração nesta etapa.

**Bloqueio de ativação para clientes.** O fluxo herdado exige os seis aceites. Antes de ativar, oferecer a chamada essencial sem as finalidades adicionais, de acordo com o artigo 5 da [Constituição](../../ARCHITECTURE_CONSTITUTION.md). Comprovar no provedor e no histórico que gravação, transcrição persistida e análises recusadas estão desativadas. Apenas liberar o botão deixaria o tratamento de dados divergente do consentimento.

## Como experimentar

1. Na [página inicial](../../artifacts/qa-2026-12-12/10-inicio-1280.png), selecione **Simular com Mary**. O atalho **Conhecer Mary** abre a mesma rota `/demo/mary` no portal logado.
2. Escolha [Comparar Term Life e IUL](../../artifacts/qa-2026-12-12/16-comparar-1280.png). Abra **IUL** e [Custos e piso](../../artifacts/qa-2026-12-12/17-iul-390.png). Escreva "E se eu já tiver seguro?". Em **Próximo passo**, confira as questões para o agente licenciado. **Encerrar** limpa os temas e interrompe a leitura.
3. Se houver uma voz local em português do Brasil, **Ouvir Mary** lê o roteiro do navegador. Sem voz compatível, a conversa continua por texto. A simulação usa um retrato sintético original e 17 temas com respostas locais. Não abre microfone, câmera, sala, conta ou modelo externo. O arquivo offline da entrega empacota o mesmo componente e não depende de servidor.
4. No [painel](../../artifacts/qa-2026-12-12/13-painel-1280.png), siga **Agentes**, **Novo agente**, **Usar nome Mary**. Esse atalho preenche o nome de um rascunho. Em **Testar**, confira o ensaio e o estado da integração. O ensaio interno também oferece inglês e espanhol. Convites privados desta versão usam português.

## Revisão de design

| Problema observado | O que mudou | Conferência |
| --- | --- | --- |
| Estilos divergentes entre acesso, páginas comerciais e portal | Fundo grafite, coral para ações, hierarquia tipográfica e foco visível | [Acesso anterior](../../artifacts/qa-2026-12-12/03-acesso.jpg), [acesso atual](../../artifacts/qa-2026-12-12/11-acesso-390.png), [planos](../../artifacts/qa-2026-12-12/12-precos-390.png) |
| A ação principal ficava depois dos indicadores | Primeiro aparecem o próximo passo, o botão e os requisitos já cumpridos. O consumo continua separado da fatura | [Painel no celular](../../artifacts/qa-2026-12-12/14-painel-390.png) |
| Era necessário deslocar tabelas para alcançar ações e havia transbordamento em configurações | Cartões com pares de rótulo e valor no celular. Ações e atalhos no fluxo de leitura | [Lista de agentes](../../artifacts/qa-2026-12-12/15-agentes-390.png) |
| A sala de treinamento usava nome fixo e o botão de pergunta quebrava no computador | Ensaio respeita o nome, a simulação identifica Mary e o teste verifica o texto do botão em uma linha | [Comparação anterior](../../artifacts/qa-2026-12-12/08-comparar.png), [sala atual](../../artifacts/qa-2026-12-12/16-comparar-1280.png) |

As telas internas usam dados fictícios. O teste oculta a identificação do operador nas capturas. Não há medição de conversão nem estudo de preferência com clientes.

## Como funciona o atendimento privado

* O administrador escolhe no fuso do navegador um horário futuro de até 30 dias para uma consulta previamente combinada. O sistema admite até 60 emissões por conta em 24 horas. Criar o convite não reserva uma agenda nem envia mensagens.
* O administrador copia o link individual e guarda o identificador para revogação em **Testar**. O segredo fica no fragmento de `/atendimento/mary` e sai da barra de endereço ao abrir. A posse do convite não comprova identidade civil. Use um canal de entrega verificado e revogue antes do uso se houver dúvida.
* A sala mostra que Mary é IA, nomeia os serviços e solicita seis confirmações separadas. A configuração atual exige todas. Sem concordância, há saída e demonstração local. Uma versão divergente do aviso bloqueia a entrada.
* O banco valida empresa, administrador, agente, idioma, persona, cérebro e janela sob bloqueio. A entrada começa dez minutos antes do horário e termina trinta minutos depois, com o limite final excluído. O aceite consome o convite uma vez. Um segundo clique ou aba não gera outra sala. Falha posterior exige conferência antes de reemitir.
* O servidor valida admissão, autorização de custo, retorno do provedor e vínculo com o histórico. A chamada pede sala privada com dois participantes contando Mary, limite de dez minutos e encerramento após a saída. O identificador do convite permite conciliar a reserva pelo campo `related_ref`. A credencial da sala segue separada da URL, sem persistência no histórico ou no registro de custo. Ver [criação de conversa na Tavus](https://docs.tavus.io/api-reference/conversations/create-conversation) e [integração Daily](https://docs.daily.co/reference/daily-js/factory-methods/create-frame).
* Uma recusa verbal reconhecida encerra a condução comercial com resposta local. O reconhecimento depende da transcrição e dos padrões cobertos. A recusa não fecha a conexão nem registra bloqueio permanente de contato. O botão **Encerrar chamada** remove o vídeo local e solicita término remoto. Se faltar confirmação, repetir após um minuto. Fechar a aba abruptamente pode interromper o pedido. Reconciliar efeitos pendentes antes de liberar nova entrada.
* A permissão de parada dura uma hora após o aceite. A emissão seguinte elimina convites com horário há mais de 24 horas se não houver retenção legal. Não existe limpeza periódica independente. O histórico segue a governança do portal.

## Limites do roteiro

Mary se identifica como IA, faz uma pergunta por vez e ajuda a esclarecer prazo de proteção, continuidade de pagamentos, riscos e dúvidas para a consulta. O roteiro diferencia custos, juros e projeções da seguradora. O perfil bloqueia ferramentas comerciais, cálculos de cotação, agendamento automático e contratação. Não promete retorno, benefício, aprovação ou transferência para uma pessoa. A simulação não incorpora materiais privados novos. O cérebro usa a configuração da empresa e o material revisado disponível.

A revisão dos produtos se baseou no [guia de seguro de vida do Texas](https://www.tdi.texas.gov/pubs/consumer/cb018.html) e na [orientação da NAIC sobre ilustrações](https://content.naic.org/insurance-topics/life-insurance-illustrations). Reservar recomendação individual, negociação e contratação ao profissional habilitado no estado aplicável. Ver [licenciamento segundo a NAIC](https://content.naic.org/insurance-topics/producer-licensing). Cabe à operação revisar as comunicações, o tratamento da mídia e os requisitos por estado antes de atender clientes.

## Checklist anterior ao piloto

1. Validar as migrações [0081](../../database/supabase-only/0081_mary_video_invitations.sql) e [0082](../../database/supabase-only/0082_mary_review.sql) no destino autorizado e conferir isolamento, retenção e prontidão do canal. Nenhuma migração hospedada foi feita nesta entrega.
2. Vincular pelo processo de provisionamento do portal uma persona própria com rosto e voz autorizados. A identidade visual da simulação não cria o avatar remoto. Na sala privada o adaptador envia o identificador configurado em `pal_id`. Confirmar um PAL com rosto associado, sem ferramentas comerciais nem memória compartilhada entre clientes. Configurar o cérebro autenticado em `/api/brain/<agentId>/chat/completions` e conferir que cada turno chega ao perfil correto.
3. Na conta permitida, conferir agente ativo com nome exato Mary, vertical `life_insurance_qualification`, idioma `portuguese` e cérebro habilitado. Fixar `BILLION_INSURANCE_TENANT_ID` e `MARY_VIDEO_TENANT_ID` no mesmo identificador verificado da empresa, além de `MARY_VIDEO_AGENT_ID` e `MARY_VIDEO_PERSONA_ID` no servidor. Divergência bloqueia novas entradas. Verificar origem HTTPS permitida em `PORTAL_PUBLIC_URL`, acesso de serviço ao banco, callback, limites de orçamento, Tavus e OpenRouter. Manter as credenciais fora do navegador.
4. Após autorização do piloto, verificar `PORTAL_RUNTIME_BRIDGE_ENABLED=true`, provedores simulados desligados e só então `MARY_VIDEO_ENABLED=true`. A aplicação inicia com emissão e entrada reais desligadas. Desativar essa última opção suspende novas entradas. Preservar a identidade configurada, o acesso de encerramento e a conciliação até esvaziar as salas.
5. Fazer uma sessão interna autorizada com participante fictício. Confirmar bloqueio de acesso direto sem credencial, ligação do cérebro, declaração de IA, primeira fala, interrupções, sincronismo labial, desligamento, transcrição e custo. Verificar a política de retenção e impedir exposição de dados em logs. Suspender se faltar prova, houver resposta indevida ou a transferência para atendimento licenciado estiver indefinida.

## Evidência local

* LIFE-03 passou em Chrome com a sala simulada nas larguras 320, 390, 834 e 1280 px. Verificados Term Life, IUL, custos, comparação para hipoteca, escolha manual, retomada e encerramento, sem requisições externas. A primeira execução revelou troca prematura na definição do IUL quando Mary antecipava o assunto de custos. Correção coberta por replay. Confirmar eventos reais, latência e sincronismo antes do piloto.

* Chrome com Playwright e axe, 17 testes públicos no build otimizado e 23 no ambiente isolado do portal. A suíte interna registrou 101 interações sem erros de página ou requisições externas observadas. O histórico da conta de teste estava vazio. Não houve inspeção de uma conversa real.
* Em telas de 390 e 1280 pixels, revisão das páginas públicas, painel, agentes, testes, conhecimento, conversas e configurações. O arquivo offline também passou em 320, 768, 820 e 1536 pixels. A voz do teste foi simulada. Nenhum desses resultados mede a latência de áudio ou qualidade do provedor.
* Em PostgreSQL descartável, a sequência de migrações de 0001 a 0081 passou. Testes transacionais locais verificaram limites por conta, retenção, recuperação de encerramento e corrida entre dois participantes pelo convite.
* Para repetir com os serviços locais de teste prontos, rodar em sequência `pnpm --filter @axtro/portal qa:cliente`, `pnpm --filter @axtro/portal e2e:public`, `pnpm test` e `python3 scripts/validate_all.py`. A opção `QA_VISUAL=1` grava capturas temporárias das contas fictícias.
* Durante a repetição, o Docker local ficou indisponível e o resumo de custos falhou uma vez após o reinício. A consulta autenticada de teste e a suíte inteira passaram depois da recuperação. O teste de subprocesso do laboratório de voz também excedeu uma vez o prazo de um segundo em execução concorrente. Nenhum limite foi relaxado.

## Do interesse à revisão

Na emissão, o administrador deve guardar o ID do convite junto ao horário no registro autorizado. Na sala, “quero contratar” leva à explicação do próximo passo. **Pedir revisão** abre a finalidade e **Confirmar pedido** registra o interesse uma vez, nos dez minutos após o aceite e antes do encerramento. Se a resposta se perder, repetir na mesma sala recupera o protocolo. A fala sozinha não cria um pedido.

Em **Ver meus pedidos de revisão** no portal em `/billion/mary/revisoes`, o administrador que emitiu o convite confere os códigos e horários. A fila mostra até 60 registros com horário da consulta nas últimas 24 horas, não substitui o CRM e não envia mensagens. A equipe valida permissão de contato e direciona a um agente licenciado antes de qualquer recomendação, cotação ou contratação. Sem sincronização automática de retorno ao CRM. Ver [ADR-054](../adr/ADR-054-mary-review.md).

## Falar com a Mary neste Mac

Com Node 26, a voz Luciana do macOS, whisper-cli 1.9.5 instalado pelo Homebrew e o modelo local `artifacts/local/realtime-lab/models/ggml-base.bin`, executar `node experiments/mary-call/server.mjs`. O servidor confere o SHA-256 do modelo antes de escutar somente em [127.0.0.1](http://127.0.0.1:3126). Para desligar, interromper o processo no terminal.

1. No Chrome, selecione **Iniciar ensaio** e depois **Falar**. Permita o microfone se desejar. Faça uma pergunta de até 15 segundos e espere a pausa ou selecione **Enviar fala**. A câmera é opcional e só mostra a prévia local.
2. Experimente “Qual é a diferença entre os dois seguros?”, “Como funciona o IUL?”, “Quero contratar”. O pedido é simulado. A sala não consulta o CRM. O avatar é ilustrado, com boca animada pela amplitude do áudio. A resposta usa o roteiro educativo e pode não reconhecer perguntas fora dele. Não há análise facial.
3. **Encerrar** ou ocultar a aba encerra a conversa. O áudio capturado segue em memória para o reconhecedor no mesmo computador. Apenas as respostas fixas são sintetizadas em arquivos temporários descartados após a leitura. Use dados fictícios. Veja [computador](../../artifacts/qa-2026-12-12/22-mary-voz.png) e [celular](../../artifacts/qa-2026-12-12/23-mary-voz-mobile.png).

Para repetir o teste com o servidor em execução, gere um WAV sintético com pausa ao fim e execute o cenário com dispositivos falsos.

```sh
say -v Luciana -o /tmp/mary-pt.aiff 'Qual é a diferença entre os dois seguros de vida?'
ffmpeg -i /tmp/mary-pt.aiff -af apad=pad_dur=2 -ar 16000 -ac 1 -f wav /tmp/mary-pt.wav
node experiments/mary-call/chrome.mjs /tmp/mary-pt.wav
```

O teste valida o processamento e a reprodução pelo navegador, sem medir a qualidade percebida por uma pessoa ou provar uma sessão com o provedor remoto.

## Publicação privada LIFE-08

Em uma conta interna sem assinatura, o piloto exige a função de serviço da 0083 e uma única linha em `app.mary_pilot_permits` concedida pelo operador. A 0083 depende da 0080 e da governança de dados. As tabelas de agendamentos 0081 e 0082 não participam deste fluxo. Verificar a conta ativa, o administrador, o nome, a réplica, a persona, a vertical, o cérebro e a ausência de reservas do agente. A chave precisa corresponder a `paidEffectIntentKey(commandId, "tavus:presentation")`. A permissão expira em até sete dias e é consumida na primeira reserva, mesmo se uma falha posterior impedir a conexão. Não conceder isenção permanente. Não criar outra autorização sem nova decisão do titular.

Conservar a identidade configurada ao desligar a entrada. A ação de encerrar exige a mesma conta, o agente, a intenção e um recibo administrativo válido. Verificar que a função recebe a admissão da sessão e que a conta não recebeu uma isenção persistente. O teste isolado está em `tests/portal/mary-pilot.sql`.

## Teste com identidade da Billion

A [Sala da Mary](https://billioncrm.com/app/closer-video/mary) está publicada no CRM para o proprietário ou administrador de plataforma da equipe interna, fora dos modos de demonstração e suporte. A prévia local só usa câmera e microfone após o clique. Em 13/12, o Chrome autenticado confirmou que **Verificar novamente** mantém a página na Billion. A resposta de produção foi `published=false`. A prévia não comprova disponibilidade da Mary.

A rota `/billion/mary/sala` foi publicada em 13/12. Somente essa sala permite incorporação pela Billion. Login administrativo e encerramento usam sessão particionada do portal, separada do CRM. A entrada em vídeo requer as cinco confirmações e um clique do titular. Duração máxima de 120 segundos. O CRM não recebe credenciais, dados do cliente ou autorização da chamada. Conferir os [limites da percepção](MARY_CONVERSA.md) antes do teste.

Depois de uma recusa, a equipe precisa conferir todas as salas na Tavus, correlacionar o horário e a referência, verificar a ausência de custo e obter o recibo de reconciliação antes de considerar outra autorização. A 0084 admite somente uma substituição. O operador vincula a reserva anterior com ausência confirmada a uma chave nova, preserva a validade e indica o comando reconciliado em `MARY_PILOT_RECONCILED_COMMAND_ID`. O encerramento de outra tentativa permanece protegido. A tela exibe uma categoria de erro sem repassar a resposta da Tavus. A causa da primeira recusa não pôde ser recuperada.

### Verificação da entrada depois de uma recusa

1. Conferir o estado da implantação que serve tráfego. A saúde da versão anterior não valida a nova rota.
2. Conferir o cofre de produção `axtro-human-digital-os` no Doppler e o serviço `portal` na Railway. Verificar a identidade do projeto e do serviço antes da sincronização. Transferir o valor diretamente pela entrada padrão, sem imprimi-lo. Confirmar por igualdade e distinguir a configuração salva do processo em execução. Validar a credencial do serviço de geração no ambiente do portal por meio de [GET /api/v1/key](https://openrouter.ai/docs/api/reference/limits). Não registrar chave, cabeçalhos ou corpo. HTTP 401 exige correção no cofre do serviço antes da publicação. Uma chave válida ainda pode ter saldo insuficiente.
3. Observar o [backlog de IA](AI_USAGE_RECONCILIATION.md). Uma reserva incerta de embedding é independente do recibo de vídeo. Preservar o bloqueio financeiro e a evidência do provedor. O limite reservado não comprova o valor faturado. A ADR-048 desativou a baixa por tempo. O procedimento manual permanece indisponível.
4. A publicação do portal parou na verificação `AI_BACKLOG_NOT_CLEAN`. Após confirmação da operação anterior pelo processo de reconciliação, verificar a autorização, a versão servida e a resposta do portal a `HEAD /api/closers/billion/mary-ready`. O CRM só habilita a entrada se receber HTTP 204 e `x-mary-room: billion-v1`. Um redirecionamento, erro ou versão desconhecida mantém a entrada indisponível. O banco testa a capacidade de geração outra vez sob bloqueio da conta antes de reservar a sala.
5. Conferir a autenticação dentro do CRM e a ausência de criação automática. O titular inicia a única chamada. Observar a vinculação da sala, o primeiro turno e o encerramento. Manter a aba aberta até a confirmação. Uma requisição antes do vínculo pode receber `pilot_session_unavailable`. Investigar a ordem dos eventos sem repetir o despacho. Se a aba for fechada e a verificação impedir nova entrada, conferir a sessão com o operador do portal e usar o fluxo de encerramento existente. Não renovar a tentativa.

## LIFE-14. Google Meet na Billion

Em 14/12/2026 a Tavus confirmou o perfil exclusivo do Meet, com apresentação vinculada e documento pronto. A API recusou habilitar a conferência com HTTP 400 porque tratou a conta como plano gratuito. O estado é `prepared`. A [sala interna](https://billioncrm.com/app/closer-video/mary) é independente da [agenda do CRM](https://billioncrm.com/app/closer-video). A agenda está desligada, sem aprovação e sem convite enviado. A regularização do plano por si só não libera chamadas.

O exportador `python3 scripts/render_mary_meet.py /private/tmp/mary-meet-v1.pdf` usa Node 24+, ReportLab opcional 4.5.1 e o roteiro existente. A versão pública do CRM é `/mary-meet-v1.pdf`. Verificar com Poppler e manter o hash usado no provisionamento. A alternativa manual é compartilhar o PDF pela tela do anfitrião.

No repositório Billion CRM, a migração 20261213222934 instala a agenda desligada. O titular ou administrador interno pode preparar rascunhos de consultas confirmadas de vídeo. A marcação no CRM precisa de URL Google Meet válida. A integração não cria reuniões no Google nem lê agendas pessoais. O processo de ativação do piloto requer os seguintes passos.

1. Confirmar capacidade positiva na conta correta, autorização de custo para uma nova sessão de até 120 segundos, rosto autorizado e ambiente de ensaio restrito. Nenhuma ativação comercial. O responsável restringe a sala aos convidados informados e interrompe a sessão caso entre alguém sem consentimento. Validar operacionalmente a entrada tardia e a revogação antes de liberar para clientes.
2. No CRM, executar `deno run --no-lock --allow-net=tavusapi.com,billioncrm.com --allow-env=MARY_MEET_TAVUS_API_KEY scripts/mary-meet-setup.ts verify` com credencial dedicada no ambiente. A verificação lê o perfil, a apresentação e o documento e compara o hash do PDF público. Se a conta for elegível para Meet, com aprovação e estado `prepared`, substituir `verify` por `conference --apply` uma vez. O script configura somente a identidade de conferência, com convites restritos a domínio inválido. Após resposta ambígua, consultar novamente com `verify` antes de qualquer decisão. Exigir `configured`. Não recriar perfil ou documento. A função usa as referências do perfil, rosto e documento fixadas em `supabase/functions/mary_meet_tick/profile.ts`.
3. A versão 3 de mary_meet_tick consulta o Supabase Vault por mary_meet_credential com tarefa e reserva vigentes da equipe interna. A cópia de operação fica no Doppler da Billion em produção. Na rotação, atualizar ambos com a agenda parada e sem sessões pendentes. Não reutilizar a chave do portal ou reabrir o instalador temporário. Confirmar segredo do cron e testar autenticação. Autorizar no controle privado apenas o ID do rascunho em questão, com prazo cobrindo 120 segundos e a tolerância de 90 segundos do cron. Só marcar ready e ligar o job billion-mary-meet após superar os bloqueios anteriores. Sem confirmação afirmativa do organizador o rascunho continua parado. O relógio usa o início do compromisso e cadência de um minuto.
4. Conferir admissão, fala inicial, consentimento, vídeo, áudio e apresentação de tela no próprio Meet. A [entrada da Tavus](https://docs.tavus.io/sections/conversational-video-interface/pal/meetings) e a [apresentação](https://docs.tavus.io/sections/conversational-video-interface/skills/presentation) são funções separadas. O retorno de criação não prova presença, compartilhamento ou conclusão. O portal genérico permanece bloqueado para chamadas externas.
5. Conferir eventos em activity_log e notas na ficha do lead. O CRM não copia áudio, vídeo ou transcrição. Em uncertain, comparar a referência do job com a conversa na Tavus e confirmar encerramento manualmente antes de outra tentativa. Em billing, revalidar a capacidade antes de aprovar um novo job. Para suspender, remover a aprovação, manter o cron até confirmar o encerramento das sessões e então desativá-lo.

## LIFE-15. Treino interno de objeções

No [treino da Mary](https://billioncrm.com/app/closer-video?treino=1), o vendedor escolhe a resposta da assistente. Três clientes fictícios apresentam quatro situações cada. As reações são exemplos escritos e não previsões. A revisão reapresenta somente os pontos a praticar e conserva o resultado inicial até sair. O estado fica na memória do componente. O treino não lê contatos, não aceita texto livre, não liga o microfone e não treina modelos.

O catálogo local do CRM usa o contrato Zod de maryPractice.ts e valida alternativas, referências ao PDF e uma resposta recomendada por etapa. Sem contrato de rede, esquema do kernel ou gravação de eventos. Os exemplos seguem o [guia de seguros do Texas](https://www.tdi.texas.gov/pubs/consumer/cb018.html) e as [explicações da NAIC sobre ilustrações](https://content.naic.org/insurance-topics/life-insurance-illustrations). Não substituem a análise das condições de cada apólice.

Para medir se o treino ajuda, registrar em avaliação separada, com autorização, quantas vezes a primeira resposta distinguiu projeção de garantia, respeitou uma recusa e acolheu o pedido de uma pessoa. Comparar cenários equivalentes antes e depois do treino. Não usar conversão como substituto de compreensão.

## LIFE-16. Pedido de atendimento por uma pessoa

Ao testar a demonstração, pedir para falar com uma pessoa e mencionar preço na mesma frase. O roteiro em português explica o limite da assistente. O pedido não gera contato, revisão, mensagem ou cotação. Uma resposta comercial posterior com a orientação no histórico leva ao encerramento. Sem histórico preservado, o sistema não recupera essa preferência entre sessões. Comandos de encerramento independentes prevalecem mesmo misturados a uma pergunta. O tratamento se aplica ao portal e ao cérebro guiado. O PAL futuro do Meet usa outro fluxo e exige teste próprio.

## LIFE-17. Apresentação guiada e treino com a coach do Office

Em 13/12/2026, o perfil ativo da cadeira de coaching da equipe interna corresponde à Wendy. O CRM resolve o nome pela sala autenticada a cada entrada. Não há cadastro paralelo. A conversa usa a mesma sessão pessoal de coaching, os limites e o histórico do Office, inclusive ao voltar de um ensaio. Turnos sem confirmação da sala, da sessão ou do texto não são reproduzidos. O modo de perguntas sobre produto continua dependendo da base da empresa e dos provedores do escritório.

- [Abrir a apresentação](https://billioncrm.com/app/closer-video?apresentar=1). Escolher uma ordem entre três, marcar dúvidas e rever os custos ou o prazo. Usar Perguntar à Mary para selecionar explicações locais e retomar os slides. O resumo inclui os temas apresentados e as dúvidas marcadas. Descartar ao encerrar. Não há escrita automática na ficha, cotação, agendamento, contato ou entrega do resumo.
- [Abrir a coach](https://billioncrm.com/app/closer-video?coach=1). Escolher um dos cinco temas de objeções ou uma conversa de orientação. Enviar apenas texto fictício. A avaliação da IA usa a conversa em texto. A gravação opcional para autoavaliação permite duas tentativas de até 45 segundos e 12 MiB cada. Autorizar cada uma separadamente. Trocar de aba, sair do ensaio ou atender uma ligação na mesma tela descarta as gravações. Não grava chamadas. O exercício anterior sem câmera continua disponível.
- O modo foco oculta o CRM e pede confirmação antes da saída. Compartilhar manualmente somente a aba, sem notificações. Parar o compartilhamento antes de navegar. A equipe acompanha a apresentação. A admissão automática no Google Meet e a réplica realista do piloto são fluxos independentes e continuam sujeitos às verificações da LIFE-14.
- Os avatares ilustrativos usam Three.js já instalado no CRM. A fala move a boca sem sincronização por fonema. Sem WebGL ou com movimento reduzido, oferecer retrato. A voz é do dispositivo e o ditado só inicia quando o mecanismo aceita execução local. Sem voz ou reconhecimento compatível, seguir com texto. Nenhuma identificação facial ou classificação emocional no ensaio. A equipe não recebe nota baseada em imagens.
- Verificar paridade antes de publicar mudanças no roteiro com `node --experimental-strip-types scripts/verify_mary_crm.mjs "/caminho/do/Billion CRM"`. O comando compara os nove slides em português e os três módulos de respostas. Executar também os testes do CRM, incluindo mary-studio e mary-practice no Playwright. Os testes de mídia usam fluxos sintéticos. Não comprovam a qualidade física do microfone nem uma sessão de IA paga.
- O treinamento local não altera o modelo de produção. A avaliação futura de resultados reais, memória por cliente, repasse confirmado, análise visual autorizada e operação autônoma de reuniões por outro provedor requerem fluxos separados e evidências de ponta a ponta.

## LIFE-18. Wendy no Office

Este fluxo substitui a entrada de treino da coach de LIFE-17. A Mary continua separada. O acesso pelo [Office](https://billioncrm.com/app/escritorio?coach=1) exige entrar no escritório e escolher a sala de coaching. Não inicia turno de trabalho nem captura automaticamente. A amostra de voz é sintética e foi gerada localmente com Kokoro em português. Em produção o gateway está inativo. O quadro não representa um avatar facial.

[Instalação e verificação da sala](../../experiments/office_voice/README.md). Antes de ativar, verificar os dois domínios, mídia e TURN, testar a autorização real dos turnos e a continuidade do histórico. Revalidar no banco o escopo de conta e de agente de sessões retomadas ao alterar a atribuição de uma pessoa. A consulta e o início de sessão nas RPCs atuais não são uma única operação atômica. Não usar dados reais na homologação.

## LIFE-19. Agentes do Office

Este piloto substitui a configuração de mídia de LIFE-18. Acesse o [Office da Billion](https://billioncrm.com/app/escritorio?coach=1), entre na sala de coaching e abra a sala de voz e vídeo. A sala da Wendy usa o retrato sintético confirmado pelo responsável do Office. Não há seleção de rosto de demonstração. Sem imagem aprovada, a conversa usa o quadro. As mesas habilitadas seguem as regras de localização, papel e horário do Office. A recepção e o atendimento pastoral ficam fora desse canal.

O botão de microfone inicia a admissão. O membro pode perguntar "Como estão minhas tarefas?". Só uma consulta pessoal confirmada gera a contagem. A IA não faz alterações no pipeline, mensagens ou agendamentos. Validar os turnos reais com dados fictícios antes de uso comercial. Consulte a [operação da sala](../../experiments/office_voice/README.md).

## LIFE-20. Ensaio ao vivo da Mary

[Abrir o piloto interno](https://billioncrm.com/app/closer-video?aoVivo=1) com a conta autorizada. A página direta é um ensaio. Não cria nota. A prévia de nove segundos é um vídeo gerado localmente. A verificação de disponibilidade não reserva a sala. A admissão depende da identidade e do estado no momento da entrada. Limites de uma sala simultânea, dois minutos e doze turnos.

1. Em ensaio individual, use dados fictícios e fones. Confirme consentimento, abra o palco e entre com o microfone. Espere a apresentação completa e diga “Sim”. Experimente “Compare os dois”, “O rendimento é garantido?” e “Quero falar com um agente”. Para interromper, diga “Pare” ou encerre no botão.
2. Para o Meet assistido, organize um teste privado com outro participante autorizado. Entre pelo agendamento elegível se precisar vincular a ficha. No Chrome, confirme a reunião e o consentimento de todos, silencie o microfone do Meet e abra o palco. No Meet, [compartilhe apenas a aba do palco com som](https://support.google.com/meet/answer/9308856). No palco, escolha a aba do Meet com áudio como fonte. Confira a aba selecionada. O navegador não autentica qual reunião é ouvida. Se a fonte estiver incorreta ou alguém revogar a autorização, encerre. Evite telas inteiras e outras abas com informação privada.
3. Pare o compartilhamento antes de abrir a revisão privada. A orientação da Wendy (coach) e o acompanhamento de Bob Axe (Manager) usam regras e eventos de etapa, slide, objeção e resultado. Não há um segundo locutor ou análise do rosto do cliente. Confira a autorização, o agendamento e o resultado antes de salvar. A nota e a atividade exigem o recibo transacional de mary_assisted_result. Se houver dúvida sobre a gravação, confira a ficha. A solicitação de revisão deixa o atendimento pendente para um agente licenciado.
4. A entrada automática fica desligada. O Google anunciou a [descontinuação da Meet Media API](https://developers.google.com/workspace/meet/release-notes) para 15 de janeiro de 2027. A prova local de WebRTC não valida um bot no Meet. Testar som em ambas as pontas, troca de slides, interrupção e recibo em uma mesma reunião antes de considerar o fluxo homologado.

### Mídia e reversão

O serviço atual precisa do Mac ligado, conectado e acordado. O piloto reaproveita as dependências fixadas em experiments/office_voice/requirements-avatar.txt. Pipecat com Silero detecta fala, Faster Whisper transcreve, o roteiro em português seleciona a fala, Kokoro gera a voz e Ampixa renderiza o rosto. O transporte é LiveKit. A Mary não usa Tavus nem ferramentas de membro. Os retratos originais aprovados ficam fora do Git. A admissão verifica conta e perfil. Para evitar mostrar a pessoa errada, cada vínculo inclui hashes da origem e da imagem local. Na troca de perfil pode haver um quadro de espera. O aviso sobre a boca aberta no retrato exige avaliação humana da sincronização.

No ambiente de mídia, execute python -m unittest discover em experiments/office_voice. O comando MARY_REPLAY=1 python smoke_consultation.py usa OFFICE_TEST_FACE, AMPIXA_TH_WEIGHTS, KOKORO_DIR e livekit-server em loopback. Acrescente MARY_BROWSER=1 para usar Chromium e o cliente do CRM com fonte de áudio sintética e admissão de teste. O teste python smoke_cast.py exige a configuração de perfis e o diretório local de imagens aprovadas. Não publicar arquivos de configuração, mídias de clientes ou chaves. Para reverter, drenar a sala e restaurar a cópia do serviço e sua configuração anterior. Não apagar o histórico no CRM.

## Recusa nativa em 14/12/2026

A API da Tavus recusou a criação da sala com HTTP 402. O recibo de ausência foi gravado após cruzar a referência da reserva, os horários e o catálogo completo. A permissão permanece consumida. No portal, MARY_NATIVE_ABSENT_402_INTENT_HASH usa o mesmo cálculo de MARY_ABSENT_402_INTENT_HASH, mas somente para a intenção nativa. Exige ausência de sala e de evento de custo, recibo conciliado e revogação da capacidade de webhook antes da configuração. A página limpa apenas a pendência local correspondente. Em caso de dúvida, retirar o atestado e conferir o histórico. Nunca emitir nova permissão automaticamente.

O evento mary_native_room_timing correlaciona a reserva com as durações em milissegundos da preparação, do pedido de criação da sala e da finalização no servidor. O resultado returned indica resposta do adaptador, sem garantir que houve entrada ou fala. O resultado rejected identifica recusa e unknown exige verificação. Não há conteúdo de conversa nem credenciais nessas métricas.
