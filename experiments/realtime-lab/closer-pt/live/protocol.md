# Sessão de loopback, v1

Conexão a ws://127.0.0.1:3188/live para o perfil do Mac ou ws://127.0.0.1:3189/live para Kokoro, somente após consentimento. As duas origens usam autorizações independentes. Enviar JSON conforme control.schema.json. Eventos de resposta JSON com campo type. O primeiro é ready com seconds (300), mic e video (booleanos). Começar ouvindo o visitante. O servidor envia error com g=0 e text em caso de falha inicial. A identidade de IA é explícita na entrada. Geração g começa em 1 no cliente. Toda nova entrada com g maior substitui a anterior, inclusive cancel. Para enviar áudio, usar JSON com pcm em base64 puro de 0,1 a 15 segundos de PCM16 LE mono 16 kHz. A saída monotônica de cada geração usa os pacotes seguintes.

- heard com g e text para a fala reconhecida.
- status com g e text opcional de processamento ou degradação.
- reply com g e text da resposta completa em português.
- Um pacote WebSocket binário com toda a resposta em PCM16 LE mono 24 kHz, depois quadros JPEG individuais. Os primeiros 9 bytes são tipo (1 para PCM, 2 para JPEG), g uint32 BE e posição uint32 BE em unidades de 40 ms. Posição zero para o PCM. O relógio de reprodução do navegador inicia com o PCM, descarta quadros atrasados e limita a fila. Não aguardar vídeo para tocar áudio.
- done com g após enviar toda mídia. Não cortar áudio ainda em reprodução.
- error com g e text em caso de falha do turno.
- end encerra e limpa tudo. Uma desconexão também encerra. Não restabelecer automaticamente.

Não gravar o conteúdo. Não aceitar origens externas, comandos de ferramentas ou troca de identidade. As mensagens carregam uma geração por conexão. Validar limites e formato em ambos os lados.

Perfil privado selecionado no Mac. O servidor informa privatePortrait no evento ready. O retrato é uma referência de movimento. A voz de catálogo e todas as respostas são geradas localmente. A versão pública não acessa esta porta nem inclui mídias privadas.

O lançador guarda uma credencial aleatória por processo em arquivo privado com lock exclusivo. O navegador recebe o valor no fragmento local e imediatamente limpa a URL. Para abrir o WebSocket, exigir a origem da sala e o valor em Sec-WebSocket-Protocol antes do consentimento. Não registrar a URL de lançamento.
