# Conversar com a Lia no Mac

Abra [Abrir.command](Abrir.command) no Finder e escolha uma sala. Use fones. Encerre a conversa antes de passar para a seguinte. O teste usa dados fictícios. Não compartilhe a tela privada, as chaves ou os endereços gerados pelo lançador.

1. [Mac com Kokoro](live/Abrir-Kokoro.command). A sala local pede seu aceite. Selecione **Entrar na sala** e **Ligar microfone**. Pode falar ou digitar. A voz é gerada pelo Kokoro, com Whisper, Qwen3 e Ampixa. Nenhuma resposta pré-gravada. Máximo de cinco minutos. [Guia local](live/README.md).
2. [Tavus com Phoenix 4.5](tavus/Abrir.command). Marque os dois aceites e selecione **Conversar com a Lia**. Permita o microfone. O perfil de teste usa rosto de catálogo e não tem acesso ao CRM. Uma chamada de até dois minutos por abertura. [Guia Tavus](tavus/README.md).
3. [Anam com Cara 4.1 Express](anam/Conversar.command). Cole a chave restrita na entrada oculta do Terminal. Autorize o uso da voz e o consumo do plano na página. **Iniciar** abre uma única sessão de até dois minutos. O atalho usa rosto de catálogo. [Guia Anam](anam/README.md).

Na Tavus e na Anam, a autorização e a disponibilidade de minutos dependem da conta. A permissão do microfone é separada do aceite do laboratório. Clique em **Encerrar** e use Control+C no Terminal correspondente para desligar cada serviço.

## Teste interno

Abra a [ficha de avaliação](avaliacao.html) no navegador. A mesma sequência de perguntas avalia a reação à objeção de preço, uma interrupção, o contexto e os limites da assistente. Use até dois minutos por sala para manter o mesmo intervalo. A nota é subjetiva e representa a combinação completa de voz, rosto, modelo e rede. Sem gravação ou transmissão das notas. É possível salvar em PDF no Mac. Os termos públicos da [Anam, seção 6(i)](https://anam.ai/terms-of-service) restringem análises comparativas. O operador informou autorização contratual específica para este ensaio interno. Outros usos precisam observar o contrato aplicável.

## Custo conectado

Referências públicas consultadas em 17/12/2026. O plano da conta pode ser diferente. Exemplo de 100 minutos faturáveis no ciclo, com mensalidade e excedentes, antes de impostos.

| Perfil de referência | Mensalidade e minutos | Minuto extra | 100 minutos no mês | Média por minuto |
| --- | --- | --- | --- | --- |
| [Tavus Builder](https://www.tavus.io/pricing) | US$ 59 por 175 | US$ 0,35 | US$ 59 | US$ 0,59 |
| [Anam Starter](https://anam.ai/pricing) | US$ 12 por 50 | US$ 0,16 | US$ 20 | US$ 0,20 |
| Mac local | Sem tarifa de mídia externa | US$ 0 de API | Despesa interna a medir | Dividir a despesa pelo uso |

Na [Anam](https://anam.ai/docs/resources/billing-and-limits), o silêncio consome minutos. Na tabela CVI da Tavus, considerar o mínimo de 30 segundos e arredondamento para 6 segundos por conversa. Para apurar a média real, use os minutos cobrados e o valor pago no mesmo período. Para medir o gasto incremental, confira o consumo da conta antes e depois do teste sem chamadas concorrentes. Uma chamada na franquia pode ter zero custo adicional. O tempo do navegador e os segundos de fala da IA não substituem o medidor do provedor.

## Verificação sem consumo externo

Na raiz do repositório com dependências instaladas e pacotes compilados, execute `node --test experiments/realtime-lab/closer-pt/{avaliacao.test.mjs,anam/lab.test.mjs,tavus/lab.test.mjs}` e `.venv/bin/python -m pytest -q tests/python/test_lia_live*.py`. Os testes de Chrome usam rede local e dados sintéticos. Não use sessões de participantes para testes automatizados.
