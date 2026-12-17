#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export HF_HUB_OFFLINE=1
echo "Abra http://127.0.0.1:3187 após o aviso de inicialização. Para sair, use Control+C."
exec "$HOME/.local/share/axtro-office/venv/bin/python" lab.py
