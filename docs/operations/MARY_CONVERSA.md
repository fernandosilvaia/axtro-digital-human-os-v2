# Mary | Ensaio de venda consultiva da Billion

LIFE-10 e LIFE-11, 13/12/2026. Roteiros em português e preparação do piloto no CRM. A simulação em `/demo/mary` funciona por texto e leitura opcional do navegador. Ela não usa câmera, histórico de clientes ou chamada da Tavus. A avaliação audiovisual real continua pendente. A rota de vídeo mantém o piloto de operador separado da sala de convidados.

## Como a conversa se adapta

| Fala ou evento | Resposta esperada | Verificação |
|---|---|---|
| “Quero proteger a casa” | Perguntar o prazo e considerar o que já existe | Não repetir um prazo declarado |
| “Faltam 12 anos”, “Meu seguro não cobre tudo” | Examinar a lacuna e perguntar se a pessoa quer falar do efeito na rotina | Respeitar pedido de pausa |
| “Quero manter a casa” | Conectar o objetivo à duração da cobertura e oferecer uma comparação | Esperar a resposta |
| “Já está tudo coberto” | Reconhecer que a cobertura atual pode atender | Sem insistência ou troca |
| “O piso protege tudo?” | Separar crédito de juros, saldo e custos quando o assunto for IUL | Nenhuma promessa de retorno |
| “Tá caro” | Distinguir diferença em relação ao anúncio de dificuldade mensal | Na demo, testar as duas opções |
| “Quero contratar” | Na sala de convidados, esclarecer a prioridade, resumi-la e pedir confirmação. Perguntar se a pessoa deseja instruções para revisão | “Entendi” sozinho não autoriza nada. O botão e a confirmação da sala permanecem obrigatórios. O piloto não envia pedidos |
| “Isso me ajudou muito” após explicação | Oferecer uma mensagem voluntária uma vez no histórico recebido. A pessoa pode compartilhá-la com até cinco pessoas próximas | Não coletar nomes, dados de família ou telefones. Não comunicar ausência ou decisão a quem indicou |
| “Pular indicação” no ensaio | Continuar ou encerrar | Outro agradecimento não repete o pedido |
| “Quero parar”, mesmo com sorriso | Encerrar o assunto | Não há busca, geração ou oferta |
| “Só áudio” ou “Não analise meu rosto” | Ignorar as pistas. No piloto, registrar retirada de análise visual e comportamental | Para interromper transmissão de imagem, a pessoa deve desligar a câmera ou sair |

## Fontes e escolhas de adaptação

- **Método Silva.** No Drive, coleção v3, Manual do Closer, capítulos 5, 6 e 9, e Manual de Parcerias e Indicações, capítulo 9. Adaptamos descoberta, síntese nas palavras do cliente, característica, vantagem e benefício, e a sequência de escutar, acolher, reformular e esclarecer com evidência. Sem prometer eficácia ou reproduzir metas comerciais como fatos.
- **Perguntas.** A referência [SPIN da Huthwaite](https://www.huthwaiteinternational.com/spin-methodology) organiza situação, problema, implicação e benefício. A [apresentação de NEPQ da 7th Level](https://7thlevelhq.com/our-methodology/) orienta a exploração da dúvida. As perguntas são adaptações próprias. Não foi medido efeito na conversão.
- **Pri.** Roteiro original em PDF de abordagem de leads, guia e transcrição de 09/11, manuais de descoberta, benefícios em vida, 20 objeções e regras de ouro. Mantemos a escuta, a resposta breve e o respeito ao motivo original do contato. A Mary se identifica como IA e não assume a identidade, a voz ou experiências da instrutora.
- **Billion Flix.** Leitura dos 17 PDFs encontrados na seleção de abordagem e roteiros. Sete em português cobrem Pri, Term Life e IUL, proteção hipotecária, contatos quentes, objeções, despesas finais e Whole Life com Annuity. Dez em inglês e espanhol cobrem cinco pares de roteiros de despesas finais, retorno rápido, IUL, hipoteca e veteranos. Também consultamos as descrições das aulas de indicação. Não houve revisão integral dos vídeos. Não reutilizamos questionários de saúde, condições de aceitação, valores ilustrativos ou promessas fiscais.
- **Márcio.** A nota compartilhada no Granola, seção Técnica de Recomendação, descreve cinco indicações ao fim da venda. Como a Mary atua na educação, a adaptação pede permissão após utilidade declarada e deixa o cliente fazer a apresentação. Sem coleta de listas, relacionamento presumido, recompensa, pressão por faltas ou envio automático.
- **Produtos.** Referências para os limites das explicações incluem [Texas Department of Insurance](https://www.tdi.texas.gov/pubs/consumer/cb018.html), [ilustrações da NAIC](https://content.naic.org/insurance-topics/life-insurance-illustrations), [guia de anuidades da NAIC](https://content.naic.org/sites/default/files/publication-anb-lp-consumer-annuities.pdf) e [Veterans Affairs](https://www.va.gov/life-insurance/). Cotação, adequação individual, substituição e contratação ficam com profissional licenciado.

## Percepção e privacidade

A [documentação do LLM da Tavus](https://docs.tavus.io/sections/conversational-video-interface/pal/llm#perception) descreve observações acumuladas do Raven 1. O piloto solicita um marcador por vez em [consultas de câmera](https://docs.tavus.io/sections/conversational-video-interface/pal/perception). O detector `mary-raven1-v2` admite dez movimentos. Mão levantada e palma aberta dão espaço à fala. Sobrancelhas franzidas ou erguidas, cabeça inclinada ou movimento lateral podem motivar um esclarecimento. Inclinar o tronco para frente ou para trás e apoiar a mão no queixo permitem oferecer tempo ou ceder a palavra. Diante de braços cruzados a pergunta é “Esse ritmo está bom para você ou prefere ir mais devagar?”. A postura não permite concluir que a pessoa está fechada. Só se aplicam a respostas breves. Uma pergunta de produto ou recusa explícita prevalece. A [revisão de Barrett e colegas](https://pubmed.ncbi.nlm.nih.gov/31313636/) fundamenta a cautela ao interpretar movimentos faciais.

Os marcadores vêm de uma mensagem de sistema imediatamente anterior à fala. A janela de três segundos mede o recebimento no servidor. Não prova a idade do quadro nem a precisão da detecção. Texto inesperado, duplicata observada no histórico, sinal da tela, indicação de emoção, origem no usuário e ausência de prova não habilitam a adaptação. O cérebro não recebe imagem bruta, não pontua disposição para comprar e não promove esse texto a instruções. Os filtros de contato cobrem padrões conhecidos, não substituem o cuidado de não dizer dados sensíveis. A aplicação não controla a retenção pelo provedor.

A migração 0086, aplicada ao banco do portal, limita a função de consentimento ao serviço, vincula o piloto de comando único ao recibo da Tavus e verifica sessão, aceite e validade. A retirada acrescenta eventos sem apagar o histórico. Falha de banco mantém a adaptação desativada enquanto houver recusa no histórico. O agente não promete que a gravação externa parou. A sala de convidados continua sem adaptação visual até ter prova individual equivalente. A aplicação não deduz identidade do nome ou de metadados do participante.

O cabeçalho adicional da [camada LLM da Tavus](https://docs.tavus.io/sections/conversational-video-interface/pal/llm) precisa ser provisionado de forma privada para a tentativa atual. A prova não vai para logs, arquivos de exemplos ou URLs. Se faltar, pertencer a outra tentativa ou não for validada, a rota não interpreta a pista nem escreve na sessão. A retirada verbal ainda é respeitada pelo histórico recebido. Não usar uma persona com esse cabeçalho em salas paralelas.

## Verificação e limites

- Reproduzir o fluxo de diálogo com `node --test tests/portal/mary-conversation.test.mjs tests/portal/mary-products.test.mjs tests/portal/mary-guide.test.mjs`. A suíte inclui falhas injetadas, consentimento expirado no processamento, recusa, alteração de assunto, saída indevida do modelo e reutilização de contato.
- O teste da rota verifica que os parâmetros da consulta vêm do servidor. Os testes SQL verificam isolamento entre contas, expiração, desligamento, duplicidade e retirada de autorização. Em PostgreSQL temporário, os dois perfis atuais executaram 86 migrações e o perfil legado manteve compatibilidade.
- No Chrome, exercitar comparação, custo, benefícios, agradecimento, compartilhamento, recusa, encerramento e reinício. Acesso local somente em loopback. A simulação não executa a política visual.
- Em 1.000 repetições por cenário após 100 de aquecimento, a lógica local isolada teve p95 de 0,006 ms para explicação de IUL, 0,003 ms para mão levantada e 0,001 ms para parar. Medição de CPU com consentimento simulado. Banco, rede, áudio, geração, imagem e interrupção real não foram medidos. Custo por minuto indisponível, pois não houve chamada.
- Antes de uso real, conferir a publicação do portal, a assinatura da sessão e o formato recebido do Raven em um piloto consentido. A configuração da câmera foi lida de volta na Tavus, mas não houve vídeo nem validação da detecção.

## Atualização do perfil existente

Em 13/12 a leitura da persona privada confirmou as dez consultas de câmera e reconhecimento emocional limitado. O cabeçalho `X-Mary-Visual-Proof` segue ausente. A atualização só dos cabeçalhos foi recusada pela Tavus com HTTP 400 no campo de autenticação do LLM. A chave independente de assinatura foi salva na configuração do serviço sem ativar outra implantação. Não há prova vinculada em tráfego.

1. Usar o CLI Railway vinculado ao serviço correto. Executar `node scripts/configure-mary-perception.mjs --inspect <projeto> <serviço> <ambiente> <persona>`. A saída contém caminhos e estado de verificação. Não criar outra persona. O modo `--perception-only` altera apenas os sinais. Uma atualização parcial pode retornar `verified=false`.
2. Para o [PATCH do perfil](https://docs.tavus.io/api-reference/pals/patch-pal), usar o modo `--apply` com os mesmos quatro identificadores e `--brain-stdin` no fim. Fornecer a credencial vigente diretamente por canal seguro de entrada padrão. Não usar o valor mascarado da leitura, arquivo temporário, argumento, histórico do shell ou chat. O operador precisa de uma fonte autorizada da credencial. Sem ela, manter a adaptação desativada. Uma eventual rotação pelo administrador exige coordenação entre os dois sistemas.
3. O script verifica o hash contra o agente ativo e sua conta no banco de produção antes de alterar a camada LLM. O patch testa o nome, o endereço e o modelo, reapresenta a mesma credencial e aplica a prova vinculada ao comando. Em caso de conflito ou falha de leitura, inspecionar antes de qualquer nova ação. Não sobrepor alterações do editor da Tavus. A alteração com autenticação foi testada com provedor simulado.
4. Validar em ambiente publicado a prova, o consentimento e a retirada sem registrar imagens, credenciais ou cabeçalhos. Se faltar qualquer vínculo, manter respostas pela fala, sem interpretação de gestos.
