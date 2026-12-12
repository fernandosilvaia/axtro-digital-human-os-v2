# ADR-053. Preparar o atendimento da Mary pelo Billion CRM

Decisão de 12/12/2026 para LIFE-04. Mantém as fronteiras das ADRs 051 e 052. O CRM é o dono da Agenda. A identidade do operador no CRM não autoriza a criação de uma chamada paga no portal.

A página interna do CRM usa a consulta de calendário já filtrada pelo servidor e valida o item novamente antes de preparar o atendimento. A página do portal aceita somente uma sugestão de horário UTC versionada, sem identificadores, notas, dados do lead ou destino de retorno. Depois do login, o horário segue para uma rota fixa. Tratar a sugestão como entrada não confiável. Ela não comprova agendamento. O administrador da empresa precisa verificar o horário e emitir o convite separadamente. Toda a emissão passa pelos controles e recibos existentes. Nenhuma credencial do visitante volta ao CRM.

Reutilizar a admissão da Bia confundiria a licença do CRM com o atendimento de seguros. Salvar o convite em meeting_url o exporia na sincronização de calendário. A alternativa escolhida evita ambos. O custo é que cancelar ou remarcar requer revogação explícita no portal. Para reverter, retirar os atalhos do CRM antes da rota e manter a revogação na tela Testar.
