# Sala da Wendy no Office

Piloto LIFE-18, isolado do kernel. O painel do CRM fica na sala de coaching. A rota anterior de treino da coach retorna ao Office. O acesso exige participação interna ativa e autorização de microfone pelo navegador. A câmera é opcional. O vídeo de retorno é um quadro de treino com trechos da resposta. O vídeo de entrada é recebido e descartado sem análise de expressão. Não há réplica facial. O histórico textual continua no CRM segundo a política de coaching existente. Use apenas casos fictícios sem dados de clientes.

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

## Ativação independente da Vercel

1. Use um host Linux administrado pela equipe com IP público estável, WebRTC e TLS. Verifique propriedade dos dois nomes do Caddyfile.example antes de apontar o DNS. Instale o LiveKit Server 1.14.0 com chaves novas, fora do modo dev. Restrinja a porta HTTP 7880 ao proxy. Configure candidatos ICE públicos, transporte TCP e UDP e TURN com certificado para redes restritivas. Desative gravação e exportação. Não registre URLs com query, cabeçalhos, mídia ou corpo.
2. Instale este diretório em /opt/office-room. Prepare o ambiente e modelos conforme acima com HF_HOME e KOKORO_DIR do arquivo office-room.service em um host de build confiável. Confirme a procedência dos pesos. Execute sob usuário office-room dedicado, modelos somente para leitura. Servir um único processo de admissão. O serviço requer /etc/office-room/service.env apenas para root com LIVEKIT_API_KEY, LIVEKIT_API_SECRET, SUPABASE_ANON_KEY da Billion, OFFICE_ACCOUNT_ID e OFFICE_COACH_ID da conta e do perfil autorizados e OFFICE_GATEWAY_KEY aleatória de pelo menos 32 bytes. Nunca usar service role. Proteja o proxy contra requisições excessivas.
3. Configure na Vercel o mesmo OFFICE_GATEWAY_KEY somente no servidor do CRM. A rota /api/office-room não aceita destinos enviados pelo navegador. O GET verifica o LiveKit sem conceder acesso. O POST valida origem e exige token de membro nas RPCs. A resposta privada segue contract.json. O JWT de entrada da sala expira em 30 segundos e o servidor encerra a conexão em até 120 segundos. O piloto limita duas salas por processo, uma por membro e oito tentativas de turno por sala, além dos limites do CRM. Aplique OFFICE_GATEWAY_ENABLED=1 somente após verificar infraestrutura, licença, piloto e publicação conjunta. Remova a flag e redistribua para impedir novas entradas. Encerre sessões em andamento no serviço antes de desligá-lo.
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
