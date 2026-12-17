# Lia ao vivo no Mac

Abra `Abrir.command` no Mac preparado. Use o mesmo lançador para reabrir a página da sala já iniciada. Use o Chrome e fones. Marque o aceite, escolha **Entrar na sala** e **Ligar microfone**. Diga o que vende e faça uma pausa. Tente perguntar “Você lembra o que eu vendo?” e interromper a resposta com outra pergunta. Também dá para escrever. Encerrar libera a sala. Para parar o serviço, use Control+C no Terminal.

Esta é uma simulação privada de cinco minutos com uma IA. O software não consulta CRM, agenda ou contas de clientes. Use histórias fictícias. A conversa fica em memória, limitada aos quatro últimos pares de falas enviados ao modelo. O classificador de saída é uma proteção experimental. Não use o ensaio para fechar vendas, registrar compromissos ou definir condições comerciais.

## Imagem e voz

O lançador usa o quadro frontal do vídeo de referência do avatar autorizado quando o arquivo privado e seu digest estão disponíveis. A imagem aparece somente após o aceite. A gravação do HeyGen não toca na sala. Para o retrato fictício, inicie com `./Abrir.command --synthetic`. Arquivos de referência ficam em `artifacts/local/closer-pt`, fora do repositório. Use somente na máquina privada, sem túnel, gravação de tela ou encaminhamento de porta. Para outro provedor, consulte o [guia da Anam](../anam/README.md). Nada é enviado de um ambiente ao outro.

O reconhecimento é feito por Whisper. Qwen3 gera cada resposta com llama.cpp local em socket Unix privado. Ampixa gera movimento para o novo áudio no próprio Mac. O início do som independe da entrega dos quadros. Se o vídeo falhar, a voz segue com a imagem fixa. Se a síntese falhar, leia a resposta gerada. Sem inferência, o programa avisa e não inventa uma resposta.

Para reduzir a espera, esta máquina usa a voz sintética Luciana do macOS. Para preparar essa opção em outro Mac, execute `swiftc native_voice.swift -o ../../../../artifacts/local/closer-pt/native-voice` nesta pasta depois de preparar o laboratório. Para ouvir a voz do modelo aberto, use `./Abrir.command --kokoro`. Kokoro também assume se o binário local estiver ausente ou a voz nativa falhar. O áudio de referência do avatar nunca é usado.

## Preparação e verificação

Use o ambiente Python 3.11, pesos verificados e ferramentas já documentados no [laboratório do Office](../../../office_voice/README.md) e no [ensaio guiado](../mac/README.md). Nenhum modelo é baixado ao conversar. A instalação local inclui o retrato do ensaio, o classificador agora usado como gerador e a saída de som. O contrato de mídia está em [protocol.md](protocol.md).

Para o teste de navegador, com a sala livre, use `node smoke.cjs /caminho/pergunta-sintetica.wav`. A pergunta deve ser sobre preço, mono, com um segundo de silêncio antes e depois. Acrescente `--private` para exigir o avatar autorizado. O teste usa áudio sintético, verifica a continuidade de um assunto inédito, reprodução de quadros, interrupção e encerramento sem guardar retratos ou falas. Na raiz, execute `.venv/bin/python -m pytest -q tests/python/test_lia_live*.py` para testes sem modelos.

Os números do Terminal são tempos acumulados desde a chegada da pergunta completa. Para áudio, somar o intervalo de silêncio do detector de fim de fala (680 ms), programação do navegador (65 ms) e atrasos de transporte e reprodução. A duração sintetizada inclui respostas interrompidas. Não há taxa externa de mídia por minuto conectado ou sintetizado no ensaio do Mac. Energia, equipamento e suporte não foram medidos. O preço da Anam é independente.
