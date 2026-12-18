# Tavus com a Lia

No Mac preparado, abra [Abrir.command](Abrir.command). A página exige confirmação de uso da voz e da tarifa. Use dados fictícios. A Tavus usa a voz e o rosto de catálogo Rose Business, motor Phoenix 4.5, e a instrução de falar português brasileiro. A [configuração de reconhecimento](https://docs.tavus.io/sections/conversational-video-interface/language-support) é pt. Confirme o sotaque por escuta.

Uma entrada válida por 30 minutos e uma tentativa de criação por processo. A sala é exclusiva para a Lia e o participante. O navegador testa o microfone antes da criação, sem usar a câmera. O servidor solicita dois minutos no máximo, 60 segundos de tolerância para sala vazia e dez após a saída. O limite local inclui a conexão. O tempo da interface pode divergir da cobrança. A fatura da conta prevalece sobre os [preços públicos](https://www.tavus.io/pricing).

Após o aceite, permita o microfone. O navegador tem até 30 segundos para obter o áudio local e carregar o cliente da Daily. Uma falha nessa etapa impede o pedido de criação da sala. O laboratório usa a mesma faixa de microfone ao entrar. A câmera permanece bloqueada.

Depois, a sala tem até 45 segundos para conectar e começar a reproduzir o áudio e o vídeo. Se o navegador bloquear a reprodução, pressione **Ativar som e vídeo**. Espere a Lia se apresentar antes de falar. O relógio da chamada conta desde o pedido da sala e inclui a conexão. A duração exibida ao final começa quando há entrada e reprodução nas duas faixas. Se a entrada falhar, confira o consumo da tentativa separadamente e descarte essa rodada da comparação de voz.

Selecione **Encerrar chamada** e aguarde a confirmação. Se faltar confirmação, verifique a conta antes de repetir. Em caso de recarga, expiração ou necessidade de outro teste, encerre o processo no Terminal com Control+C e abra o lançador novamente. Não compartilhe a URL nem abra o laboratório por túnel. A abertura direta sem o lançador não permite iniciar chamadas.

## Configuração do projeto

Node.js 24 ou 26, pacotes do workspace compilados e dependências do Portal instaladas. O servidor lê a credencial da Tavus somente em execução explícita. Reusa o adaptador do repositório e verifica o arquivo local do Daily 0.91.0 antes de entregá-lo. Nada é adicionado ao Portal. A credencial da API não vai para o navegador. A sessão usa o ingresso efêmero do SDK, fora da URL. O acesso de lançamento local chega por fragmento descartado imediatamente.

O Mac já tem perfil verificado. Para uma instalação nova com permissão de criar um [PAL](https://docs.tavus.io/api-reference/pals/create-pal), preparar a pasta privada de artefatos do laboratório e executar `node provider.mjs --prepare` nesta pasta. O comando cria somente o perfil definido no contrato local e guarda a referência fora do Git. Se a criação ficar pendente, reconciliar na conta antes de repetir. A inicialização e a entrada relêem o perfil e recusam divergência de rosto, idioma, instrução, identificação de IA, percepção, ferramentas ou fontes externas. A reversão local consiste em parar o processo. A remoção externa do perfil precisa ser feita separadamente na conta responsável.

Veja o [contrato de sessão](protocol.md), a [criação da conversa](https://docs.tavus.io/api-reference/conversations/create-conversation) e o [encerramento](https://docs.tavus.io/api-reference/conversations/end-conversation). O teste não afere os custos do modelo de geração de filmes do site.
