# ADR 060. Transporte independente para coaching

Aceita em 13/12/2026 como experimento limitado ao Office. Mantém ADR 003 e 049. A sala isolada é um adaptador de mídia para a conversa autorizada pelo CRM. O CRM permanece dono das permissões, turno e histórico. Sem alteração de eventos, ferramentas ou estados do kernel.

A admissão usa credencial do usuário apenas no servidor confiável e valida vínculo ativo com a sala. Emite concessões efêmeras de uma única sala com identidades aleatórias. A câmera opcional não é armazenada nem usada para inferências. LiveKit recebe mídia, Pipecat delimita fala e Whisper local transcreve. Uma interrupção invalida áudio antigo. Não sintetizar histórico nem expor tokens em telemetria. O quadro de treino é identificado como tal. Um rosto animado realista exige outra integração e direitos de mídia.

O experimento é reversível pela retirada da configuração do serviço e preserva o chat. Não determina fornecedor definitivo. O acesso público depende de TLS, infraestrutura de mídia e validação de custo e qualidade.
