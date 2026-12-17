# Lia no Mac

Ensaio local de vendas com identificação de IA. Os quinze vídeos são respostas sintéticas preparadas antes do teste. O Faster Whisper reconhece uma pergunta em português, o roteiro escolhe uma resposta por assunto e o navegador toca o vídeo. Sem geração livre, CRM ou contato com clientes. A fala do participante permanece em memória. Use exemplos fictícios.

No Mac preparado pelo projeto, abra `Abrir.command` e visite [a sala local](http://127.0.0.1:3187) no Chrome. Permita o microfone só para o teste. Clique para falar, pergunte “Quanto custa o serviço por mês?” e clique de novo para ouvir a resposta. Experimente interromper, pedir uma integração ou falar com uma pessoa. Também é possível digitar uma pergunta com até 280 caracteres ou escolher um botão. Ao terminar, clique em Encerrar ensaio. Uma sessão por vez, até dois minutos. O servidor local permanece disponível até Control+C. Use uma máquina privada sem túnel, proxy ou compartilhamento de porta.

## Perguntas para testar

- “Meu time de vendas já dá conta. Por que eu precisaria disso?”
- “Isso se paga em quanto tempo?”
- “O que está incluído na implantação?”
- “Como ficam os dados de quem participa?”

O modo semântico opcional usa o Qwen3 4B e o llama.cpp já verificados no Mac conforme o [guia de instalação do Office](../../../office_voice/README.md). O arquivo de pesos públicos recebe a mesma conferência SHA-256. Cada pergunta usa um processo independente e um socket Unix privado. O modelo seleciona só o tema da pergunta entre as opções aprovadas. Os clipes não são personalizados para cada fala. Sem modelo validado, em erro ou demora, o servidor usa palavras-chave. A interrupção e a saída têm prioridade sobre a classificação. Nenhuma consulta ao histórico do Office.

## Preparar em outro Mac

Use o ambiente, modelos locais e licenças documentados no [Office](../../../office_voice/README.md), Python 3.11 ou posterior, Apple Silicon e FFmpeg. Reserve `artifacts/local/closer-pt/lia.png` na raiz para um retrato sintético aprovado, quadrado e frontal. Após conferir visualmente a origem e o SHA-256 do arquivo, execute nesta pasta com o ambiente do Office ativo.

```sh
python prepare.py
python prepare.py --video-with-approved-sha256 "$SHA256_APROVADO"
python lab.py
```

Para o teste de navegador, em outro terminal use `node smoke.cjs /caminho/pergunta-sintetica.wav` com uma fala sintética em português sobre o preço, PCM mono de 16 bits com menos de quatro segundos. Acrescente `--semantic` para verificar o reconhecimento de uma objeção indireta com o Qwen. Requer Chrome e o Playwright do Portal. O teste usa entrada simulada de áudio, simula falhas de vídeo e de inicialização do microfone e bloqueia solicitações externas da página. Consulte os caminhos independentes de [Anam](../anam/README.md) e [MuseTalk](../musetalk/README.md).
