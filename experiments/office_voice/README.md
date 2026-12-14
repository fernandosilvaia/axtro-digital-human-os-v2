# Sala da Wendy no Office

Piloto LIFE-19, isolado do kernel. O painel do CRM fica na sala de coaching. A rota anterior de treino da coach retorna ao Office. O acesso exige participação interna ativa e autorização de microfone pelo navegador. A câmera é opcional. O vídeo de retorno mostra a apresentadora aprovada ou o quadro de treino. O vídeo de entrada é recebido e descartado sem análise de expressão. A escolha da apresentadora é feita pelo servidor. O histórico textual continua no CRM segundo a política de coaching existente. Use apenas casos fictícios sem dados de clientes.

## Operação do piloto interno

Uma sala, até 120 segundos, oito turnos e uma voz. O membro deve estar na sala da coach ou perto da mesa habilitada. A pergunta "Como estão minhas tarefas?" solicita a contagem pessoal por RPC. O recibo só é emitido com escopo, papel, titularidade e horários válidos. Até 300 tarefas, com aviso de resultado parcial. A IA não escolhe ferramentas por texto e não grava mudanças nas tarefas. O comando precisa ser dito pelo membro. No chat de mesa, o histórico local de apoio é descartado ao sair.

O gateway recebe LIVEKIT_WEBSOCKET com o endereço autorizado da DubLive, credenciais LiveKit somente no processo de mídia, SUPABASE_ANON_KEY pública, OFFICE_ACCOUNT_ID, OFFICE_COACH_ID, OFFICE_DESK_IDS e OFFICE_MALE_IDS como listas de perfis separadas por vírgulas. A opção de voz local masculina usa pm_alex. As demais mesas usam pf_dora. A coach usa uma composição local de estilos do Kokoro. Nenhuma voz é clonada. Conferir se a conta de equipe, o limite de turnos, o horário e o projeto estão habilitados. O navegador precisa de HTTPS, permissão de áudio e acesso ao LiveKit. Nenhum tráfego de cliente externo está previsto.

No modo OFFICE_RELAY=1, o processo abre somente uma conexão de saída de sinalização pelo [Supabase Realtime](https://supabase.com/docs/guides/realtime/protocol). A Vercel precisa de VITE_SUPABASE_ANON_KEY pública, OFFICE_RELAY=1, OFFICE_GATEWAY_ENABLED=1 e a mesma OFFICE_GATEWAY_KEY privada de 32 bytes aleatórios em hexadecimal. Nunca usar prefixo VITE para a chave privada. A biblioteca cryptography 49.0.0 fornece AES-GCM interoperável com node:crypto. Alternativa com conexão HTTPS direta no gateway administrado. O nome de canal é derivado com HMAC. A própria mensagem tem autenticação, prazo de 12 segundos e proteção de repetição em memória. A resposta depende do nonce da solicitação. O canal não persiste mensagens. O relógio precisa estar sincronizado. Nunca iniciar outro host com a mesma chave. A trava por diretório protege o processo local, sem coordenação distribuída. Girar chaves ao migrar ou desligar. Não encaminhar cookies, registrar conteúdo de canal ou usar credencial de administração do banco.

A função GET consulta disponibilidade sem criar sala, com cache de saúde LiveKit de 12 segundos. A concessão POST exige origem e autorização do membro. O serviço com.axtro.office-media usa o login do operador no Mac, Doppler e conexão ativa. Após o Mac dormir, aguarde reconexão e reabra o painel. O supervisor mantém arquivos em ~/.local/share/axtro-office. A pasta worker contém cópia do código, deve ser atualizada junto com o CRM. Para parar, retirar a admissão e republicar o CRM, aguardar o término da sala, depois usar launchctl bootout no domínio do usuário para esse serviço e retirar o plist de LaunchAgents. Não usar uma segunda instância em paralelo. Para um serviço contínuo será necessário um host permanente e aferição de capacidade, custo e latência.

## Renderização opcional

Instalar requirements-avatar.txt em Apple Silicon para animação local. [Ampixa](https://github.com/ampixa/talkinghead) 0.1.0 na revisão fixada foi escolhido para teste de sincronização de boca a partir da voz sintetizada, com Core ML em processo separado do Silero. Alternativa disponível pelo quadro de texto. Ver AMPIXA-LICENSE e AMPIXA-NOTICE. Preparar AMPIXA_TH_WEIGHTS com os [pesos publicados](https://huggingface.co/ampixa/talkinghead/tree/4b65dd2b5df7c69264302a086d09dd999f26a185) nessa revisão, incluindo MANIFEST.json, coreml, web e common. O serviço não baixa modelos em chamadas.

OFFICE_PRESENTERS_DIR fica fora do repositório, com acesso reservado ao operador. Apenas imagens estáticas aprovadas para vídeo sintético, com nome de arquivo igual ao UUID do perfil seguido de .jpg. Não copiar automaticamente retratos do mapa. Cada imagem requer autorização e revisão da licença. No mesmo diretório, manter um arquivo .sha256 por perfil com o mesmo nome base. O primeiro campo é o SHA-256 hexadecimal da URL completa do retrato no CRM, incluindo versão, e o segundo é o SHA-256 dos bytes originais aprovados. Separar os campos por um espaço. A substituição do arquivo exige validação antes de atualizar o vínculo. A verificação do arquivo acontece ao carregar o apresentador. A URL é conferida no estado autenticado do Office ao abrir a sala. Trocar a foto no mesmo endereço exige alterar a versão da URL. O rosto de demonstração foi removido. Sem vínculo válido, manter apenas o quadro. No teste local, OFFICE_TEST_FACE habilita a verificação de quadros no navegador com o mesmo tipo de imagem. A síntese calcula a trajetória facial por frase, usa um único quadro em processamento e descarta respostas atrasadas. Em repouso o retrato fica estático, exceto no ensaio da Mary, que usa movimento neural de cabeça e olhos ao escutar. Em falha, identificar o quadro na tela e manter o áudio. Não atribuir emoções ao participante.

## Montagem e testes

Na pasta deste arquivo, com Python 3.11, LiveKit Server 1.14.0 no PATH e ferramentas de teste ffmpeg e espeak-ng, execute

```sh
uv venv --python 3.11
uv pip install --python .venv/bin/python -r requirements.txt
export KOKORO_DIR="$HOME/.cache/office-room/kokoro"
.venv/bin/python fetch_models.py
export HF_HUB_OFFLINE=1
.venv/bin/python -m unittest discover
.venv/bin/python smoke.py
```

Para repetir com o cliente do Office, defina CRM_DIR como o checkout do Billion CRM com npm ci e Playwright Chromium instalados, e execute smoke.py outra vez. A prova usa uma origem de loopback local no lugar do domínio público, com sessão e resposta CRM simuladas. Usa a classe OfficeMediaSession do próprio checkout e valida áudio recebido e vídeo em ambos os sentidos. Não conecte uma conta real a esse teste.

## Alternativa de hospedagem com gateway HTTPS

1. Use um host Linux administrado pela equipe com IP público estável, WebRTC e TLS. Verifique propriedade dos dois nomes do Caddyfile.example antes de apontar o DNS. Instale o LiveKit Server 1.14.0 com chaves novas, fora do modo dev. Restrinja a porta HTTP 7880 ao proxy. Configure candidatos ICE públicos, transporte TCP e UDP e TURN com certificado para redes restritivas. Desative gravação e exportação. Não registre URLs com query, cabeçalhos, mídia ou corpo.
2. Instale este diretório em /opt/office-room. Prepare o ambiente e modelos conforme acima com HF_HOME e KOKORO_DIR do arquivo office-room.service em um host de build confiável. Confirme a procedência dos pesos. Execute sob usuário office-room dedicado, modelos somente para leitura. Servir um único processo de admissão. O serviço requer /etc/office-room/service.env apenas para root com LIVEKIT_API_KEY, LIVEKIT_API_SECRET, SUPABASE_ANON_KEY da Billion, OFFICE_ACCOUNT_ID e OFFICE_COACH_ID da conta e do perfil autorizados e OFFICE_GATEWAY_KEY aleatória de pelo menos 32 bytes. Nunca usar service role. Proteja o proxy contra requisições excessivas.
3. Configure na Vercel o mesmo OFFICE_GATEWAY_KEY somente no servidor do CRM. A rota /api/office-room não aceita destinos enviados pelo navegador. O GET verifica o LiveKit sem conceder acesso. O POST valida origem e exige token de membro nas RPCs. A resposta privada segue contract.json. O JWT de entrada da sala expira em 30 segundos e o servidor encerra a conexão em até 120 segundos. O piloto limita uma sala por processo e oito tentativas de turno por sala, além dos limites do CRM. Aplique OFFICE_GATEWAY_ENABLED=1 somente após verificar infraestrutura, licença, piloto e publicação conjunta. Remova a flag e redistribua para impedir novas entradas. Encerre sessões em andamento no serviço antes de desligá-lo.
4. Homologue com uma conta de equipe. Teste mudança de sessão, interrupção, duas abas, bloqueio de som, chamada recebida, saída e rede móvel com TURN. Confirme a qualidade da pronúncia e o histórico com dados fictícios. Uma falha após envio ao CRM exige conciliar o histórico, sem repetir o envio. Falha em excluir sala exige verificar o LiveKit pelo identificador aleatório.

## Decisões de dependências e custo

As versões estão fixadas em requirements.txt. LiveKit e livekit-api transportam mídia e controlam concessões. O CRM importa diretamente livekit-client 2.22.4 já presente no lock. A alternativa de manter o SFU das reuniões do mapa exigiria novo protocolo para o bot. Pipecat usa Silero para detectar turnos. Faster Whisper substitui reconhecimento remoto e usa NumPy e PyAV. Kokoro ONNX substitui TTS remoto e usa a voz brasileira pf_dora. Pillow compõe o quadro. aiohttp permite controle de acesso, limites e cancelamento. A alternativa para o quadro é renderizar texto no próprio cliente. A pilha não depende de Tavus nem do TTS genérico do CRM. A geração da resposta continua no serviço de IA do CRM.

Custo externo de mídia na prova local foi zero. Não confundir com hospedagem gratuita. Medir minutos de sala e de fala pelos campos total_s e spoken_s. Dividir o custo atribuído de CPU, tráfego e turnos pelo total respectivo. Custo por minuto de produção permanece sem medição. Transcrição, resposta CRM e primeira síntese têm tempos separados. A síntese das frases seguintes ocorre em série e pode produzir pausas. O reconhecimento pode errar termos e nomes.

Referências de operação e pesos

* [LiveKit self hosting](https://docs.livekit.io/home/self-hosting/)
* [Pipecat](https://github.com/pipecat-ai/pipecat)
* [Faster Whisper](https://github.com/SYSTRAN/faster-whisper)
* [Kokoro ONNX](https://github.com/thewh1teagle/kokoro-onnx)
* [Voz brasileira](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)


## Voz da coach

A sala usa os estilos de catálogo pf_dora, af_nicole e af_heart do Kokoro em proporções de 54%, 22% e 24%. Ouvimos três combinações locais em 13/12/2026 com frases fictícias. A escolha é reversível e o aceite final da voz cabe ao membro. O dicionário de pronúncia adapta termos comerciais em inglês sem alterar o histórico. Uma frase curta continua com a anterior e no máximo um trecho adicional é sintetizado enquanto o primeiro toca. Interrupções invalidam a reprodução. Sem nova dependência, clonagem de voz ou provedor remoto de síntese.

Para refazer a prova de mídia, forneça OFFICE_TEST_FACE com a foto sintética aprovada e CRM_DIR com o checkout. O teste de Chromium usa áudio e câmera fictícios e valida publicação de quadros, áudio e retorno ao estado de escuta. Para reverter sem perder o histórico, desative a apresentação do perfil, mantenha a voz e o quadro e reinicie o serviço quando não houver conversa ativa.

## Mary no piloto assistido

Usar somente o ambiente interno, com MARY_ASSISTED=1 e o pacote completo de módulos Python e topic.json. Abertura em português. Para trocar de idioma diga "English please" ou "En español, por favor". A mudança de idioma durante a apresentação inicial repete o aviso na língua solicitada. A resposta afirmativa precisa ser explícita e posterior ao aviso completo. Display e slides permanecem em português. A transcrição usa o idioma atual e pode errar em enunciados curtos. A reserva de áudio é só para o catálogo fixo da Mary.

O classificador opcional usa llama.cpp build 11429 em /opt/homebrew/bin/llama-server e [Qwen3 4B Instruct 2507](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/tree/a06e946bb6b655725eafa393f4a9745d460374c9), arquivo Q4_K_M, cerca de 2,5 GB. Guardar como mary-q4.gguf no diretório pai do pacote de execução. O digest em interpreter.py é obrigatório. O objetivo é interpretar paráfrases sem enviar falas a serviços externos. A alternativa sem o arquivo mantém regras e frases locais. O modelo roda exclusivamente para a Mary, por sala, com socket Unix em diretório privado. Experimento sem novas dependências no kernel. O contrato de saída privado é a lista de assuntos em topic.json. Não há tipos públicos novos.

Para validar a integração em Chromium local, configurar BASE, OFFICE_TEST_FACE, KOKORO_DIR, AMPIXA_TH_WEIGHTS e CRM_DIR, então executar `MARY_REPLAY=1 MARY_BROWSER=1 python smoke_consultation.py`. O ensaio usa um cliente fictício e só acessa o LiveKit de loopback. Conferir áudio, avatar, dois quadros de escuta distintos, sequência de slides 1, 2, 7, 9, 9 e pedido de revisão. Não confundir pedido com registro no CRM ou venda.
