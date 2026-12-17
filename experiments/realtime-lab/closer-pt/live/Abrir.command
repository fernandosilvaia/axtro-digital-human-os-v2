#!/bin/zsh -f
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
export HF_HUB_OFFLINE=1
echo "Preparando a Lia. O navegador abrirá quando a sala estiver pronta."
echo "Mantenha esta janela aberta durante o teste. Control+C desliga o servidor."
exec "$HOME/.local/share/axtro-office/venv/bin/python" server.py --open "$@"
