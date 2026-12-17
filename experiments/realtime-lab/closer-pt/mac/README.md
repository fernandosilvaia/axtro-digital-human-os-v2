# Lia no Mac

Ensaio local de vendas com identificação de IA. Os nove vídeos são respostas sintéticas preparadas antes do teste. O Faster Whisper reconhece uma pergunta em português, o roteiro escolhe uma resposta por assunto e o navegador toca o vídeo. Sem geração livre, CRM ou contato com clientes. A fala do participante permanece em memória. Use exemplos fictícios.

No Mac preparado pelo projeto, abra `Abrir.command` e visite [a sala local](http://127.0.0.1:3187) no Chrome. Permita o microfone só para o teste. Clique para falar, pergunte “Quanto custa o serviço por mês?” e clique de novo para ouvir a resposta. Experimente interromper, pedir uma integração ou falar com uma pessoa. Há botões de pergunta caso o reconhecimento esteja desligado. Ao terminar, clique em Encerrar ensaio. Uma sessão por vez, até dois minutos. O servidor local permanece disponível até Control+C. Use uma máquina privada sem túnel, proxy ou compartilhamento de porta.

## Preparar em outro Mac

Use o ambiente, modelos locais e licenças documentados no [Office](../../../office_voice/README.md), Python 3.11 ou posterior, Apple Silicon e FFmpeg. Reserve `artifacts/local/closer-pt/lia.png` na raiz para um retrato sintético aprovado, quadrado e frontal. Após conferir visualmente a origem e o SHA-256 do arquivo, execute nesta pasta com o ambiente do Office ativo.

```sh
python prepare.py
python prepare.py --video-with-approved-sha256 "$SHA256_APROVADO"
python lab.py
```

Para o teste de navegador, em outro terminal use `node smoke.cjs /caminho/pergunta-sintetica.wav` com uma fala sintética em português sobre o preço, PCM mono de 16 bits com menos de quatro segundos. Requer Chrome e o Playwright do Portal. O teste usa entrada simulada de áudio, simula falhas de vídeo e de inicialização do microfone e bloqueia solicitações externas da página. Consulte os caminhos independentes de [Anam](../anam/README.md) e [MuseTalk](../musetalk/README.md).
