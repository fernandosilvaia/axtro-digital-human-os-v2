#!/bin/zsh -f
unsetopt XTRACE VERBOSE
unset HISTFILE ANAM_API_KEY ANAM_LAB_PIN ANAM_AVATAR_ID NODE_OPTIONS
unset NODE_DEBUG NODE_DEBUG_NATIVE NODE_TLS_REJECT_UNAUTHORIZED NODE_USE_ENV_PROXY NODE_EXTRA_CA_CERTS
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
if ! command -v node >/dev/null || ! node -e 'process.exit([24,26].includes(Number(process.versions.node.split(".")[0])) ? 0 : 1)'; then
  print -u2 'Instale ou selecione o Node.js 24 ou 26 para abrir este laboratório.'
  exit 1
fi

print 'Axtro Closer • Ensaio em português'
if [[ "${1-}" == --live || "${1-}" == --infisical ]]; then
  choice=2
else
  print '1   Simulação gratuita em texto, sem microfone (padrão)'
  print '2   Anam com vídeo e voz • até 120 segundos do seu plano'
  read -r 'choice?Escolha 1 ou 2 e pressione Enter [1] ' || exit 1
fi
read_key() {
  read -rs 'ANAM_API_KEY?Chave de teste da Anam (entrada oculta) ' || exit 1
  print
  if [[ -z "$ANAM_API_KEY" || "$ANAM_API_KEY" == *[[:space:]]* ]]; then
    print -u2 'Chave ausente ou com espaços. Nenhuma sessão iniciada.'
    exit 1
  fi
}
case "$choice" in
  1|'') ;;
  2)
    if [[ ! -r node_modules/anam.js ]]; then
      print -u2 'Prepare o SDK conforme o README antes de testar com a Anam.'
      exit 1
    fi
    if [[ "${1-}" == --infisical ]]; then
      print 'Consultando o Infisical. A chamada só começa com seu aceite na página.'
      print 'Mantenha este Terminal aberto. Para sair, clique em Encerrar e pressione Control+C aqui.'
      node server.mjs --live --open --infisical
      exit $?
    fi
    print 'Confira a tarifa da conta. As entradas a seguir ficam ocultas.'
    if [[ "${1-}" == --live ]]; then
      print 'Rosto e voz de catálogo. Uma sessão de até dois minutos, somente após o seu aceite na página.'
      print 'https://lab.anam.ai/api-keys • New Key • Restricted • permita apenas criar tokens de sessão.'
      read_key
      print 'Mantenha este Terminal aberto. Ao terminar, selecione Encerrar na página e pressione Control+C aqui.'
      # A chave passa pela entrada padrão. Não exportar para o ambiente dos processos.
      builtin print -rn -- "$ANAM_API_KEY" | node server.mjs --live --open
      exit $?
    fi
    print 'Para usar a imagem autorizada da Pri, copie o Avatar ID da Anam quando estiver Ready.'
    read -rs 'ANAM_AVATAR_ID?Avatar ID da Anam (Enter usa o rosto de catálogo) ' || exit 1
    print
    if [[ -n "$ANAM_AVATAR_ID" ]]; then
      if [[ ! "$ANAM_AVATAR_ID" =~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' ]]; then
        print -u2 'ID inválido. Copie o Avatar ID da Anam em formato UUID. Teste cancelado.'
        exit 1
      fi
      export ANAM_AVATAR_ID
      print 'Rosto personalizado da Anam selecionado. Voz sintética de catálogo.'
    else
      unset ANAM_AVATAR_ID
      print 'Rosto e voz de catálogo selecionados.'
    fi
    read_key
    print 'Gere um código descartável no seu gerenciador de senhas. Use de 16 a 64 letras, números, hífens ou sublinhados.'
    read -rs 'ANAM_LAB_PIN?Código local descartável ' || exit 1
    print
    if [[ ! "$ANAM_LAB_PIN" =~ '^[A-Za-z0-9_-]{16,64}$' || "$ANAM_LAB_PIN" == "$ANAM_API_KEY" ]]; then
      print -u2 'Use um código válido e diferente da chave. Teste pago cancelado.'
      exit 1
    fi
    print 'Na página, digite apenas o código descartável. Para iniciar a chamada, autorize o custo e o uso do microfone na tela.'
    export ANAM_API_KEY ANAM_LAB_PIN
    ;;
  *) print -u2 'Opção inválida. Nenhuma sessão iniciada.'; exit 1 ;;
esac
print 'Abra no Chrome o endereço local impresso abaixo. Mantenha este terminal aberto.'
print 'Ao terminar, clique em Encerrar e pressione Ctrl+C aqui.'
if [[ "$choice" == 2 ]]; then
  exec node server.mjs --live
fi
exec node server.mjs
