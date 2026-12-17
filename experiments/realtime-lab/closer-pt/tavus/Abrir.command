#!/bin/zsh -f
set -eu
unsetopt XTRACE VERBOSE
unset NODE_OPTIONS HISTFILE
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
cd -- "${0:A:h}"
print 'Lia na Tavus. A cobrança só pode começar depois do seu aceite na página.'
exec node server.mjs --live
