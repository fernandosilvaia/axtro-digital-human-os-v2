# Architecture Decision Records

Accepted decisions for V2. The Constitution has precedence. A change to an accepted decision requires a new superseding ADR rather than silent editing.

| ADR | Decision | Status |
|---|---|---|
| `ADR-001-modular-monorepo.md` | Modular monorepo for the control plane | Accepted |
| `ADR-002-dual-mode-realtime.md` | Dual-mode realtime conversation path | Accepted |
| `ADR-003-livekit-native-room.md` | LiveKit-compatible native room boundary | Accepted with benchmark gate |
| `ADR-004-one-mouth-floor.md` | One Mouth Rule and atomic presenter floor | Accepted |
| `ADR-005-session-state-timeline.md` | Structured session state with append-only timeline | Accepted |
| `ADR-006-perception-evidence.md` | Evidence-based multimodal perception | Accepted |
| `ADR-007-behavior-scene-directors.md` | Deterministic behavior and scene directors | Accepted |
| `ADR-008-axtro-control-plane.md` | Axtro Agent outside the critical media path | Accepted |
| `ADR-009-multitenancy-rls.md` | Tenant isolation with forced RLS and composite references | Accepted |
| `ADR-010-action-runtime-receipts.md` | Governed action runtime and receipts | Accepted |
| `ADR-011-events-workflows.md` | Transactional outbox separated from durable workflows | Accepted |
| `ADR-012-provider-bakeoff.md` | Provider adapters and evidence-based bake-off | Accepted |
| `ADR-013-uuid-vector.md` | Application UUIDv7 and provider-agnostic vector dimensions | Accepted |
| `ADR-014-codex-execution.md` | Codex-first implementation with repository-native gates | Accepted |
| `ADR-015-consent-disclosure.md` | Purpose-specific consent and persistent AI disclosure | Accepted |
| `ADR-016-data-retention-deletion.md` | Purpose-bound retention and verifiable deletion | Accepted |
| `ADR-017-observability-otel.md` | OpenTelemetry-correlated observability | Accepted |
| `ADR-018-deployment-topology.md` | Regional deployment topology and staged promotion | Accepted for M0-M2 |
| `ADR-019-relational-tenancy-and-floor-integrity.md` | Forward-only repair of composite session references and optional session deletion | Accepted |
| `ADR-020-application-ingress-and-egress-baseline.md` | Fail-closed application ingress and adapter egress baseline | Accepted for M0-M1 |
| `ADR-021-cost-ledger-reconciliation.md` | Deterministic append-only cost attribution and reconciliation | Accepted |
| `ADR-022-session-lifecycle-command-boundary.md` | Framework-neutral lifecycle commands, atomic event batches and HTTP idempotency | Accepted |
| `ADR-023-session-actor-mailbox-projection.md` | Session Actor mailbox as a canonical-event projection | Accepted |
| `ADR-024-textual-turn-driver.md` | Canonical textual turn driver with fenced Presenter responses | Accepted |
| `ADR-025-bounded-context-composer.md` | Bounded context composition with provenance and TTL | Accepted |
| `ADR-026-receipt-backed-catalog-lookup.md` | Receipt-backed catalog lookup outside the Fast Lane | Accepted |
| `ADR-027-authoritative-session-timeline-replay.md` | Authoritative session timeline and replay verification | Accepted |
| `ADR-028-bounded-outbox-relay-and-idempotent-timeline-consumer.md` | Bounded outbox relay and idempotent timeline consumer | Accepted |
| `ADR-029-checkpointed-post-call-workflow-fake.md` | Checkpointed post-call workflow fake | Accepted |
| `ADR-030-framework-neutral-operations-console.md` | Framework-neutral read-only operations console | Accepted |
| `ADR-031-knowledge-and-rag-retrieval.md` | Tenant-scoped knowledge retrieval as a pure port over an in-memory store | Accepted |
| `ADR-032-user-session-tenant-mapping.md` | Human user sessions map to tenant context via a signed JWT claim, never a header | Accepted |
- [ADR-033](ADR-033-openrouter-text-generation.md): OpenRouter como primeiro provider real (port de texto do control-plane)
- [ADR-034](ADR-034-tavus-personas-per-agent-video.md): Persona Tavus por agente (voz BR, percepção, interrupção) + config de vídeo tenant-scoped
- [ADR-035](ADR-035-percepcao-emocional-profunda.md): Percepção emocional profunda como capacidade central (emenda o Art. 4 da Constituição)
- [ADR-036](ADR-036-durable-provider-effect-reservations.md): Reservas duráveis, barreira de resultado desconhecido e outbox de cobrança para efeitos pagos
- [ADR-037](ADR-037-cost-event-conversation-unit.md): CostEvent 2.1.0 para a unidade comercial fechada `conversation`
- [ADR-038](ADR-038-portal-channel-runtime-bridge.md): Bridge durável dos canais Portal para sessão, consentimento, floor, cenas e receipts
- [ADR-039](ADR-039-portal-business-action-bridge.md): Bridge de ações de negócio do Portal (agendar reunião via Google Calendar, registrar lead) sob o funil do Art. 7, independente do flag do ADR-038
- [ADR-040](ADR-040-closer-checkout-stripe-connect.md): checkout do cliente final do tenant via Stripe Connect Standard (cobrança direta), quarta ação do `BusinessActionIntent` do ADR-039, catálogo fechado por tenant e reserva durável no padrão do ADR-036. Autonomia da geração do link ainda depende de decisão do dono do produto.
- [ADR-041](ADR-041-business-action-tool-call-funnel.md): funil de tool call da chamada de vídeo ao vivo (roteador cliente por action_kind, resolução de sessão/presenter/geração ao vivo, schema fechado de register_lead/propose_meeting_slots/confirm_meeting_slot), conectando o BusinessActionIntent do ADR-039 e o SceneIntent do ADR-038 a uma tool call real, ainda atrás das mesmas duas flags desligadas.
- [ADR-042](ADR-042-portal-text-preview-recovery-boundary.md): recuperação contract-first de `turn_outcome_recorded`, separação do bundle de aplicação e hard-close obrigatório do preview legado até os gates operacionais.
- [ADR-043](ADR-043-durable-meeting-terminal-notification-outbox.md): outbox PostgreSQL tenant-scoped para notificações terminais, com payload congelado, lease, idempotência do provider, receipts e falha fechada.
- [ADR-044](ADR-044-portal-text-preview-authority-and-rollout-split.md): restaura o core contract-first do preview textual, repara autoridade de admissão de forma forward-only e separa a ativação operacional em M6-06.
- [ADR-045](ADR-045-isolated-public-demo-boundary.md): separa a demonstração pública de autenticação e tenancy, usando fixture sintética e estado curto assinado sem banco, provider ou efeitos reais.

- [ADR-047](ADR-047-browser-call-lifecycle-recovery.md): epochs de chamada no browser, contrato de efeito remoto, recuperação tenant-scoped e completion durante interrupção.

- [ADR-049](ADR-049-closer-quality-and-open-source-experiments.md): laboratorio por receipts, busca hibrida e adapters open source isolados, sem promocao automatica.

- [ADR-050](ADR-050-brain-tool-bridge-and-regulated-closer-envelope.md): ponte de tool calling do cerebro proprio (so o nome vindo da Tavus, resultado de tool como dado rotulado, tool malformada sem travar o tenant), encaixe do contexto no teto de entrada fixado no banco, idioma falado separado, sentinela de compliance e trace sem conteudo.

- [ADR-051](ADR-051-crm-participant-admission-for-billion-closer.md): rascunho (Proposed) de admissão emitida no servidor para usuários do CRM falarem em vídeo com a closer da Billion Leads Pro, com aviso de IA como rótulo permanente e recibo gravado antes do gasto.

- [ADR-052](ADR-052-mary-life-appointments.md) descreve a sala privada da Mary.
- [ADR-053](ADR-053-billion-calendar.md) conecta a Agenda da equipe à preparação do convite.

- [ADR-054](ADR-054-mary-review.md) registra a solicitação direta de revisão na sala privada.

* [ADR-055. Piloto privado da Mary na sala do portal](ADR-055-mary-tavus-pilot.md)
* [ADR-056. Ritmo de conversa da Mary](ADR-056-mary-conversation.md)
* [ADR-057. Piloto da Mary em vídeo com respostas locais](ADR-057-mary-guided-video.md)
* [ADR-058. Mary em reuniões do Google Meet](ADR-058-mary-meet.md)
* [ADR-059. Apresentação assistida e coach do escritório](ADR-059-office-coach.md)

* [060. Sala do Office](ADR-060-office-room.md)

* [ADR-061. Apresentadores do Office](ADR-061-office-presenters.md)

* [ADR-063. Mary na Tavus](ADR-063-mary-native.md)
