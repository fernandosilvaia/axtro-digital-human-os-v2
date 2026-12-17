# ADR 066. Conversa espontânea local da Lia

17/12/2026. IMP-03. A [ADR 064](ADR-064-closer-pt-lab.md) cobre o ensaio por seleção de clipes. Para testar diálogo de verdade no Mac, separar a nova sala privada de geração local em `experiments/realtime-lab/closer-pt/live/`. Alternativas são manter o ensaio guiado ou configurar externamente a Anam. Nenhuma conversa abre caminho para ferramenta, CRM, reserva, pagamento, provedor externo ou promoção. Manter o site e o catálogo independentes. Desligar encerrando o processo.

Qwen3 com llama.cpp isolado por sessão sobre socket Unix, Whisper, Kokoro e Ampixa usam modelos verificados já instalados. Contexto recente mínimo em memória, sem gravação ou log de conteúdo. Só aceitar propostas de fala em português adequadas ao ensaio. Bloquear alegações de ação, identidade humana e condições comerciais inventadas. Só a voz de catálogo da Lia fala. Nenhuma gravação ou resposta pronta de fallback. Falha visual indica voz com retrato estático. Sem síntese, exibir texto. Sem modelo, reportar indisponibilidade.

HTTP e WebSocket apenas em 127.0.0.1:3188, origem exata e uma conexão admitida após disclosure e consentimento. Tempo máximo de cinco minutos. Microfone restrito a gesto e permissão, com desligamento ao terminar ou sair. Sem câmera. Sessão e geração invalidam a saída anterior imediatamente ao interromper. Limitar tamanho e frequência, validar o primeiro evento antes de alocar o modelo. Métricas apenas de duração, custo e falhas genéricas. Os contratos privados da sala não mudam APIs públicas, tipos compartilhados ou tabelas. Testar origem, excesso, desconexão, barge-in, degradação e contexto por sessão.

## Referência visual autorizada

Autorização explícita para ensaio privado no Mac e na Anam com a imagem do avatar de vídeo da conta HeyGen. Extrair um único quadro, conferir integridade na inicialização, manter vídeo e referência exclusivamente em diretório local privado fora do Git. O renderizador gera novos movimentos condicionados ao áudio. Não usar áudio de origem ou clonar voz. Não publicar a imagem no Portal. A opção Anam requer criação manual de avatar autorizado na conta do operador e uso do ID daquele provedor, sem compartilhamento automático entre serviços.

Para reduzir a latência local, preferir a voz sintética brasileira Luciana quando o auxiliar Swift compilado estiver disponível. É um componente proprietário do macOS. A API AVSpeechSynthesizer do sistema entrega amostras na memória, sem abrir o alto-falante. Em falha, encerrar o processo antes de recorrer a Kokoro. A opção `--kokoro` dispensa o auxiliar e mantém o caminho original.

## Voz aberta em paralelo

17/12/2026. Separar o perfil de voz do Mac em 127.0.0.1:3188 do perfil Kokoro em 127.0.0.1:3189. Cada processo aceita sua própria origem e tem arquivo de autorização distinto, respectivamente .room e .room-kokoro. A segunda porta exige Kokoro e nunca inicia Luciana. A separação evita reutilizar silenciosamente outra voz ao reabrir um lançador. Usar uma sala por vez no teste. Mesmo protocolo de geração, cancelamento e encerramento.
