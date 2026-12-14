# ADR 061. Apresentadores do Office

Extensão reversível da ADR 060. O CRM escolhe uma mesa ou coaching, o servidor valida membro, conta, presença e perfil autorizado. O navegador não fornece nome, retrato, identidade do membro nem credencial de infraestrutura. O atendimento de mesa usa desk_turn com histórico efêmero e o coaching usa room_turn com a sessão existente. Uma voz por sala e uma sala por membro.

O renderizador experimental Ampixa substitui o quadro apenas com recurso visual autorizado, identificado como IA. Testar o modelo local antes de adotar padrão. Interrupção invalida a geração anterior. Falha de vídeo mantém o áudio e sinaliza a degradação. Sem clonagem, análise de imagem ou identidade de pessoas reais.

Consultas de tarefas são limitadas às próprias pendências. Um comando determinístico do membro solicita a consulta com o escopo da sessão. Só o recibo conferido permite anunciar números. Nenhum comando executa texto livre da IA, envia comunicação ou muda conta. Retirar a configuração por agente ou desativar o gateway reverte o atendimento para chat.

O piloto usa a infraestrutura LiveKit Cloud da Axtro autorizada para o Office. O acesso ao projeto é compartilhado com uma operação pausada, sem consultar suas salas. A autoridade de criação fica no processo de mídia. A Vercel troca solicitações e respostas cifradas com esse processo pelo Realtime do próprio CRM. O operador mantém uma única instância por chave. Reiniciar o serviço interrompe chamadas existentes. Enquanto não houver autorização de animação por retrato, oferecer uma demonstração opcional com personagem original ou quadro. Não gravar retratos, mídia ou credenciais no repositório.

Emenda de 13/12/2026. O responsável confirmou a origem sintética do retrato da coach. Retirar o rosto opcional da API, do serviço e da interface. Associar a imagem conferida ao perfil da coach e validar seu vínculo no início da chamada. Se houver mudança, manter o quadro até nova verificação. A adaptação de pronúncia pertence à síntese, preservando o texto confirmado pelo CRM. A preparação antecipada de áudio fica limitada ao próximo trecho do mesmo turno e é descartada por interrupção.
