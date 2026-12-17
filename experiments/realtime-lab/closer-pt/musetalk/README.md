# Closer em português com MuseTalk 1.5

Ensaio privado de uma fala gravada. O áudio define o idioma. A renderização em lote permite avaliar boca, dentes, pausas e sincronia. Não mede latência de diálogo, capacidade simultânea ou custo por minuto de uma sessão ao vivo. Consulte a [ADR 064](../../../../docs/adr/ADR-064-closer-pt-lab.md).

## Preparar no Mac

Do diretório raiz, simule com Python puro. O relatório é determinístico e nenhuma mídia é aberta.

```sh
lab=experiments/realtime-lab/closer-pt/musetalk
python3 "$lab/render.py"
```

Para validar o material sintético produzido pelo ensaio local, use FFmpeg e FFprobe. Trabalhe em pasta privada fora do Git e com espaço para quadros temporários. Use somente uma pessoa fictícia de frente, com direitos sobre imagem e voz. A opção `--synthetic` registra a declaração operacional do responsável na chamada. O programa não reconhece pessoas ou idiomas.

```sh
umask 077
base=artifacts/local/closer-pt
work=$(mktemp -d)
ffmpeg -nostdin -v error -i "$base/hello.mp4" -map 0:v:0 -an -c:v copy "$work/avatar.mp4"
python3 "$lab/render.py" --mode prepare --synthetic \
  --audio "$base/hello.wav" --video "$work/avatar.mp4" --out "$work/prepared"
```

O áudio deve ser WAV mono PCM16 de 16 ou 24 kHz, de 0,5 a 15 s, até 1 MiB. O MP4 deve ter uma única faixa H.264, 15 a 30 fps, cada dimensão entre 128 e 1280 pixels, até 465 quadros, 0,25 a 15,5 s e até 32 MiB. Prefira 24 fps com boca em repouso e rosto bem iluminado. O diretório de saída precisa ser novo. `prepared` contém duas cópias em `inputs/`, a tarefa `task.yaml` gerada em JSON compatível com YAML e `openavatar.yaml`. O [esquema privado](task.schema.json) inclui o exemplo válido, e os [contraexemplos](task-invalid.json) cobrem caminhos arbitrários.

## Renderizar na GPU do operador

Em Linux isolado, use um contêiner sem rede, sem segredos, sem volumes de clientes, com limites de memória e disco e apenas a GPU local autorizada. O processo confere que só existe a interface de loopback. Esse teste complementa o isolamento do contêiner. Monte uma revisão confiável do [MuseTalk](https://github.com/TMElyralab/MuseTalk/blob/main/scripts/inference.py) em `/opt/MuseTalk` somente para leitura, com ambiente Python CUDA compatível, FFmpeg com libx264 e FFprobe no PATH. Confira os [pesos oficiais](https://github.com/TMElyralab/MuseTalk/blob/main/download_weights.sh) e o [checkpoint S3FD local](https://github.com/TMElyralab/MuseTalk/blob/main/musetalk/utils/face_detection/detection/sfd/sfd_detector.py) na lista `MODEL_FILES` do CLI. Valide procedência, hashes e licenças de cada componente antes de carregar. O programa não instala pacotes ou pesos.

Disponibilize a pasta deste CLI em `/lab` e a pasta preparada em `/sample`, ambas somente para leitura. Reserve `/work` para a saída. Use o Python do ambiente do MuseTalk.

```sh
python /lab/render.py --mode render --synthetic --repo /opt/MuseTalk \
  --audio /sample/inputs/ptbr.wav --video /sample/inputs/avatar.mp4 \
  --timeout 300 --out /work/resultado
```

O CLI chama a [inferência v15](https://github.com/TMElyralab/MuseTalk/blob/main/inference.sh) com nomes internos fixos. O tempo limite de inferência aceita de 1 a 600 s. Ctrl+C e timeout encerram o grupo de processos. Só aceite `status=rendered` com `media_verified=true` e `resultado/amostra.mp4`. O programa verifica a presença, a duração de ambas as trilhas com tolerância de 250 ms e a decodificação. Confira a sincronia visual à parte. `inference_ms` inclui o carregamento do modelo. `compute_cost=null` indica custo desconhecido. Erros retornam código 1 e um motivo fixo. Não envie os arquivos para logs. Descarte os diretórios privados ao encerrar o ensaio.

## Integração parcial com OpenAvatarChat

O arquivo [openavatar.yaml](openavatar.yaml) recorta o [exemplo oficial](https://github.com/HumanAIGC-Engineering/OpenAvatarChat/blob/main/config/chat_with_openai_compatible_bailian_cosyvoice_musetalk.yaml) para o manipulador de interrupções e o [avatar MuseTalk](https://humanaigc-engineering.github.io/OpenAvatarChat/en/reference/handlers/avatar/musetalk.html). Em instalação offline própria com esse módulo e seus pesos, disponibilize `inputs/avatar.mp4` na raiz do OpenAvatarChat e reserve um diretório gravável exclusivo em `models/musetalk/avatar_model`. Use um cache vazio por avatar.

Este fragmento não inicia servidor, sala, reconhecimento, síntese de fala ou modelo conversacional. Para a futura prova interativa, será preciso ligar uma fonte local de áudio à entrada do manipulador, sincronizar a saída a 24 fps, descartar gerações interrompidas e validar uma única voz ativa. A renderização acima usa o CLI oficial diretamente. Nenhum desses ensaios autoriza implantação comercial.

## Verificação

```sh
.venv/bin/python -m pytest -q tests/python/test_closer_pt_musetalk.py
```

O teste de mídia usa uma cor sólida e um dublê que combina som e imagem. Ele requer FFmpeg com libx264 e FFprobe. Os demais testes rodam sem GPU.
