# Lia ao vivo no Mac

Para testar a voz aberta, abra **Abrir-Kokoro.command** no Mac preparado. Use o Chrome e fones. Marque o aceite, escolha **Entrar na sala** e **Ligar microfone**. Diga o que vende e faça uma pausa. Tente perguntar “Você lembra o que eu vendo?” e interromper a resposta com outra pergunta. Também dá para escrever. **Encerrar** libera a sala. Para parar o serviço, use Control+C no Terminal.

O atalho do Kokoro abre uma sala própria em 127.0.0.1 na porta 3189. **Abrir.command** continua disponível na porta 3188 para testar a voz nativa do Mac. Cada sala tem sua própria autorização local. Use o mesmo atalho para voltar à sala desejada. Encerre a conversa antes de iniciar outra, para evitar eco e disputa pelos recursos do Mac.

Esta é uma simulação privada de cinco minutos com uma IA. O software não consulta CRM, agenda ou contas de clientes. Use histórias fictícias. A conversa fica em memória, limitada aos quatro últimos pares de falas enviados ao modelo. O classificador de saída é uma proteção experimental. Não use o ensaio para fechar vendas, registrar compromissos ou definir condições comerciais.

## Imagem e voz

O lançador usa o quadro frontal do vídeo de referência do avatar autorizado quando o arquivo privado e seu digest estão disponíveis. A imagem aparece somente após o aceite. A gravação do HeyGen não toca na sala. Para o retrato fictício, inicie com `./Abrir.command --synthetic`. Arquivos de referência ficam em `artifacts/local/closer-pt`, fora do repositório. Use somente na máquina privada, sem túnel, gravação de tela ou encaminhamento de porta. Para outro provedor, consulte o [guia da Anam](../anam/README.md). Nada é enviado de um ambiente ao outro.

O reconhecimento é feito por Whisper. Qwen3 gera cada resposta com llama.cpp local em socket Unix privado. Ampixa gera movimento para o novo áudio no próprio Mac. O início do som independe da entrega dos quadros. Se o vídeo falhar, a voz segue com a imagem fixa. Se a síntese falhar, leia a resposta gerada. Sem inferência, o programa avisa e não inventa uma resposta.

Na porta 3188, a voz preferencial é a Luciana do macOS. Para preparar essa opção em outro Mac, execute `swiftc native_voice.swift -o ../../../../artifacts/local/closer-pt/native-voice` nesta pasta depois de preparar o laboratório. Kokoro assume se o binário local estiver ausente ou a voz nativa falhar. Na porta 3189, o lançador usa `./Abrir.command --kokoro` e exige o modelo local Kokoro para iniciar. O áudio de referência do avatar nunca é usado.

## Preparação e verificação

Use o ambiente Python 3.11, pesos verificados e ferramentas já documentados no [laboratório do Office](../../../office_voice/README.md) e no [ensaio guiado](../mac/README.md). Nenhum modelo é baixado ao conversar. A instalação local inclui o retrato do ensaio, o classificador agora usado como gerador e a saída de som. O contrato de mídia está em [protocol.md](protocol.md).

Para o teste de navegador, com a sala livre, use `node smoke.cjs /caminho/pergunta-sintetica.wav`. A pergunta deve ser sobre preço, mono, com um segundo de silêncio antes e depois. Acrescente `--private` para exigir o avatar autorizado. O teste usa áudio sintético, verifica a continuidade de um assunto inédito, reprodução de quadros, interrupção e encerramento sem guardar retratos ou falas. Na raiz, execute `.venv/bin/python -m pytest -q tests/python/test_lia_live*.py` para testes sem modelos.

Acrescente `--kokoro` ao comando de teste do navegador para usar a sala 3189. O teste mede o tempo entre o envio da pergunta completa e o som agendado no Web Audio e o primeiro quadro desenhado. A programação de áudio de 65 ms já está incluída nessa medição. Para estimar a espera desde o fim da fala, acrescente os 680 ms de silêncio do detector. A medição não inclui a latência física do alto-falante.

Os tempos por turno começam com a chegada da pergunta completa. Ao fim da sessão, connected_s vai do aviso de prontidão até a saída do laço de conversa e total_s inclui a preparação e limpeza. A duração sintetizada inclui respostas interrompidas. O teste do navegador estima separadamente quanto o Web Audio reproduziu até cada corte. Não há taxa externa de mídia por minuto conectado ou reproduzido no ensaio do Mac. Energia, equipamento e suporte não foram medidos. O preço da Anam é independente.
