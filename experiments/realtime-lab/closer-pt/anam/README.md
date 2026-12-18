# Lia • Axtro Closer em português com a Anam

Ensaio individual de IMP-03 conforme a [ADR 064](../../../../docs/adr/ADR-064-closer-pt-lab.md). A Lia mantém a voz sintética do catálogo e pode usar um avatar autorizado da sua conta Anam. A conversa com vídeo é gerada durante a sessão. Não há acesso ao portal, CRM, agenda, ferramentas ou dados de clientes. Use apenas cenários fictícios. A finalidade é um teste funcional. Qualquer comparação de desempenho depende de autorização contratual específica.

## Conversar com a Lia no Mac

1. Dê um duplo clique em [Conversar.command](Conversar.command) ou escolha **3** no menu do laboratório. O atalho lê a chave restrita no Infisical e abre a sala com rosto e voz de catálogo. Mantenha o Terminal aberto.
2. Inicie em até cinco minutos. O código de acesso é aleatório e sai do endereço assim que a página carrega. Se recarregar a aba ou perder o prazo, feche a sala e reabra o atalho. O servidor do atalho encerra automaticamente após oito minutos.
3. Confira a [tarifa e o saldo da conta](https://lab.anam.ai/subscription). Aceite a identificação de IA, o envio da voz e o consumo do plano. Clique em **Iniciar** e permita o microfone. Ele começa silenciado. A apresentação deve começar com “Oi, eu sou a Lia, assistente de inteligência artificial da Axtro”. Se ouvir essa abertura em português, clique em **Sim, ligar meu microfone** e converse. Se o nome ou o idioma forem outros, selecione **Não, encerrar**. Sem confirmação, a sala fecha 20 segundos após o início da reprodução. Para concluir, clique em **Encerrar** e pressione **Control+C** no Terminal.

Em 17/12/2026, o [Starter](https://anam.ai/pricing) incluía 50 minutos por US$ 12 mensais. Dois minutos inteiros fora da franquia a US$ 0,16/min equivaleriam a US$ 0,32. A estimativa ao encerrar usa o intervalo entre a conexão observada no navegador e o fim local, incluindo o silêncio. A abertura da sessão e o desligamento remoto podem ter outros horários. Confirme o consumo real no [faturamento da Anam](https://anam.ai/docs/resources/billing-and-limits). O atalho não compra nem altera planos.

## Configuração do Infisical no Mac

O atalho pede uma [persona temporária](https://anam.ai/docs/api-reference/sessions/create-session-token) com a [configuração da Lia](persona.schema.json) completa a cada sessão. A tentativa por ID de uma persona salva em rascunho produziu uma apresentação divergente. O perfil na conta continua intacto. O lançador ignora o antigo arquivo local de referência, recusa qualquer seleção de persona no navegador e não usa uma persona salva como alternativa.

O parâmetro de [idioma](https://anam.ai/docs/personas/voices/multilingual) orienta o reconhecimento de português. A fala combina a voz Roberta, o modelo, as instruções em português brasileiro e uma saudação fixa. O rosto de catálogo Liv usa [Cara 4.1 Express com expressão acolhedora](https://anam.ai/docs/personas/director-notes). Uma faixa de áudio silenciosa entra no SDK antes da confirmação. A verificação de energia detecta apenas presença de som. O idioma e o nome são confirmados pelo participante. Sem confirmação, descartar a rodada para naturalidade e latência, preservando o aviso de possível consumo.

Cada tentativa recebe um rótulo aleatório. Após o [evento de sessão pronta](https://anam.ai/docs/javascript-sdk/reference/event-types), compare os oito caracteres exibidos com o início do ID em **Sessions** e confira o horário. A sessão temporária pode não ter um ID de persona salva. Divergência ou ausência da referência exige apuração antes de atribuir a cobrança.

O Mac usa a [CLI oficial do Infisical](https://infisical.com/docs/cli/install) 0.46.1 pelo Homebrew em Apple Silicon. Para renovar o acesso, use `infisical login --profile axtro-closer-lia --domain=https://app.infisical.com`. Em instalação nova, use `--save-as axtro-closer-lia` no lugar de `--profile axtro-closer-lia` e confira a organização. O arquivo ignorado `artifacts/local/closer-pt/infisical-project-id` na raiz do repositório contém somente o UUID do projeto axtro-closer.

Reserve a pasta `/lia-anam` em Development (`dev`) para `ANAM_API_KEY`. A CLI pode consultar a pasta inteira para localizar um nome. Importações, substituições pessoais e expansão de referências ficam desativadas. Erros de acesso interrompem a abertura sem recorrer a outras contas, ao ambiente ou a um pedido de chave. Nunca imprima o valor no Terminal.

Em [API Keys](https://lab.anam.ai/api-keys), a [chave restrita](https://anam.ai/docs/javascript-sdk/api-key) deve permitir somente **Create session tokens**, com **None** em **All resources**. A credencial permanente fica no cofre. O processo local a recebe em memória. O navegador da conversa recebe apenas acesso temporário após o aceite. O modo manual `./Abrir.command --live` continua disponível por escolha explícita, com entrada oculta no Terminal.

## Avatar personalizado e código manual

1. Para o teste privado autorizado com a imagem da Pri, abra [Criar avatar na Anam](https://lab.anam.ai/build?action=create&tab=avatar). Em **Choose a photo**, selecione `artifacts/local/closer-pt/pri/portrait.png` na raiz do projeto. Confira o enquadramento, dê um nome e selecione **Create avatar**. Quando aparecer **Ready**, use **Copy avatar ID**. Esse é o UUID da Anam. O identificador do HeyGen pertence a outro serviço. O envio da imagem ocorre somente no painel da Anam. O lançador não envia o arquivo nem clona voz.
2. Para a opção manual, use a chave restrita acima e gere um código local descartável de 16 a 64 letras, números, hífens ou sublinhados no gerenciador de senhas. Use valores diferentes para código, chave e avatar. Os caminhos manuais usam a configuração temporária da Lia, com nome, voz brasileira, idioma, modelo e saudação explícitos.

Consulte os guias oficiais de [avatares personalizados](https://anam.ai/docs/personas/avatars/custom-avatars) e [chaves de API](https://anam.ai/docs/javascript-sdk/api-key).

## Menu manual no Mac

Com Node.js 24 ou 26 instalado, dê um duplo clique em **Abrir.command**. Pressione **Enter** para simular gratuitamente ou **2** e **Enter** para usar a Anam após preparar o SDK abaixo. Abra no Chrome o endereço local impresso no Terminal e mantenha essa janela aberta.

Na opção **2**, informe o UUID do avatar da Anam, a chave e o código descartável, nessa ordem. Deixe somente o UUID vazio se preferir o rosto do catálogo. O lançador oculta os três durante a digitação e não os grava em arquivo ou no histórico. No navegador, digite apenas o código descartável e autorize na tela o custo da sessão e o uso do microfone. Ao terminar, clique em **Encerrar** e pressione **Ctrl+C** no Terminal.

## Teste gratuito

Na raiz do projeto, use Node 24 ou 26.

```sh
cd experiments/realtime-lab/closer-pt/anam
node server.mjs
```

Abra o endereço impresso no terminal em Chrome. Aceite a identificação de IA, inicie, selecione a objeção, interrompa e encerre. O dublê local usa somente texto e dispensa instalação. Mesmo com credenciais no ambiente, este comando permanece local. Encerre o processo com Ctrl+C. Reinicie para outro teste.

## Vídeo e voz com custo

Confirme antes a disponibilidade do modelo Cara 4.1 Express, a tarifa, o saldo e os termos de uso da conta. Faça o teste numa máquina privada, sem proxy, túnel, gravação de tela ou extensão que inspecione tráfego.

O SDK oficial [@anam-ai/js-sdk 4.31.0](https://www.npmjs.com/package/@anam-ai/js-sdk/v/4.31.0) (MIT) gerencia o WebRTC e a interrupção. Ele fica fora das dependências de produção. O servidor verifica o SHA-256 do arquivo antes de servir o SDK, sem CDN. A alternativa é o dublê local. Para preparar uma nova cópia deste laboratório, execute uma vez nesta pasta.

```sh
(
  set -e
  mkdir -p node_modules
  curl -fsS https://registry.npmjs.org/@anam-ai/js-sdk/-/js-sdk-4.31.0.tgz -o node_modules/sdk.tgz
  echo "50ef9afabf4f746e414a6b1c9516753c35a031201d873be482bcad102521595f  node_modules/sdk.tgz" | shasum -a 256 -c -
  tar -xOzf node_modules/sdk.tgz package/dist/umd/anam.js > node_modules/anam.js
  tar -xOzf node_modules/sdk.tgz package/dist/umd/anam.js.LICENSE.txt > node_modules/anam.js.LICENSE.txt
)
```

Como alternativa ao duplo clique, execute o lançador no Terminal a partir desta pasta e escolha **2**.

```zsh
./Abrir.command
```

O modo pago recusa configuração incompleta. Abra a URL local, confirme a identificação de IA, o uso da voz e o gasto de uma sessão. Digite somente o código local e permita o microfone. A chave permanece no servidor. A câmera do participante fica desabilitada. Converse em português, interrompa uma resposta e use **Encerrar** antes de sair. A voz será processada pela Anam. Solicitamos gravação e armazenamento de transcrições desativados. Isso não garante retenção zero de metadados.

## Limites e verificação

- O servidor atende apenas em 127.0.0.1, porta aleatória. Valida host, origem, cabeçalhos e o [pedido de admissão](admission.schema.json). Há cinco minutos para iniciar e três tentativas de código.
- Antes da emissão, o servidor registra no terminal apenas o aceite, versão, modo, horário e identificador aleatório. Uma emissão por processo, inclusive se o resultado for incerto. Sem repetição automática. O navegador recebe uma [credencial de sessão](session.schema.json) efêmera para o SDK.
- A [API de emissão](https://anam.ai/docs/api-reference/sessions/create-session-token) recebe maxSessions igual a 1, validade de 120 segundos e duração máxima de 120 segundos. O navegador encerra em até 120 segundos após obter a credencial. A emissão expira em 8 segundos e o navegador desiste da conexão em 25 segundos. O limite de tempo não fixa o preço em reais. Confira o consumo na conta após o teste.
- **Interromper fala** sinaliza a interrupção ao [SDK](https://anam.ai/docs/javascript-sdk/quickstart). **Encerrar** desliga as faixas locais imediatamente e solicita o fim do streaming. Em caso de falha, feche a aba e confira a sessão no provedor antes de repetir.
- Execute `node --test lab.test.mjs` com as dependências de desenvolvimento do portal e Chrome instalados. Os testes usam dublês da CLI, HTTP, mídia e SDK. Se o pacote oficial estiver presente, o Chrome também inicializa o cliente com um valor sintético, sem abrir uma sessão. Uma conversa paga, a naturalidade da voz e o funcionamento na rede real ainda precisam de teste autorizado.
