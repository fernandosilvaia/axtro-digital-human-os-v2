#!/bin/zsh -f
set -eu
cd -- "${0:A:h}"
print 'Lia ao vivo · ensaio privado em português'
print '1   Mac com Kokoro · sem tarifa de mídia · até 5 minutos'
print '2   Tavus · até 2 minutos do plano · rosto de catálogo'
print '3   Anam · ensaio individual de até 2 minutos · chave restrita'
print 'Use fones e dados fictícios. Encerre uma conversa antes de iniciar a próxima.'
read -r 'opcao?Escolha 1, 2 ou 3 e pressione Enter. ' || exit 1
case "$opcao" in
  1) exec ./live/Abrir-Kokoro.command ;;
  2) exec ./tavus/Abrir.command ;;
  3) exec ./anam/Abrir.command --live ;;
  *) print 'Nenhuma sala aberta.'; exit 1 ;;
esac
