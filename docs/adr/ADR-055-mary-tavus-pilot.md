# ADR-055. Piloto interno da Mary no portal

Decisão de 12/12/2026, LIFE-07. Complementa ADR-052. Artigos 2, 3, 5, 6, 7, 9, 10, 13, 14 e 15.

O ensaio ilustrado não testa mídia do provedor. O piloto usa a apresentação autenticada existente do portal. A alternativa de reaproveitar a persona institucional levaria a identidade e as instruções de outro produto para seguros. Reutilizar apenas a réplica de catálogo Anna. A nova persona precisa do próprio cérebro autenticado, sem ferramentas comerciais e sem reutilizar a voz personalizada de terceiros.

O administrador do tenant deve confirmar as finalidades antes de abrir uma sala com dados fictícios. A tentativa tem um comando fixo por autorização, duração máxima de 120 segundos e identidade verificada pelo servidor. A trava de intenção e o recibo de encerramento usam o mesmo comando no navegador e no servidor. Reutilizar os contratos PortalVideoStartEffect e PrivateVideoAccess. Nunca persistir o bilhete de entrada nem anexá-lo à URL. Em repetição de um efeito já criado, permitir apenas o encerramento. Falha de credencial da sala exige compensação. Eventos de fala só selecionam material educativo local. O piloto não habilita convites, emissão, contatos ou tratamento de dados de clientes.

O portal preserva reserva, correlação, histórico e encerramento existentes. Medir latência, interrupção, qualidade e custo apenas após sessão real. Para reverter, bloquear a abertura, manter a configuração de identidade até confirmar o encerramento e depois retirar o piloto. Sem mudança de esquema ou API pública.

## LIFE-08. Reserva interna de uso único

A conta interna não tem assinatura. Uma isenção permanente liberaria todas as salas da organização. A extensão 0083 acrescenta uma autorização operacional privada com prazo, vinculada à conta, agente, persona e chave de idempotência. Somente o operador do banco concede a autorização. A função de serviço valida a admissão de administrador com consentimento, serializa a reserva e usa a função da 0080 com a isenção interna restrita à transação. Remove apenas a linha transitória que ela mesma criou. A reserva original conserva todos os limites de custo, autorização de despacho e contrato de retorno. O consumo da autorização e a reserva são atômicos. Recusa, repetição ou erro não autorizam novo despacho. O encerramento continua exigindo o recibo administrativo da 0046, inclusive com a entrada desabilitada. Reverter bloqueando novas entradas e expirando a autorização ainda não consumida. Nenhuma mudança na API do navegador ou nos contratos de mídia.
