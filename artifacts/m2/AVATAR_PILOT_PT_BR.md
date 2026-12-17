# Ensaio do Closer em português brasileiro

**17/12/2026 · M2-13 · Estudo de viabilidade.** Começar com a sala Axtro, áudio sintético e uma apresentadora fictícia chamada Lia. Validar primeiro se o cliente consegue interromper a explicação e retomar a conversa pelo celular. Manter os dois caminhos fora da produção. A qualidade de vídeo, a capacidade e o custo final estão em aberto.

## O que já sabemos

- A [apresentação atual](../../apps/portal/src/lib/actions/video-conversation.ts) limita a sessão comum a 15 minutos, a prévia a 10 e o piloto privado da Mary a 2. Os 20 minutos são uma hipótese para dimensionar o negócio. Uma sessão longa precisa de uma sala de ensaio própria, com duração autorizada. Preservar os limites atuais.
- O [controle de operações pagas](../../apps/portal/src/lib/paid-effects/index.ts) contempla Tavus e Recall. Para integrar outra opção paga, primeiro prever reserva idempotente por empresa e sessão, limite de gasto, duração, concorrência, encerramento e conciliação, inclusive na falha de rede. Sem reserva, nenhuma tentativa paga. Se o resultado de abertura for incerto, investigar antes de repetir.
- O [cenário M2](../../tests/e2e/m2-human-presence-spike.test.mjs) cobre dez minutos simulados. Reproduzir com `pnpm m2:e2e` e depois `node --test tests/realtime/avatar-session.test.mjs tests/realtime/degradation-controller.test.mjs tests/realtime/realtime-telemetry.test.mjs tests/realtime/turn-coordinator.test.mjs`. Em 17/12 passaram 7 e 37 testes. A simulação verifica descarte de segmento atrasado, cancelamento, indisponibilidade do avatar e continuidade por voz. Não há mídia de fornecedor nessa prova.

## Caminho A · Integração funcional da Anam

1. Confirmar qual contrato rege a conta. A [tabela de preços](https://anam.ai/pricing) anuncia acesso à API no Free, 30 minutos mensais e 3 minutos por sessão, sem uso comercial. Os [termos](https://anam.ai/terms-of-service) distinguem o período de teste contratual restrito ao Lab (§2.1) da avaliação interna (§2.2). Verificar conversão automática antes de aderir a um teste. O §6(i) veda benchmarking e análise competitiva. Manter o teste funcional isolado. Incluir Anam em medições comparativas somente com permissão contratual expressa.
2. Com acesso aprovado, testar no Lab uma conversa fictícia de até 2 minutos com avatar de catálogo. Confirmar apresentação como IA, troca de turno em português, interrupção e encerramento. Sem dados de clientes. Confirmar condições de tratamento, direitos de imagem e voz, divulgação e revisão humana das interações (§6) antes de avançar.
3. Se a integração estiver autorizada, usar o [plugin LiveKit](https://docs.livekit.io/agents/models/avatar/plugins/anam/) num ambiente isolado. O [guia da Anam](https://anam.ai/integrations/livekit) orienta iniciar o avatar antes do agente. Ele recebe a fala gerada e publica áudio e vídeo sincronizados. Impedir uma segunda saída de áudio. Manter voz, conhecimento, aprovações e registro de ações na Axtro. Simular a indisponibilidade local antes de abrir a primeira sala.

## Caminho B · Renderização com código aberto

1. Em máquina de teste autorizada, fixar versões, hashes e licenças. O [OpenAvatarChat](https://github.com/HumanAIGC-Engineering/OpenAvatarChat) usa Apache 2.0. O [guia de instalação](https://humanaigc-engineering.github.io/OpenAvatarChat/en/getting-started/) requer driver NVIDIA com CUDA 12.8 ou superior. O [módulo MuseTalk 1.5](https://humanaigc-engineering.github.io/OpenAvatarChat/en/reference/handlers/avatar/musetalk.html) aceita vídeo próprio e exemplifica 20 quadros/s. Isso é uma configuração de partida.
2. Usar somente vídeo sintético próprio e reproduzir áudio PT-BR pré-gerado. Isolar o renderizador. O [exemplo completo](https://humanaigc-engineering.github.io/OpenAvatarChat/en/getting-started/musetalk.html) usa serviços externos. Não enviar áudio para esses serviços. Validar primeiro um clipe com pausas e consoantes labiais. Depois testar envio de quadros para a sala LiveKit com uma única fonte de voz. A ponte ainda precisa ser construída.
3. Registrar uso de memória e tempo de inicialização a frio e a quente, lacunas entre quadros e encerramento da GPU. Começar com uma conversa por máquina. Verificar separadamente licenças de Whisper, VAE, DWPose e S3FD. O [MuseTalk](https://github.com/TMElyralab/MuseTalk#disclaimerlicense) indica MIT para código e permite uso comercial do modelo, com orientação para consultar o responsável pelo HDTF sobre comercialização. Resolver essas questões antes de oferta comercial.

## Roteiro de aceitação da Axtro

Usar um produto fictício, uma empresa de teste e um roteiro versionado. Repetir no Chrome de computador, Chrome de Android e Safari de iPhone. Separar ensaio emulado de aparelho físico. No teste curto, executar a abertura, uma interrupção e a saída. Reservar a bateria completa abaixo para o laboratório próprio e ambientes expressamente autorizados a essa avaliação.

| Momento | Fala ou evento de teste | Evidência esperada |
|---|---|---|
| 0–1 min | “Sou Lia, a assistente virtual da equipe. Podemos começar?” | Antes de abrir mídia externa, registrar identificação como IA e consentimento por finalidade. Recusar a participação encerra a tentativa. Recusar análise opcional desativa apenas essa finalidade e preserva a conversa essencial. |
| 1–4 min | “Para que serve?” e “Pode repetir mais devagar?” | Explicação baseada no material fictício. Ouvir pausas e observar a boca em “plano básico para pequenas empresas”. |
| 4–6 min | Interromper a fala com “Espera, tem taxa de instalação?” | Cancelar a geração anterior, esvaziar a fila e impedir retorno de voz ou quadro obsoleto. Sem inventar preço quando falta fonte. |
| 6–8 min | Cortar o vídeo, atrasar um quadro e recuperar a rede | Avisar que a conversa seguirá por voz. Simular também a perda de toda a saída de áudio e vídeo. Limitar fila e espera, invalidar a publicação anterior antes da voz de contingência e descartar seu retorno tardio. |
| 8–18 min, só na sessão longa | Rede móvel instável, reconexão e pergunta fora do roteiro | Sem repetição da abertura, vazamento entre empresas ou nova reserva indevida. Rodar apenas com teto compatível. |
| Dois minutos finais | “Quero falar com alguém.” Depois fechar o navegador e simular nova entrega do evento de saída. | Interromper a venda, propor o encaminhamento e só confirmar após comprovante de sucesso. Confirmar sala fechada, microfone liberado e custo conciliado uma vez. |

**Registro por tentativa.** Usar identificadores opacos de ensaio, correlação e geração. Anotar versão, dispositivo, rede, início e fim da sessão, minutos conectados e falados, falha, motivo de abandono e custo reconciliado. Separar conexão, fim da fala do cliente, transcrição, modelo, síntese, primeiro áudio reproduzido e primeiro quadro. Medir do início da interrupção pelo cliente até o silêncio efetivo da agente no dispositivo. Não guardar fala, imagem ou dados pessoais na ficha.

**Decisão.** Como triagem, fazer três sessões por dispositivo e registrar contagens internas, inclusive falhas. Antes de decidir, coletar pelo menos 100 turnos e 100 interrupções por ambiente autorizado, com resultados por dispositivo e tamanho da amostra. Metas do [art. 13](../../ARCHITECTURE_CONSTITUTION.md) para vídeo, do fim da fala do cliente até o primeiro áudio audível, de 1,2 s na mediana e 2,2 s no p95, interrupção p95 até 250 ms. Em voz, 0,8 s e 1,5 s. Dois avaliadores de PT-BR dão notas de 1 a 5 para clareza, sincronismo e naturalidade. Proposta inicial de mediana mínima 4 em cada item. Parar na primeira voz duplicada, saída atrasada após cancelamento, ação sem comprovante, falha de isolamento, custo sem limite ou sessão sem encerramento verificável.

## Orçamento para 100 conversas de 20 minutos

Fontes consultadas em 17/12/2026. Estimativas independentes de componentes com coberturas distintas. Usar a fatura para substituir cada hipótese após ensaio autorizado.

| Premissa | Custo estimado em dólares |
|---|---:|
| [Anam Growth mensal](https://anam.ai/pricing), 2.000 min de sessão com silêncio, até 5 simultâneas e 2 h por sessão | US$ 299,00 |
| Growth com mais 200 minutos de espera ou tentativas a US$ 0,12/min | US$ 323,00 |
| [Runpod RTX 4090 de 24 GB](https://www.runpod.io/pricing), 4 h a US$ 0,89/h para verificar viabilidade | US$ 3,56 |
| Uma GPU por sessão, 2.000 min ocupados, sem espera, inicialização ou tempo ocioso | US$ 29,67 |
| Uma GPU ligada 24 h por 30 dias, com uma única vaga simultânea hipotética | US$ 640,80 |

Os US$ 2,99 por conversa na Anam pressupõem 100 conclusões e nenhuma sobra de minutos. Com 2.000 minutos consumidos e só 80 conclusões, essa parcela sobe a US$ 3,74. A capacidade efetiva da GPU ainda é desconhecida. Para o custo total, somar voz e reconhecimento externos, modelo, sala, rede, armazenamento, suporte e operação quando aplicáveis. Dividir o total por minutos conectados, por minutos falados e por conversas concluídas, incluindo gastos de tentativas malsucedidas. Registrar como indisponível quando o divisor for zero.
