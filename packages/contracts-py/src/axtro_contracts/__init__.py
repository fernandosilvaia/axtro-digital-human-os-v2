"""Generated contract type declarations. Do not edit manually."""
from __future__ import annotations

from typing import Any, Literal, TypeAlias, TypedDict

CONTRACT_GENERATOR_VERSION = '1.2.0'

# Source: contracts/schemas/action_intent.schema.json; schema: https://schemas.axtro.ai/v2/action_intent.schema.json; version: 2.0.0.
class ActionIntent(TypedDict):
    schema_version: Literal['2.0.0']
    intent_id: str
    session_id: str
    tenant_id: str
    actor_id: str
    actor_type: Literal['presenter', 'specialist', 'workflow', 'human_operator', 'axtro_agent']
    tool_contract_id: str
    action: str
    arguments_json: str
    purpose: str
    idempotency_key: str
    requested_at: str
    expires_at: str

# Source: contracts/schemas/agent_suggestion.schema.json; schema: https://schemas.axtro.ai/v2/agent_suggestion.schema.json; version: 2.0.0.
class AgentSuggestion(TypedDict):
    schema_version: Literal['2.0.0']
    suggestion_id: str
    session_id: str
    tenant_id: str
    source_agent_type: str
    suggestion_type: Literal['next_question', 'strategy', 'risk', 'handoff', 'scene', 'tool', 'fact_check']
    content: str
    confidence: float
    evidence_refs: list[str]
    priority: int
    created_at: str
    expires_at: str

# Source: contracts/schemas/behavior_directive.schema.json; schema: https://schemas.axtro.ai/v2/behavior_directive.schema.json; version: 2.0.0.
class BehaviorDirective(TypedDict):
    schema_version: Literal['2.0.0']
    directive_id: str
    session_id: str
    tenant_id: str
    target_presenter_id: str
    posture: Literal['neutral', 'listening', 'explaining', 'presenting', 'handoff']
    facial_expression: Literal['neutral_warm', 'attentive', 'light_smile', 'concerned', 'confident', 'none']
    gaze: Literal['camera', 'participant', 'content', 'neutral']
    gesture: Literal['none', 'micro_nod', 'single_nod', 'open_hand', 'settle']
    vocal_style: Literal['neutral', 'warm', 'calm', 'energetic', 'reassuring', 'concise']
    pause_ms: int
    duration_ms: int
    reason: str
    priority: int
    generated_at: str
    expires_at: str

# Source: contracts/schemas/billing_checkout_intent.schema.json; schema: https://schemas.axtro.ai/v2/billing_checkout_intent.schema.json; version: 2.0.0.
class BillingCheckoutIntent(TypedDict):
    schema_version: Literal['2.0.0']
    checkout_intent_id: str
    tenant_id: str
    actor_id: str
    plan_id: Literal['piloto', 'crescimento', 'escala']
    state: Literal['reserved', 'dispatched', 'bound', 'completed', 'expired', 'released', 'unknown', 'conflict']
    stripe_idempotency_key: str
    catalog_fingerprint: str
    provider_request_fingerprint: str | None
    stripe_livemode: bool
    base_price_id: str
    overage_price_id: str
    base_unit_amount_cents: int
    overage_unit_amount_cents: int
    meter_event_name: str
    existing_stripe_customer_id: str | None
    success_url: str
    cancel_url: str
    checkout_expires_at: str
    stripe_checkout_session_id: str | None
    stripe_customer_id: str | None
    stripe_subscription_id: str | None
    provider_dispatched_at: str | None
    session_created_at: str | None
    checkout_completed_at: str | None
    subscription_bound_at: str | None
    expired_at: str | None
    released_at: str | None
    created_at: str
    updated_at: str

# Source: contracts/schemas/catalog_lookup_command.schema.json; schema: https://schemas.axtro.ai/v2/catalog_lookup_command.schema.json; version: 2.0.0.
class CatalogLookupCommand(TypedDict):
    schema_version: Literal['2.0.0']
    question_id: str
    session_id: str
    plan_id: Literal['starter', 'growth']

# Source: contracts/schemas/consent_evidence.schema.json; schema: https://schemas.axtro.ai/v2/consent_evidence.schema.json; version: 2.0.0.
class ConsentEvidence(TypedDict):
    schema_version: Literal['2.0.0']
    consent_id: str
    session_id: str
    tenant_id: str
    subject_ref: str
    consent_type: Literal['essential_processing', 'recording', 'persistent_transcription', 'behavioral_analysis', 'emotion_inference', 'biometric_identity', 'marketing_contact', 'data_retention']
    purpose: str
    status: Literal['granted', 'denied', 'revoked', 'expired']
    method: Literal['spoken', 'click', 'written', 'signed', 'system_import']
    disclosure_version: str
    jurisdiction: str
    evidence_hash: str
    captured_at: str
    expires_at: str | None
    revoked_at: str | None

# Source: contracts/schemas/context_composition.schema.json; schema: https://schemas.axtro.ai/v2/context_composition.schema.json; version: 2.0.0.
class ContextComposition(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    session_id: str
    context_version: int
    max_context_bytes: int
    content_bytes_used: int
    omitted_entry_count: int
    composed_at: str
    expires_at: str | None
    entries: list[dict[str, object]]

# Source: contracts/schemas/conversation_state.schema.json; schema: https://schemas.axtro.ai/v2/conversation_state.schema.json; version: 2.0.0.
class ConversationState(TypedDict):
    schema_version: Literal['2.0.0']
    session_id: str
    tenant_id: str
    turn_index: int
    active_topic: str | None
    language: str
    open_questions: list[str]
    confirmed_facts: list[dict[str, object]]
    repair_state: Literal['none', 'clarifying', 'recovering_interruption', 'recovering_tool_failure', 'recovering_connection']
    incremental_summary: str
    updated_at: str

# Source: contracts/schemas/cost_event.schema.json; schema: https://schemas.axtro.ai/v2/cost_event.schema.json; version: 2.1.0.
class _CostEventRequired(TypedDict):
    schema_version: Literal['2.1.0']
    cost_event_id: str
    tenant_id: str
    session_id: str | None
    provider_id: str
    service: str
    unit_type: Literal['minute', 'second', 'token', 'character', 'megabyte', 'request', 'seat', 'flat', 'conversation']
    quantity: float
    unit_cost_usd: float
    amount_usd: float
    currency: Literal['USD']
    source: Literal['measured', 'provider_reported', 'estimated']
    occurred_at: str

class CostEvent(_CostEventRequired, total=False):
    rate_card_ref: str | None
    rate_card_as_of: str | None
    reconciles_cost_event_id: str | None
    trace_id: str | None
    provider_request_ref: str | None

# Source: contracts/schemas/data_governance_command.schema.json; schema: https://schemas.axtro.ai/v2/data_governance_command.schema.json; version: 2.0.0.
class DataGovernanceCommand(TypedDict):
    schema_version: Literal['2.0.0']
    governance_version: Literal['1.0.0']
    command_id: str
    request_id: str
    tenant_id: str
    command_type: Literal['request_deletion', 'authorize_execution', 'cancel_request']
    scope_type: Literal['tenant', 'data_subject']
    data_subject_id: (str) | (None)
    requested_action: Literal['redact', 'irreversible_delete']
    actor_id: str
    policy_decision_id: (str) | (None)
    approval_ids: list[str]
    policy_version: Literal['1.0.0']
    inventory_version: Literal['1.0.0']
    request_fingerprint: str
    idempotency_key: str
    trace_id: str
    correlation_id: str
    causation_id: (str) | (None)
    issued_at: str
    authorization_expires_at: (str) | (None)
    data_classification: Literal['internal']

# Source: contracts/schemas/data_governance_receipt.schema.json; schema: https://schemas.axtro.ai/v2/data_governance_receipt.schema.json; version: 2.0.0.
class DataGovernanceReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    governance_version: Literal['1.0.0']
    receipt_id: str
    request_id: str
    tenant_id: str
    scope_type: Literal['tenant', 'data_subject']
    outcome: Literal['request_admitted', 'policy_denied', 'approval_recorded', 'execution_authorized', 'inventory_completed', 'legal_hold_blocked', 'redaction_completed', 'irreversible_deletion_completed', 'retry_scheduled', 'effect_unknown', 'verification_completed', 'request_completed', 'request_cancelled', 'request_expired', 'operator_required']
    resulting_state: Literal['requested', 'approval_pending', 'authorized', 'inventorying', 'ready', 'blocked_by_legal_hold', 'executing_redaction', 'executing_irreversible_deletion', 'retry_wait', 'effect_unknown', 'verifying', 'operator_required', 'completed', 'denied', 'expired', 'cancelled']
    work_item_id: (str) | (None)
    surface: (Literal['database', 'object_storage', 'cache', 'embedding_index', 'provider_copy', 'auth_identity', 'vault_secret', 'backup']) | (None)
    action: (Literal['redact', 'irreversible_delete', 'retain_content_free', 'external_delete', 'cache_invalidate', 'crypto_erase', 'backup_expiry_wait']) | (None)
    policy_version: Literal['1.0.0']
    inventory_version: Literal['1.0.0']
    inventory_fingerprint: (str) | (None)
    affected_resource_count: int
    verified_resource_count: int
    retained_exception_count: int
    outcome_code: (Literal['policy_denied', 'legal_hold_active', 'external_retryable', 'external_effect_unknown', 'verification_failed', 'coverage_ambiguous', 'inflight_effect', 'retry_budget_exhausted', 'authority_expired', 'operator_intervention_required', 'cancelled_before_irreversible_effect']) | (None)
    receipt_fingerprint: str
    trace_id: str
    correlation_id: str
    causation_id: (str) | (None)
    recorded_at: str
    data_classification: Literal['internal']

# Source: contracts/schemas/data_governance_status.schema.json; schema: https://schemas.axtro.ai/v2/data_governance_status.schema.json; version: 2.0.0.
class DataGovernanceStatus(TypedDict):
    schema_version: Literal['2.0.0']
    governance_version: Literal['1.0.0']
    request_id: str
    tenant_id: str
    scope_type: Literal['tenant', 'data_subject']
    state: Literal['requested', 'approval_pending', 'authorized', 'inventorying', 'ready', 'blocked_by_legal_hold', 'executing_redaction', 'executing_irreversible_deletion', 'retry_wait', 'effect_unknown', 'verifying', 'operator_required', 'completed', 'denied', 'expired', 'cancelled']
    state_version: int
    active_action: (Literal['redact', 'irreversible_delete', 'retain_content_free', 'external_delete', 'cache_invalidate', 'crypto_erase', 'backup_expiry_wait']) | (None)
    policy_version: Literal['1.0.0']
    inventory_version: Literal['1.0.0']
    inventory_fingerprint: (str) | (None)
    work_item_count: int
    verified_work_item_count: int
    held_work_item_count: int
    retained_exception_count: int
    attempt: int
    next_attempt_at: (str) | (None)
    status_code: (Literal['approval_required', 'authorization_expired', 'policy_denied', 'inventory_incomplete', 'legal_hold_active', 'external_retryable', 'external_effect_unknown', 'verification_failed', 'coverage_ambiguous', 'inflight_effect', 'retry_budget_exhausted', 'operator_intervention_required', 'cancelled_before_irreversible_effect']) | (None)
    trace_id: str
    correlation_id: str
    updated_at: str
    completed_at: (str) | (None)
    data_classification: Literal['internal']

# Source: contracts/schemas/data_governance_work_item.schema.json; schema: https://schemas.axtro.ai/v2/data_governance_work_item.schema.json; version: 2.0.0.
class DataGovernanceWorkItem(TypedDict):
    schema_version: Literal['2.0.0']
    governance_version: Literal['1.0.0']
    work_item_id: str
    request_id: str
    tenant_id: str
    surface: Literal['database', 'object_storage', 'cache', 'embedding_index', 'provider_copy', 'auth_identity', 'vault_secret', 'backup']
    resource_class: Literal['tenant_profile', 'authentication_identity', 'membership', 'configuration', 'contact_profile', 'session_content', 'transcript', 'consent_evidence', 'disclosure_evidence', 'action_evidence', 'workflow_evidence', 'knowledge_content', 'embedding', 'provider_effect', 'billing_evidence', 'audit_evidence', 'notification_payload', 'runtime_evidence', 'object_blob', 'cache_entry', 'provider_copy', 'vault_secret', 'backup_snapshot']
    action: Literal['redact', 'irreversible_delete', 'retain_content_free', 'external_delete', 'cache_invalidate', 'crypto_erase', 'backup_expiry_wait']
    state: Literal['pending', 'held', 'leased', 'applying', 'retry_wait', 'effect_unknown', 'verification_pending', 'verified', 'operator_required', 'retained_exception']
    resource_locator_hmac: (str) | (None)
    resource_count: int
    attempt: int
    max_attempts: int
    lease_fence: (int) | (None)
    lease_token_digest: (str) | (None)
    next_attempt_at: (str) | (None)
    failure_code: (Literal['legal_hold_active', 'external_retryable', 'external_effect_unknown', 'verification_failed', 'coverage_ambiguous', 'inflight_effect', 'lease_expired', 'retry_budget_exhausted', 'authority_expired', 'operator_intervention_required']) | (None)
    verification_digest: (str) | (None)
    retention_exception_code: (Literal['legal_hold', 'billing_statutory', 'tax_statutory', 'security_investigation', 'backup_expiry_pending']) | (None)
    recoverable_until: (str) | (None)
    correlation_id: str
    created_at: str
    updated_at: str
    data_classification: Literal['internal']

# Source: contracts/schemas/data_legal_hold.schema.json; schema: https://schemas.axtro.ai/v2/data_legal_hold.schema.json; version: 2.0.0.
class _DataLegalHoldRecordTypeCommand(TypedDict):
    schema_version: Literal['2.0.0']
    governance_version: Literal['1.0.0']
    record_type: Literal['command']
    operation: Literal['create', 'release', 'expire']
    hold_id: str
    tenant_id: str
    command_id: str
    receipt_id: None
    scope_type: Literal['artifact_set', 'data_subject']
    scope_hmac: str
    artifact_count: int
    purpose_code: Literal['litigation', 'regulatory_inquiry', 'tax_audit', 'billing_dispute', 'contractual_claim', 'security_investigation']
    authority_code: Literal['court_order', 'regulator_request', 'statutory_duty', 'counsel_instruction', 'contractual_preservation']
    authorized_by_actor_id: str
    authorization_id: str
    starts_at: str
    expires_at: str
    outcome: None
    outcome_code: None
    record_fingerprint: str
    trace_id: str
    correlation_id: str
    recorded_at: str
    data_classification: Literal['internal']

class _DataLegalHoldRecordTypeReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    governance_version: Literal['1.0.0']
    record_type: Literal['receipt']
    operation: Literal['create', 'release', 'expire']
    hold_id: str
    tenant_id: str
    command_id: str
    receipt_id: str
    scope_type: Literal['artifact_set', 'data_subject']
    scope_hmac: None
    artifact_count: int
    purpose_code: Literal['litigation', 'regulatory_inquiry', 'tax_audit', 'billing_dispute', 'contractual_claim', 'security_investigation']
    authority_code: Literal['court_order', 'regulator_request', 'statutory_duty', 'counsel_instruction', 'contractual_preservation']
    authorized_by_actor_id: None
    authorization_id: str
    starts_at: str
    expires_at: str
    outcome: Literal['created', 'released', 'expired', 'denied', 'conflict']
    outcome_code: (Literal['authority_invalid', 'scope_invalid', 'already_active', 'already_released', 'not_due', 'policy_denied']) | (None)
    record_fingerprint: str
    trace_id: str
    correlation_id: str
    recorded_at: str
    data_classification: Literal['internal']

DataLegalHold: TypeAlias = _DataLegalHoldRecordTypeCommand | _DataLegalHoldRecordTypeReceipt

# Source: contracts/schemas/deployment_promotion.schema.json; schema: https://schemas.axtro.ai/v2/deployment_promotion.schema.json; version: 2.0.0.
class DeploymentPromotion(TypedDict):
    schema_version: Literal['2.0.0']
    promotion_id: str
    experiment_id: str
    tenant_id: str | None
    component: str
    from_version: str
    to_version: str
    environment: Literal['development', 'staging', 'canary', 'production']
    rollout_percentage: float
    decision: Literal['promote', 'hold', 'rollback', 'reject']
    decision_reasons: list[str]
    rollback_plan: str
    approved_by: str
    promoted_at: str

# Source: contracts/schemas/derived_hypothesis.schema.json; schema: https://schemas.axtro.ai/v2/derived_hypothesis.schema.json; version: 2.0.0.
class DerivedHypothesis(TypedDict):
    schema_version: Literal['2.0.0']
    hypothesis_id: str
    session_id: str
    tenant_id: str
    label: str
    statement: str
    evidence_signal_ids: list[str]
    confidence: float
    status: Literal['candidate', 'active', 'confirmed', 'rejected', 'expired']
    allowed_use: Literal['turn_strategy', 'clarification', 'accessibility', 'quality', 'safety', 'prohibited']
    created_at: str
    expires_at: str

# Source: contracts/schemas/disclosure_record.schema.json; schema: https://schemas.axtro.ai/v2/disclosure_record.schema.json; version: 2.0.0.
class DisclosureRecord(TypedDict):
    schema_version: Literal['2.0.0']
    disclosure_id: str
    session_id: str
    tenant_id: str
    disclosure_type: Literal['ai_identity', 'recording', 'data_use', 'regulated_scope', 'marketing_contact']
    version: str
    content_hash: str
    delivery_channel: Literal['spoken', 'visual', 'chat', 'email', 'signed_document']
    language: str
    delivered_at: str
    acknowledged: bool
    acknowledged_at: str | None

# Source: contracts/schemas/event_delivery_receipt.schema.json; schema: https://schemas.axtro.ai/v2/event_delivery_receipt.schema.json; version: 2.0.0.
class EventDeliveryReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    event_id: str
    aggregate_id: str
    aggregate_version: int
    consumer_name: Literal['session-timeline']
    event_fingerprint: str
    trace_id: str
    correlation_id: str
    status: Literal['published', 'retry_scheduled', 'dead_letter']
    attempt: int
    max_attempts: int
    failure_code: (Literal['consumer_retryable', 'consumer_rejected', 'timeline_conflict', 'timeline_capacity', 'timeline_invalid', 'lease_expired', 'max_attempts_exhausted']) | (None)
    effect_hash: (str) | (None)
    started_at: str
    completed_at: str
    data_classification: Literal['internal']

# Source: contracts/schemas/event_envelope.schema.json; schema: https://schemas.axtro.ai/v2/event_envelope.schema.json; version: 2.0.0.
class EventEnvelope(TypedDict):
    schema_version: Literal['2.0.0']
    event_id: str
    event_type: str
    event_version: int
    aggregate_type: str
    aggregate_id: str
    aggregate_version: int
    tenant_id: str
    session_id: str | None
    producer: str
    trace_id: str
    correlation_id: str
    causation_id: str | None
    data_classification: Literal['public', 'internal', 'confidential', 'restricted']
    payload_json: str
    occurred_at: str

# Source: contracts/schemas/experiment_candidate.schema.json; schema: https://schemas.axtro.ai/v2/experiment_candidate.schema.json; version: 2.0.0.
class ExperimentCandidate(TypedDict):
    schema_version: Literal['2.0.0']
    experiment_id: str
    scope_type: Literal['global', 'tenant', 'role_pack', 'agent']
    tenant_id: str | None
    component: str
    hypothesis: str
    baseline_version: str
    candidate_version: str
    target_metrics: list[str]
    guardrails: list[str]
    status: Literal['draft', 'simulating', 'shadow', 'canary', 'running', 'paused', 'completed', 'rejected']
    created_at: str

# Source: contracts/schemas/fake_provider_journal_entry.schema.json; schema: https://schemas.axtro.ai/v2/fake_provider_journal_entry.schema.json; version: 2.0.0.
class FakeProviderJournalEntry(TypedDict):
    schema_version: Literal['2.0.0']
    port_kind: Literal['channel', 'realtime_model', 'stt', 'tts', 'avatar', 'meeting', 'telephony', 'tool', 'storage']
    operation: Literal['channel.health', 'channel.estimateCost', 'channel.close', 'channel.open', 'channel.closeConnection', 'realtime_model.health', 'realtime_model.estimateCost', 'realtime_model.close', 'realtime_model.openSession', 'realtime_model.closeSession', 'stt.health', 'stt.estimateCost', 'stt.close', 'stt.transcribe', 'tts.health', 'tts.estimateCost', 'tts.close', 'tts.synthesize', 'avatar.health', 'avatar.estimateCost', 'avatar.close', 'avatar.render', 'meeting.health', 'meeting.estimateCost', 'meeting.close', 'meeting.join', 'meeting.leave', 'telephony.health', 'telephony.estimateCost', 'telephony.close', 'telephony.connect', 'telephony.disconnect', 'tool.health', 'tool.estimateCost', 'tool.close', 'storage.health', 'storage.estimateCost', 'storage.close', 'storage.read', 'storage.write']
    invocation: int
    sequence: int
    phase: Literal['started', 'partial', 'completed', 'failed', 'cancelled', 'timed_out']
    simulated_at_ms: int
    failure_code: Literal[None, 'invalid_configuration', 'authentication', 'rate_limited', 'capacity', 'timeout', 'transient_network', 'provider_internal', 'unsupported_capability', 'policy_blocked', 'budget_blocked', 'cancelled', 'unknown']

# Source: contracts/schemas/fake_provider_replay_descriptor.schema.json; schema: https://schemas.axtro.ai/v2/fake_provider_replay_descriptor.schema.json; version: 2.0.0.
class FakeProviderReplayDescriptor(TypedDict):
    schema_version: Literal['2.0.0']
    seed: str
    scenario_hash: str

# Source: contracts/schemas/fake_provider_scenario.schema.json; schema: https://schemas.axtro.ai/v2/fake_provider_scenario.schema.json; version: 2.0.0.
class _FakeProviderScenarioRequired(TypedDict):
    schema_version: Literal['2.0.0']
    seed: str

class FakeProviderScenario(_FakeProviderScenarioRequired, total=False):
    clock_start_ms: int
    plans: list[dict[str, object]]

# Source: contracts/schemas/handoff_packet.schema.json; schema: https://schemas.axtro.ai/v2/handoff_packet.schema.json; version: 2.0.0.
class HandoffPacket(TypedDict):
    schema_version: Literal['2.0.0']
    handoff_id: str
    session_id: str
    tenant_id: str
    from_presenter_id: str
    target_type: Literal['specific_human', 'team_queue', 'specialist_human', 'fallback_queue']
    target_id: str | None
    reason_code: str
    priority: Literal['normal', 'high', 'urgent']
    summary: str
    customer_context_json: str
    role_state_snapshot_json: str
    actions_completed: list[str]
    open_actions: list[str]
    requested_at: str
    expires_at: str

# Source: contracts/schemas/interaction_quality_state.schema.json; schema: https://schemas.axtro.ai/v2/interaction_quality_state.schema.json; version: 2.0.0.
class InteractionQualityState(TypedDict):
    schema_version: Literal['2.0.0']
    session_id: str
    tenant_id: str
    dimensions: list[dict[str, object]]
    aggregate_confidence: float
    updated_at: str

# Source: contracts/schemas/interaction_session_state.schema.json; schema: https://schemas.axtro.ai/v2/interaction_session_state.schema.json; version: 2.0.0.
class InteractionSessionState(TypedDict):
    schema_version: Literal['2.0.0']
    session_id: str
    tenant_id: str
    agent_id: str
    status: Literal['preparing', 'ready', 'active', 'handoff_pending', 'completed', 'failed']
    active_presenter_id: str | None
    channel: dict[str, object]
    state_version: int
    consent_status: Literal['not_required', 'pending', 'granted', 'denied', 'revoked']
    disclosure_status: Literal['pending', 'delivered', 'acknowledged', 'failed']
    capabilities: dict[str, object]
    degradation_level: Literal['none', 'minor', 'major', 'voice_only', 'text_only', 'terminated']
    started_at: str | None
    updated_at: str

# Source: contracts/schemas/knowledge_search_result.schema.json; schema: https://schemas.axtro.ai/v2/knowledge_search_result.schema.json; version: 2.0.0.
class KnowledgeSearchResult(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    matches: list[(Any) & (Any)]

# Source: contracts/schemas/life_guest_admission.schema.json; schema: https://schemas.axtro.ai/v2/life_guest_admission.schema.json; version: 2.0.0.
class LifeGuestAdmission(TypedDict):
    schema_version: Literal['2.0.0']
    invitation_id: str
    tenant_id: str
    agent_id: str
    sponsor_actor_id: str
    disclosure_version: Literal['mary-life-pt-v1']
    disclosure_hash: str
    accepted_at: str

# Source: contracts/schemas/mary_calendar_slot.schema.json; schema: https://schemas.axtro.ai/v2/mary_calendar_slot.schema.json; version: 2.0.0.
class MaryCalendarSlot(TypedDict):
    schema_version: Literal['2.0.0']
    starts_at: str

# Source: contracts/schemas/meeting_terminal_notification_command.schema.json; schema: https://schemas.axtro.ai/v2/meeting_terminal_notification_command.schema.json; version: 2.0.0.
class _MeetingTerminalNotificationCommandPayloadFrozenTrue(TypedDict):
    schema_version: Literal['2.0.0']
    command_id: str
    tenant_id: str
    meeting_session_id: str
    terminal_status: Literal['ended', 'failed']
    template_version: Literal[1]
    provider: Literal['resend']
    provider_idempotency_key: str
    attempt: int
    dispatch_deadline_at: str
    recipient_emails: list[str]
    workspace_name: str
    agent_name: str
    payload_frozen: Literal[True]
    subject: str
    html: str
    payload_fingerprint: str
    data_classification: Literal['restricted']

class _MeetingTerminalNotificationCommandPayloadFrozenFalse(TypedDict):
    schema_version: Literal['2.0.0']
    command_id: str
    tenant_id: str
    meeting_session_id: str
    terminal_status: Literal['ended', 'failed']
    template_version: Literal[1]
    provider: Literal['resend']
    provider_idempotency_key: str
    attempt: int
    dispatch_deadline_at: str
    recipient_emails: list[str]
    workspace_name: str
    agent_name: str
    payload_frozen: Literal[False]
    subject: None
    html: None
    payload_fingerprint: None
    data_classification: Literal['restricted']

MeetingTerminalNotificationCommand: TypeAlias = _MeetingTerminalNotificationCommandPayloadFrozenTrue | _MeetingTerminalNotificationCommandPayloadFrozenFalse

# Source: contracts/schemas/meeting_terminal_notification_delivery_receipt.schema.json; schema: https://schemas.axtro.ai/v2/meeting_terminal_notification_delivery_receipt.schema.json; version: 2.0.0.
class _MeetingTerminalNotificationDeliveryReceiptOutcomeProviderAccepted(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    notification_id: str
    meeting_session_id: str
    attempt: int
    recipient_count: int
    outcome: Literal['provider_accepted']
    failure_code: None
    provider_receipt_digest: str
    observed_at: str
    data_classification: Literal['internal']

class _MeetingTerminalNotificationDeliveryReceiptOutcomeSimulated(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    notification_id: str
    meeting_session_id: str
    attempt: int
    recipient_count: int
    outcome: Literal['simulated']
    failure_code: None
    provider_receipt_digest: str
    observed_at: str
    data_classification: Literal['internal']

class _MeetingTerminalNotificationDeliveryReceiptOutcomeRetryScheduled(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    notification_id: str
    meeting_session_id: str
    attempt: int
    recipient_count: int
    outcome: Literal['retry_scheduled']
    failure_code: Literal['provider_rate_limited', 'provider_unavailable', 'provider_not_configured']
    provider_receipt_digest: None
    observed_at: str
    data_classification: Literal['internal']

class _MeetingTerminalNotificationDeliveryReceiptOutcomeDeadLettered(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    notification_id: str
    meeting_session_id: str
    attempt: int
    recipient_count: int
    outcome: Literal['dead_lettered']
    failure_code: Literal['payload_invalid', 'recipient_invalid', 'recipient_authority_changed', 'provider_rejected', 'idempotency_conflict', 'attempt_budget_exhausted', 'idempotency_window_expired']
    provider_receipt_digest: None
    observed_at: str
    data_classification: Literal['internal']

class _MeetingTerminalNotificationDeliveryReceiptOutcomeAmbiguous(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    notification_id: str
    meeting_session_id: str
    attempt: int
    recipient_count: int
    outcome: Literal['ambiguous']
    failure_code: Literal['provider_timeout', 'transport_unknown', 'provider_receipt_invalid']
    provider_receipt_digest: None
    observed_at: str
    data_classification: Literal['internal']

class _MeetingTerminalNotificationDeliveryReceiptOutcomeLeaseExpired(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    notification_id: str
    meeting_session_id: str
    attempt: int
    recipient_count: int
    outcome: Literal['lease_expired']
    failure_code: Literal['lease_expired']
    provider_receipt_digest: None
    observed_at: str
    data_classification: Literal['internal']

class _MeetingTerminalNotificationDeliveryReceiptOutcomeSuppressed(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    notification_id: str
    meeting_session_id: str
    attempt: int
    recipient_count: Literal[0]
    outcome: Literal['suppressed']
    failure_code: Literal['no_recipients']
    provider_receipt_digest: None
    observed_at: str
    data_classification: Literal['internal']

MeetingTerminalNotificationDeliveryReceipt: TypeAlias = _MeetingTerminalNotificationDeliveryReceiptOutcomeProviderAccepted | _MeetingTerminalNotificationDeliveryReceiptOutcomeSimulated | _MeetingTerminalNotificationDeliveryReceiptOutcomeRetryScheduled | _MeetingTerminalNotificationDeliveryReceiptOutcomeDeadLettered | _MeetingTerminalNotificationDeliveryReceiptOutcomeAmbiguous | _MeetingTerminalNotificationDeliveryReceiptOutcomeLeaseExpired | _MeetingTerminalNotificationDeliveryReceiptOutcomeSuppressed

# Source: contracts/schemas/operator_reconciliation_receipt.schema.json; schema: https://schemas.axtro.ai/v2/operator_reconciliation_receipt.schema.json; version: 2.0.0.
class OperatorReconciliationReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    receipt_id: str
    tenant_id: str
    reservation_id: str
    evidence_fingerprint: str
    operator_ids: list[str]
    outcome: Literal['released_after_reconciliation', 'compensation_confirmed']
    recorded_at: str

# Source: contracts/schemas/perception_signal.schema.json; schema: https://schemas.axtro.ai/v2/perception_signal.schema.json; version: 2.0.0.
class PerceptionSignal(TypedDict):
    schema_version: Literal['2.0.0']
    signal_id: str
    session_id: str
    tenant_id: str
    modality: Literal['audio', 'text', 'video', 'screen', 'interaction', 'technical']
    signal_type: str
    observed_value_json: str
    source: str
    confidence: float
    evidence_ref: str
    occurred_at: str
    expires_at: str
    consent_scope: Literal['essential_processing', 'recording', 'behavioral_analysis', 'emotion_inference', 'biometric_identity', 'technical_quality']
    allowed_use: Literal['turn_taking', 'accessibility', 'quality', 'personalization', 'safety', 'prohibited']

# Source: contracts/schemas/policy_decision.schema.json; schema: https://schemas.axtro.ai/v2/policy_decision.schema.json; version: 2.0.0.
class PolicyDecision(TypedDict):
    schema_version: Literal['2.0.0']
    decision_id: str
    intent_id: str
    tenant_id: str
    outcome: Literal['allow', 'deny', 'require_approval']
    reasons: list[str]
    obligations: list[str]
    policy_version: str
    evaluated_at: str
    expires_at: str

# Source: contracts/schemas/portal_public_demo_action_result.schema.json; schema: https://schemas.axtro.ai/v2/portal_public_demo_action_result.schema.json; version: 2.0.0.
class _PortalPublicDemoActionResultOutcomeApplied(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['applied']
    revision: int
    surface: Literal['overview', 'agent', 'knowledge', 'conversation']
    step: Literal['welcome', 'context', 'conversation', 'handoff']
    commands_remaining: int
    reason_code: None

class _PortalPublicDemoActionResultOutcomeReplayed(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['replayed']
    revision: int
    surface: Literal['overview', 'agent', 'knowledge', 'conversation']
    step: Literal['welcome', 'context', 'conversation', 'handoff']
    commands_remaining: int
    reason_code: Literal['duplicate_command']

class _PortalPublicDemoActionResultOutcomeStale(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['stale']
    revision: int
    surface: Literal['overview', 'agent', 'knowledge', 'conversation']
    step: Literal['welcome', 'context', 'conversation', 'handoff']
    commands_remaining: int
    reason_code: Literal['revision_mismatch']

class _PortalPublicDemoActionResultOutcomeExpired(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['expired']
    revision: None
    surface: None
    step: None
    commands_remaining: None
    reason_code: Literal['state_expired']

class _PortalPublicDemoActionResultOutcomeUnavailable(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['unavailable']
    revision: None
    surface: None
    step: None
    commands_remaining: None
    reason_code: Literal['demo_unavailable']

PortalPublicDemoActionResult: TypeAlias = _PortalPublicDemoActionResultOutcomeApplied | _PortalPublicDemoActionResultOutcomeReplayed | _PortalPublicDemoActionResultOutcomeStale | _PortalPublicDemoActionResultOutcomeExpired | _PortalPublicDemoActionResultOutcomeUnavailable

# Source: contracts/schemas/portal_public_demo_command.schema.json; schema: https://schemas.axtro.ai/v2/portal_public_demo_command.schema.json; version: 2.0.0.
class PortalPublicDemoCommand(TypedDict):
    schema_version: Literal['2.0.0']
    command_id: str
    expected_revision: int
    command: Literal['open_overview', 'inspect_agent', 'inspect_knowledge', 'inspect_conversation', 'advance', 'reset']

# Source: contracts/schemas/portal_public_demo_signed_state_payload.schema.json; schema: https://schemas.axtro.ai/v2/portal_public_demo_signed_state_payload.schema.json; version: 2.0.0.
class PortalPublicDemoSignedStatePayload(TypedDict):
    schema_version: Literal['2.0.0']
    fixture_version: Literal['1.0.0']
    demo_session_id: str
    revision: int
    seen_commands: list[dict[str, object]]
    surface: Literal['overview', 'agent', 'knowledge', 'conversation']
    step: Literal['welcome', 'context', 'conversation', 'handoff']
    issued_at: str
    expires_at: str

# Source: contracts/schemas/portal_text_preview_action_result.schema.json; schema: https://schemas.axtro.ai/v2/portal_text_preview_action_result.schema.json; version: 2.0.0.
class _PortalTextPreviewActionResultOutcomeSuccess(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['success']
    reply: str
    error: None
    stateToken: str
    persistence: Literal['disabled', 'saved', 'not_saved']

class _PortalTextPreviewActionResultOutcomeFailure(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['failure']
    reply: None
    error: str
    stateToken: None
    persistence: Literal['disabled', 'not_saved']

PortalTextPreviewActionResult: TypeAlias = _PortalTextPreviewActionResultOutcomeSuccess | _PortalTextPreviewActionResultOutcomeFailure

# Source: contracts/schemas/portal_text_preview_admission.schema.json; schema: https://schemas.axtro.ai/v2/portal_text_preview_admission.schema.json; version: 2.0.0.
class _PortalTextPreviewAdmissionPersistentTranscriptFalse(TypedDict):
    schema_version: Literal['2.0.0']
    admission_id: str
    tenant_id: str
    actor_id: str
    agent_id: str
    session_id: str
    presenter_id: str
    profile_id: Literal['openrouter_portal_text_essential_v1']
    profile_version: Literal['1.0.0']
    profile_fingerprint: Literal['sha256:5f07f0bb93393c7fcd4412516db48f30fb3095fb31e9352cd2cf849b260a5173']
    provider_configuration_fingerprint: Literal['sha256:70e60ec32d8a29d0f6264a0545e2ea1d215d02fe164d90dadaa63e99e59472de']
    client_session_ref_hash: str
    command_fingerprint: str
    identity_disclosure_id: str
    data_use_disclosure_id: str
    essential_consent_id: str
    privacy_policy_id: str
    jurisdiction: str
    privacy_policy_version: str
    privacy_policy_fingerprint: str
    transcript_consent_id: None
    transcript_id: None
    persistent_transcript: Literal[False]
    status: Literal['issued', 'expired']
    ttl_seconds: Literal[3600]
    issued_at: str
    expires_at: str

class _PortalTextPreviewAdmissionPersistentTranscriptTrue(TypedDict):
    schema_version: Literal['2.0.0']
    admission_id: str
    tenant_id: str
    actor_id: str
    agent_id: str
    session_id: str
    presenter_id: str
    profile_id: Literal['openrouter_portal_text_persisted_v1']
    profile_version: Literal['1.0.0']
    profile_fingerprint: Literal['sha256:5062dd979ac79778052389f27069a16dfa8f33fb175d38181774415b1ff585b8']
    provider_configuration_fingerprint: Literal['sha256:70e60ec32d8a29d0f6264a0545e2ea1d215d02fe164d90dadaa63e99e59472de']
    client_session_ref_hash: str
    command_fingerprint: str
    identity_disclosure_id: str
    data_use_disclosure_id: str
    essential_consent_id: str
    privacy_policy_id: str
    jurisdiction: str
    privacy_policy_version: str
    privacy_policy_fingerprint: str
    transcript_consent_id: str
    transcript_id: str
    persistent_transcript: Literal[True]
    status: Literal['issued', 'expired']
    ttl_seconds: Literal[3600]
    issued_at: str
    expires_at: str

PortalTextPreviewAdmission: TypeAlias = _PortalTextPreviewAdmissionPersistentTranscriptFalse | _PortalTextPreviewAdmissionPersistentTranscriptTrue

# Source: contracts/schemas/portal_text_preview_browser_command.schema.json; schema: https://schemas.axtro.ai/v2/portal_text_preview_browser_command.schema.json; version: 2.0.0.
class PortalTextPreviewBrowserCommand(TypedDict):
    schema_version: Literal['2.0.0']
    agentId: str
    clientConversationId: str
    commandId: str
    userMessage: str
    stateToken: (str) | (None)
    aiIdentityAcknowledged: Literal[True]
    essentialProcessingAccepted: Literal[True]
    persistentTranscript: bool

# Source: contracts/schemas/portal_text_preview_signed_state_payload.schema.json; schema: https://schemas.axtro.ai/v2/portal_text_preview_signed_state_payload.schema.json; version: 2.0.0.
class PortalTextPreviewSignedStatePayload(TypedDict):
    schema_version: Literal['2.0.0']
    admission_id: str
    binding_fingerprint: str
    profile_id: Literal['openrouter_portal_text_essential_v1', 'openrouter_portal_text_persisted_v1']
    profile_version: Literal['1.0.0']
    profile_fingerprint: str
    generation: int
    turns: list[(dict[str, object]) | (dict[str, object])]
    issued_at: str
    expires_at: str

# Source: contracts/schemas/portal_video_start_effect.schema.json; schema: https://schemas.axtro.ai/v2/portal_video_start_effect.schema.json; version: 2.0.0.
class PortalVideoStartEffect(TypedDict):
    schema_version: Literal['2.0.0']
    remoteEffect: Literal['not_started', 'possible', 'committed']

# Source: contracts/schemas/post_call_workflow_command.schema.json; schema: https://schemas.axtro.ai/v2/post_call_workflow_command.schema.json; version: 2.0.0.
class PostCallWorkflowCommand(TypedDict):
    schema_version: Literal['2.0.0']
    command_id: str
    tenant_id: str
    session_id: str
    workflow_type: Literal['post_call_processing']
    workflow_version: Literal['1.0.0']
    aggregate_type: Literal['interaction_session']
    source_event_id: str
    source_event_fingerprint: str
    source_aggregate_version: int
    source_state_hash: str
    trace_id: str
    correlation_id: str
    causation_id: (str) | (None)
    idempotency_key: str
    requested_by: str
    scheduled_at: str
    created_at: str
    data_classification: Literal['internal']

# Source: contracts/schemas/post_call_workflow_result.schema.json; schema: https://schemas.axtro.ai/v2/post_call_workflow_result.schema.json; version: 2.0.0.
class PostCallWorkflowResult(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    session_id: str
    workflow_run_id: str
    command_id: str
    source_event_id: str
    source_event_fingerprint: str
    source_aggregate_version: int
    source_state_hash: str
    trace_id: str
    correlation_id: str
    causation_id: (str) | (None)
    summary: dict[str, object]
    evaluation: dict[str, object]
    follow_up_guard: dict[str, object]
    result_hash: str
    completed_at: str
    data_classification: Literal['restricted']

# Source: contracts/schemas/post_call_workflow_status.schema.json; schema: https://schemas.axtro.ai/v2/post_call_workflow_status.schema.json; version: 2.0.0.
class PostCallWorkflowStatus(TypedDict):
    schema_version: Literal['2.0.0']
    workflow_run_id: str
    command_id: str
    tenant_id: str
    session_id: str
    source_event_id: str
    source_event_fingerprint: str
    source_aggregate_version: int
    source_state_hash: str
    trace_id: str
    correlation_id: str
    causation_id: (str) | (None)
    status: Literal['queued', 'running', 'waiting', 'completed', 'failed', 'cancelled']
    current_step: Literal['generate_summary', 'evaluate', 'record_follow_up_guard', 'finalize']
    state_version: int
    attempts: int
    max_attempts: int
    next_attempt_at: (str) | (None)
    last_error_code: (Literal['activity_retryable', 'lease_expired', 'max_attempts_exhausted', 'invalid_source', 'policy_denied', 'internal_failure']) | (None)
    result_hash: (str) | (None)
    started_at: (str) | (None)
    updated_at: str
    completed_at: (str) | (None)
    cancelled_at: (str) | (None)
    data_classification: Literal['internal']

# Source: contracts/schemas/pre_call_briefing.schema.json; schema: https://schemas.axtro.ai/v2/pre_call_briefing.schema.json; version: 2.0.0.
class PreCallBriefing(TypedDict):
    schema_version: Literal['2.0.0']
    briefing_id: str
    session_id: str
    tenant_id: str
    lead_ref: str | None
    purpose: str
    known_facts: list[dict[str, object]]
    hypotheses: list[str]
    recommended_plan: list[str]
    approved_material_ids: list[str]
    tool_grants: list[str]
    risk_notes: list[str]
    created_at: str
    expires_at: str

# Source: contracts/schemas/private_video_access.schema.json; schema: https://schemas.axtro.ai/v2/private_video_access.schema.json; version: 2.0.0.
class PrivateVideoAccess(TypedDict):
    schema_version: Literal['2.0.0']
    conversationId: str
    url: str
    meetingToken: str

# Source: contracts/schemas/provider_capability.schema.json; schema: https://schemas.axtro.ai/v2/provider_capability.schema.json; version: 2.0.0.
class ProviderCapability(TypedDict):
    schema_version: Literal['2.0.0']
    provider_id: str
    provider_type: Literal['realtime_model', 'stt', 'tts', 'avatar', 'meeting', 'telephony', 'database', 'observability', 'channel', 'tool', 'storage']
    capability: str
    version: str
    supported_regions: list[str]
    languages: list[str]
    max_session_minutes: int
    supports_streaming: bool
    supports_barge_in: bool
    supports_data_residency: bool
    latency_class: Literal['ultra_low', 'low', 'medium', 'batch']
    cost_model_ref: str
    status: Literal['candidate', 'approved', 'fallback', 'deprecated', 'disabled']
    evaluated_at: str

# Source: contracts/schemas/provider_effect_termination_result.schema.json; schema: https://schemas.axtro.ai/v2/provider_effect_termination_result.schema.json; version: 2.0.0.
class ProviderEffectTerminationResult(TypedDict):
    schema_version: Literal['2.0.0']
    outcome: Literal['accepted', 'disabled', 'in_progress', 'retry_after', 'operator_required', 'not_started', 'not_stoppable', 'retryable_failure']

# Source: contracts/schemas/provider_processing_profile.schema.json; schema: https://schemas.axtro.ai/v2/provider_processing_profile.schema.json; version: 2.0.0.
class ProviderProcessingProfile(TypedDict):
    schema_version: Literal['2.0.0']
    profile_id: str
    profile_version: str
    provider_id: str
    channel_kind: Literal['portal_text', 'tavus_video', 'recall_meeting']
    mode: Literal['text', 'video', 'presentation', 'external_meeting']
    recording_mode: Literal['off', 'participant_opt_in', 'automatic']
    persistent_transcript_mode: Literal['off', 'application_opt_in', 'provider_required', 'hard_delete_after_call']
    perception_mode: Literal['off', 'full']
    regional_policy: Literal['eu', 'unset']
    required_consent_purposes: list[Literal['recording', 'persistent_transcription', 'behavioral_analysis', 'visual_analysis']]
    performed_processing_purposes: list[Literal['recording', 'persistent_transcription', 'behavioral_analysis', 'visual_analysis']]
    channel_features: list[Literal['scene_presentation']]
    essential_only_eligible: bool
    reviewed_at: str
    review_ttl_hours: int
    verification_mode: Literal['code_owned', 'provider_readback']
    verification_ttl_hours: int
    sources: list[str]

# Source: contracts/schemas/provider_registry_entry.schema.json; schema: https://schemas.axtro.ai/v2/provider_registry_entry.schema.json; version: 2.0.0.
class ProviderRegistryEntry(TypedDict):
    schema_version: Literal['2.0.0']
    port_kind: Literal['channel', 'realtime_model', 'stt', 'tts', 'avatar', 'meeting', 'telephony', 'tool', 'storage']
    provider_mode: Literal['fake']
    provider_capabilities: list[ProviderCapability]
    default_timeout_ms: int
    supports_cancellation: bool
    health_status: Literal['healthy', 'degraded', 'unavailable', 'unknown']
    circuit_state: Literal['closed', 'open', 'half_open']
    fallback_provider_ids: list[str]

# Source: contracts/schemas/role_pack_manifest.schema.json; schema: https://schemas.axtro.ai/v2/role_pack_manifest.schema.json; version: 2.0.0.
class RolePackManifest(TypedDict):
    schema_version: Literal['2.0.0']
    role_pack_id: str
    name: str
    version: str
    role_type: str
    description: str
    state_schema_ref: str
    allowed_skill_pack_ids: list[str]
    required_disclosures: list[str]
    default_policies: list[str]
    supported_languages: list[str]
    status: Literal['draft', 'active', 'deprecated', 'disabled']
    checksum: str

# Source: contracts/schemas/role_state.schema.json; schema: https://schemas.axtro.ai/v2/role_state.schema.json; version: 2.0.0.
class RoleState(TypedDict):
    schema_version: Literal['2.0.0']
    session_id: str
    tenant_id: str
    role_pack_id: str
    role_pack_version: str
    objective: str
    stage: str
    milestones: list[dict[str, object]]
    missing_fields: list[str]
    next_best_action: dict[str, object]
    updated_at: str

# Source: contracts/schemas/runtime_channel_admission.schema.json; schema: https://schemas.axtro.ai/v2/runtime_channel_admission.schema.json; version: 2.0.0.
class RuntimeChannelAdmission(TypedDict):
    schema_version: Literal['2.0.0']
    admission_id: str
    tenant_id: str
    actor_id: str
    agent_id: str
    session_id: str
    presenter_id: str
    channel_kind: Literal['tavus_video', 'recall_meeting']
    capabilities: list[Literal['recording', 'persistent_transcription', 'behavioral_analysis', 'visual_analysis', 'scene_presentation']]
    command_fingerprint: str
    generation: int
    disclosure_id: str
    essential_consent_id: str
    status: Literal['issued', 'blocked', 'expired']
    issued_at: str
    expires_at: str

# Source: contracts/schemas/runtime_channel_grant.schema.json; schema: https://schemas.axtro.ai/v2/runtime_channel_grant.schema.json; version: 2.0.0.
class RuntimeChannelGrant(TypedDict):
    schema_version: Literal['2.0.0']
    grant_id: str
    admission_id: str
    tenant_id: str
    session_id: str
    command_fingerprint: str
    consumer_kind: Literal['tavus', 'recall', 'scene']
    state: Literal['issued', 'consumed', 'rejected', 'expired']
    generation: int
    issued_at: str
    expires_at: str
    consumed_at: str | None

# Source: contracts/schemas/runtime_configuration.schema.json; schema: https://schemas.axtro.ai/v2/runtime_configuration.schema.json; version: 2.0.0.
class RuntimeConfiguration(TypedDict):
    schema_version: Literal['2.0.0']
    environment: Literal['development', 'test', 'staging', 'canary', 'production']
    service_name: Literal['api', 'realtime-worker', 'axtro-supervisor', 'meeting-bot-worker', 'workflow-worker', 'event-relay']
    provider_mode: Literal['fake']
    secret_broker_handle: str
    port: int
    request_timeout_ms: int
    dev_auth_enabled: bool
    log_level: Literal['debug', 'info', 'warn', 'error']

# Source: contracts/schemas/sales_state.schema.json; schema: https://schemas.axtro.ai/v2/sales_state.schema.json; version: 2.0.0.
class SalesState(TypedDict):
    schema_version: Literal['2.0.0']
    session_id: str
    tenant_id: str
    funnel_stage: Literal['opening', 'discovery', 'qualification', 'solution_fit', 'demonstration', 'objection_handling', 'proposal', 'commitment', 'follow_up', 'closed_won', 'closed_lost']
    methodology: str
    qualification: list[dict[str, object]]
    objections: list[dict[str, object]]
    proposal_status: Literal['not_started', 'drafting', 'presented', 'revising', 'accepted', 'rejected', 'expired']
    conversion_probability: float
    next_step: str | None
    updated_at: str

# Source: contracts/schemas/scene_directive.schema.json; schema: https://schemas.axtro.ai/v2/scene_directive.schema.json; version: 2.0.0.
class SceneDirective(TypedDict):
    schema_version: Literal['2.0.0']
    directive_id: str
    session_id: str
    tenant_id: str
    scene_id: str
    command: Literal['open', 'update', 'focus', 'close']
    bindings_json: str
    requested_by: str
    priority: int
    issued_at: str
    expires_at: str

# Source: contracts/schemas/scene_execution_receipt.schema.json; schema: https://schemas.axtro.ai/v2/scene_execution_receipt.schema.json; version: 2.0.0.
class SceneExecutionReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    receipt_id: str
    tenant_id: str
    session_id: str
    grant_id: str
    scene_id: str
    manifest_id: str
    generation: int
    outcome: Literal['succeeded', 'rejected_stale_generation', 'rejected_policy', 'failed']
    effect_hash: str | None
    recorded_at: str

# Source: contracts/schemas/scene_manifest.schema.json; schema: https://schemas.axtro.ai/v2/scene_manifest.schema.json; version: 2.0.0.
class SceneManifest(TypedDict):
    schema_version: Literal['2.0.0']
    scene_id: str
    tenant_id: str
    name: str
    version: str
    scene_type: Literal['avatar_full', 'avatar_with_slides', 'comparison', 'calculator', 'proposal', 'web_demo', 'handoff', 'error']
    allowed_components: list[str]
    data_bindings: list[dict[str, object]]
    allowed_roles: list[str]
    max_duration_seconds: int
    requires_consent: bool
    checksum: str
    status: Literal['draft', 'active', 'deprecated', 'disabled']

# Source: contracts/schemas/session_health_state.schema.json; schema: https://schemas.axtro.ai/v2/session_health_state.schema.json; version: 2.0.0.
class SessionHealthState(TypedDict):
    schema_version: Literal['2.0.0']
    session_id: str
    tenant_id: str
    overall_status: Literal['healthy', 'degraded', 'critical', 'terminated']
    degradation_level: Literal['none', 'minor', 'major', 'voice_only', 'text_only', 'terminated']
    metrics: dict[str, object]
    provider_statuses: list[dict[str, object]]
    active_incidents: list[str]
    updated_at: str

# Source: contracts/schemas/session_state_snapshot.schema.json; schema: https://schemas.axtro.ai/v2/session_state_snapshot.schema.json; version: 2.0.0.
class SessionStateSnapshot(TypedDict):
    schema_version: Literal['2.0.0']
    snapshot_id: str
    tenant_id: str
    session_id: str
    aggregate_version: int
    state: dict[str, object]
    state_hash: str
    created_at: str

# Source: contracts/schemas/skill_pack_manifest.schema.json; schema: https://schemas.axtro.ai/v2/skill_pack_manifest.schema.json; version: 2.0.0.
class SkillPackManifest(TypedDict):
    schema_version: Literal['2.0.0']
    skill_pack_id: str
    name: str
    version: str
    description: str
    capabilities: list[str]
    tool_contract_ids: list[str]
    input_schema_ref: str
    output_schema_ref: str
    risk_class: Literal['read_public', 'read_tenant', 'read_pii', 'write_low', 'write_high', 'financial', 'irreversible']
    supported_role_types: list[str]
    status: Literal['draft', 'active', 'deprecated', 'disabled']
    checksum: str

# Source: contracts/schemas/specialist_request.schema.json; schema: https://schemas.axtro.ai/v2/specialist_request.schema.json; version: 2.0.0.
class SpecialistRequest(TypedDict):
    schema_version: Literal['2.0.0']
    request_id: str
    session_id: str
    tenant_id: str
    specialist_type: str
    question: str
    context_json: str
    required_output_schema_ref: str
    priority: Literal['low', 'normal', 'high', 'urgent']
    deadline_at: str
    requested_at: str

# Source: contracts/schemas/specialist_result.schema.json; schema: https://schemas.axtro.ai/v2/specialist_result.schema.json; version: 2.0.0.
class SpecialistResult(TypedDict):
    schema_version: Literal['2.0.0']
    result_id: str
    request_id: str
    session_id: str
    tenant_id: str
    status: Literal['completed', 'partial', 'failed', 'expired']
    answer: str
    claims: list[dict[str, object]]
    recommended_actions: list[str]
    completed_at: str
    expires_at: str

# Source: contracts/schemas/tool_contract.schema.json; schema: https://schemas.axtro.ai/v2/tool_contract.schema.json; version: 2.0.0.
class ToolContract(TypedDict):
    schema_version: Literal['2.0.0']
    contract_id: str
    version: str
    tool_name: str
    tenant_scope: Literal['global_catalog', 'tenant_installation', 'session_grant']
    risk_class: Literal['read_public', 'read_tenant', 'read_pii', 'write_low', 'write_high', 'financial', 'irreversible']
    input_schema_ref: str
    output_schema_ref: str
    timeout_ms: int
    idempotency_required: bool
    human_approval: Literal['never', 'policy_based', 'always']
    allowed_actors: list[str]
    data_classification: Literal['public', 'internal', 'confidential', 'restricted']
    side_effects: Literal['none', 'reversible', 'compensatable', 'irreversible']
    status: Literal['draft', 'active', 'deprecated', 'disabled']

# Source: contracts/schemas/tool_execution_receipt.schema.json; schema: https://schemas.axtro.ai/v2/tool_execution_receipt.schema.json; version: 2.0.0.
class ToolExecutionReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    execution_id: str
    intent_id: str
    tenant_id: str
    status: Literal['started', 'succeeded', 'failed', 'pending', 'unknown', 'cancelled']
    provider_id: str
    attempt: int
    result_json: str | None
    error: (dict[str, object]) | (None)
    effect_hash: str | None
    started_at: str
    completed_at: str | None

# Source: contracts/schemas/turn_committed.schema.json; schema: https://schemas.axtro.ai/v2/turn_committed.schema.json; version: 2.0.0.
class TurnCommitted(TypedDict):
    schema_version: Literal['2.0.0']
    speaker_participant_id: str
    speaker_role: Literal['participant', 'presenter']
    transcript_text: str
    generation_id: int | None
    turn_index: int
    active_topic: str | None
    language: str
    open_questions: list[str]
    confirmed_facts: list[dict[str, object]]
    repair_state: Literal['none', 'clarifying', 'recovering_interruption', 'recovering_tool_failure', 'recovering_connection']
    incremental_summary: str

# Source: contracts/schemas/turn_outcome_recorded.schema.json; schema: https://schemas.axtro.ai/v2/turn_outcome_recorded.schema.json; version: 2.0.0.
class _TurnOutcomeRecordedOutcomeSucceeded(TypedDict):
    schema_version: Literal['2.0.0']
    claim_id: str
    generation: int
    outcome: Literal['succeeded']
    reason_code: Literal['generation_succeeded']
    persistence: Literal['disabled', 'persisted']
    resulting_turn_index: int

class _TurnOutcomeRecordedOutcomeFailed(TypedDict):
    schema_version: Literal['2.0.0']
    claim_id: str
    generation: int
    outcome: Literal['failed']
    reason_code: Literal['generation_failed', 'generated_reply_invalid', 'provider_response_uncommitted', 'state_issue_failed', 'session_expired', 'worker_lost']
    persistence: None
    resulting_turn_index: int

TurnOutcomeRecorded: TypeAlias = _TurnOutcomeRecordedOutcomeSucceeded | _TurnOutcomeRecordedOutcomeFailed

# Source: contracts/schemas/turn_submission.schema.json; schema: https://schemas.axtro.ai/v2/turn_submission.schema.json; version: 2.0.0.
class TurnSubmission(TypedDict):
    schema_version: Literal['2.0.0']
    speaker_participant_id: str
    text: str
    language: str
    client_turn_id: str

# Source: contracts/schemas/workflow_command.schema.json; schema: https://schemas.axtro.ai/v2/workflow_command.schema.json; version: 2.0.0.
class WorkflowCommand(TypedDict):
    schema_version: Literal['2.0.0']
    command_id: str
    tenant_id: str
    workflow_type: str
    workflow_version: str
    aggregate_type: str
    aggregate_id: str
    input_json: str
    idempotency_key: str
    requested_by: str
    scheduled_at: str
    created_at: str

# Source: contracts/schemas/workflow_enqueue_receipt.schema.json; schema: https://schemas.axtro.ai/v2/workflow_enqueue_receipt.schema.json; version: 2.0.0.
class WorkflowEnqueueReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    session_id: str
    source_event_id: str
    source_event_fingerprint: str
    command_id: str
    workflow_run_id: str
    command_fingerprint: str
    trace_id: str
    correlation_id: str
    enqueued_at: str
    data_classification: Literal['internal']

# Source: contracts/schemas/workflow_status.schema.json; schema: https://schemas.axtro.ai/v2/workflow_status.schema.json; version: 2.0.0.
class WorkflowStatus(TypedDict):
    schema_version: Literal['2.0.0']
    workflow_run_id: str
    command_id: str
    tenant_id: str
    status: Literal['queued', 'running', 'waiting', 'completed', 'failed', 'cancelled', 'compensating']
    current_step: str
    attempts: int
    last_error: (dict[str, object]) | (None)
    started_at: str | None
    updated_at: str
    completed_at: str | None

# Source: contracts/schemas/workflow_step_receipt.schema.json; schema: https://schemas.axtro.ai/v2/workflow_step_receipt.schema.json; version: 2.0.0.
class WorkflowStepReceipt(TypedDict):
    schema_version: Literal['2.0.0']
    tenant_id: str
    session_id: str
    workflow_run_id: str
    command_id: str
    source_event_id: str
    step: Literal['generate_summary', 'evaluate', 'record_follow_up_guard', 'finalize']
    attempt: int
    outcome: Literal['checkpointed', 'retry_scheduled', 'completed', 'cancelled', 'failed']
    artifact_hash: (str) | (None)
    failure_code: (Literal['activity_retryable', 'lease_expired', 'max_attempts_exhausted', 'invalid_source', 'policy_denied', 'internal_failure']) | (None)
    trace_id: str
    correlation_id: str
    started_at: str
    completed_at: str
    data_classification: Literal['internal']

CONTRACT_METADATA: dict[str, dict[str, str]] = {
  "ActionIntent": {
    "schema_id": "https://schemas.axtro.ai/v2/action_intent.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "d9016a1aa668c7896840ba40a1b4c5f906fba6e5421c0dd964900c4ac758162a",
    "source_schema": "contracts/schemas/action_intent.schema.json"
  },
  "AgentSuggestion": {
    "schema_id": "https://schemas.axtro.ai/v2/agent_suggestion.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "e7a215bd1003b7f9bf2c6f6cea7474986546ece45e7aab5e80f07d65a8abdf33",
    "source_schema": "contracts/schemas/agent_suggestion.schema.json"
  },
  "BehaviorDirective": {
    "schema_id": "https://schemas.axtro.ai/v2/behavior_directive.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "c39247db6b39501972745ca9e0920416751e92bbdeb1c83f7b3445405fe7454c",
    "source_schema": "contracts/schemas/behavior_directive.schema.json"
  },
  "BillingCheckoutIntent": {
    "schema_id": "https://schemas.axtro.ai/v2/billing_checkout_intent.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "6d33517d05dcfdd2371a51f3496f16de81e3d983dc6ba393b50a7a876e0e6c0b",
    "source_schema": "contracts/schemas/billing_checkout_intent.schema.json"
  },
  "CatalogLookupCommand": {
    "schema_id": "https://schemas.axtro.ai/v2/catalog_lookup_command.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "c4a96b99df44cd0cc22f400288f979989500e5c19430371fdedbfff834d0058f",
    "source_schema": "contracts/schemas/catalog_lookup_command.schema.json"
  },
  "ConsentEvidence": {
    "schema_id": "https://schemas.axtro.ai/v2/consent_evidence.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "e32abed9a45aa9a83d90e4e66b114f2d1907ea1968e5076ca93674593ff59c4a",
    "source_schema": "contracts/schemas/consent_evidence.schema.json"
  },
  "ContextComposition": {
    "schema_id": "https://schemas.axtro.ai/v2/context_composition.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "3223132fff19d049280b8a9d96d5e0ceaf28109e201b175c7ac7c02a66b40104",
    "source_schema": "contracts/schemas/context_composition.schema.json"
  },
  "ConversationState": {
    "schema_id": "https://schemas.axtro.ai/v2/conversation_state.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "c71e46f815a16e256efd8088a9a598797e22fe2f31fc4e375e2d2daa32baeeec",
    "source_schema": "contracts/schemas/conversation_state.schema.json"
  },
  "CostEvent": {
    "schema_id": "https://schemas.axtro.ai/v2/cost_event.schema.json",
    "schema_version": "2.1.0",
    "source_hash": "3f8f3dc18a2c6b4f2a910d50059d5cec21549fe58c6f2926a8e4baacf5724858",
    "source_schema": "contracts/schemas/cost_event.schema.json"
  },
  "DataGovernanceCommand": {
    "schema_id": "https://schemas.axtro.ai/v2/data_governance_command.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "a951513ea7912c0ea5f3caa21f23e2e589df59a404bc73bc4b996c0418c7e77a",
    "source_schema": "contracts/schemas/data_governance_command.schema.json"
  },
  "DataGovernanceReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/data_governance_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "c5e8f196fae7abf78e179f9bf2b860f8fc142090a87260ef930cc12a7fe87e49",
    "source_schema": "contracts/schemas/data_governance_receipt.schema.json"
  },
  "DataGovernanceStatus": {
    "schema_id": "https://schemas.axtro.ai/v2/data_governance_status.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "b1b22828931c0aa6dbb7f60adb0c2da9df26a37e20ac3998ba302d5df4dbb3ba",
    "source_schema": "contracts/schemas/data_governance_status.schema.json"
  },
  "DataGovernanceWorkItem": {
    "schema_id": "https://schemas.axtro.ai/v2/data_governance_work_item.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "e12a108f30334253019d78014659898358cd4f8f0938ac1006fd8f7918d8b1e0",
    "source_schema": "contracts/schemas/data_governance_work_item.schema.json"
  },
  "DataLegalHold": {
    "schema_id": "https://schemas.axtro.ai/v2/data_legal_hold.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "682efd3dc042a0e8ba84772d2588a2966382668b76e74d4bd5cf0e418b79f5db",
    "source_schema": "contracts/schemas/data_legal_hold.schema.json"
  },
  "DeploymentPromotion": {
    "schema_id": "https://schemas.axtro.ai/v2/deployment_promotion.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "8d1c3c47a74a1c9780c0a82fa34c8852dc8eff2aa1403a7cf321064f31b7de5f",
    "source_schema": "contracts/schemas/deployment_promotion.schema.json"
  },
  "DerivedHypothesis": {
    "schema_id": "https://schemas.axtro.ai/v2/derived_hypothesis.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "bb6806f1a36a6a462a6f553322c1620bec221955577b1e67173a52d4cbeee736",
    "source_schema": "contracts/schemas/derived_hypothesis.schema.json"
  },
  "DisclosureRecord": {
    "schema_id": "https://schemas.axtro.ai/v2/disclosure_record.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "dd9af87ab35fbb75b8e22e1a410fff482daeb94cede48d9ffa94cf6fbaac6815",
    "source_schema": "contracts/schemas/disclosure_record.schema.json"
  },
  "EventDeliveryReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/event_delivery_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "a700b1fb8877c8bcc7816bf3c8a4911840b210d1e5262897ef32610d5da6c7fa",
    "source_schema": "contracts/schemas/event_delivery_receipt.schema.json"
  },
  "EventEnvelope": {
    "schema_id": "https://schemas.axtro.ai/v2/event_envelope.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "364ea2393c98d7d64a671d0aefe4ca14d5f9dddf129e52fbc0f2babcb00e5e1b",
    "source_schema": "contracts/schemas/event_envelope.schema.json"
  },
  "ExperimentCandidate": {
    "schema_id": "https://schemas.axtro.ai/v2/experiment_candidate.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "cfb4900584410e685deb371923cb51b36d0478e4471a81762478b22ce3c93c6c",
    "source_schema": "contracts/schemas/experiment_candidate.schema.json"
  },
  "FakeProviderJournalEntry": {
    "schema_id": "https://schemas.axtro.ai/v2/fake_provider_journal_entry.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "07b0297e5f2391c0ed491361c49f26a8795ec6294a66e15ebba0ec239eace038",
    "source_schema": "contracts/schemas/fake_provider_journal_entry.schema.json"
  },
  "FakeProviderReplayDescriptor": {
    "schema_id": "https://schemas.axtro.ai/v2/fake_provider_replay_descriptor.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "3aa874bc15651ad66c4a604a62655ed2f887e264f51732201b2f5648c1ddb736",
    "source_schema": "contracts/schemas/fake_provider_replay_descriptor.schema.json"
  },
  "FakeProviderScenario": {
    "schema_id": "https://schemas.axtro.ai/v2/fake_provider_scenario.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "dfd3326a8dc216238e052fe9cad34bf531d9bd69de15df19eda8c311a4dfe9d1",
    "source_schema": "contracts/schemas/fake_provider_scenario.schema.json"
  },
  "HandoffPacket": {
    "schema_id": "https://schemas.axtro.ai/v2/handoff_packet.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "a5a8e2d9fd7ecb627a73505ced67af0212761adda7c95b0e2bcb819d9def2c87",
    "source_schema": "contracts/schemas/handoff_packet.schema.json"
  },
  "InteractionQualityState": {
    "schema_id": "https://schemas.axtro.ai/v2/interaction_quality_state.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "bec182bf9a3abbc82d5d8ce7e986e365c695ffb76f19d9cf84d94a97bc3e642d",
    "source_schema": "contracts/schemas/interaction_quality_state.schema.json"
  },
  "InteractionSessionState": {
    "schema_id": "https://schemas.axtro.ai/v2/interaction_session_state.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "641554550db45bed0f891b726e5b92344d23be5d51308183b136dbb36090bac8",
    "source_schema": "contracts/schemas/interaction_session_state.schema.json"
  },
  "KnowledgeSearchResult": {
    "schema_id": "https://schemas.axtro.ai/v2/knowledge_search_result.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "7531eb95c49c5a900f37daf5c3227cff256892912fe4f9915f4768c705afb57f",
    "source_schema": "contracts/schemas/knowledge_search_result.schema.json"
  },
  "LifeGuestAdmission": {
    "schema_id": "https://schemas.axtro.ai/v2/life_guest_admission.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "8f6db4f40e4d8b91d7a35648524803e0abef86bda268966c4944347b42dc5eb8",
    "source_schema": "contracts/schemas/life_guest_admission.schema.json"
  },
  "MaryCalendarSlot": {
    "schema_id": "https://schemas.axtro.ai/v2/mary_calendar_slot.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "3847d2f69a702e0956cd8711f3d1ba575a1aac21c7a573ae34ee2994c6840974",
    "source_schema": "contracts/schemas/mary_calendar_slot.schema.json"
  },
  "MeetingTerminalNotificationCommand": {
    "schema_id": "https://schemas.axtro.ai/v2/meeting_terminal_notification_command.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "3ac79fb2328de8cb85cfa46cf3323af52d72db7432f8bf726d0e20de091433ce",
    "source_schema": "contracts/schemas/meeting_terminal_notification_command.schema.json"
  },
  "MeetingTerminalNotificationDeliveryReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/meeting_terminal_notification_delivery_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "ee88c29276a3e4ee41322239cbba919e7e774047bed3c4c60e30c9147b2127a3",
    "source_schema": "contracts/schemas/meeting_terminal_notification_delivery_receipt.schema.json"
  },
  "OperatorReconciliationReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/operator_reconciliation_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "067ab4e15b9317440f7d671f5334952935cc4378e5d870e2dcde4ac269b44422",
    "source_schema": "contracts/schemas/operator_reconciliation_receipt.schema.json"
  },
  "PerceptionSignal": {
    "schema_id": "https://schemas.axtro.ai/v2/perception_signal.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "5ab134b0555d344ad7cf48452d517e945839d13f8b2d65e3229728179a1e6a91",
    "source_schema": "contracts/schemas/perception_signal.schema.json"
  },
  "PolicyDecision": {
    "schema_id": "https://schemas.axtro.ai/v2/policy_decision.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "4832dfa5d90d69b7365eade438c32da0c4ef86210415974e425e8e6e38684b3b",
    "source_schema": "contracts/schemas/policy_decision.schema.json"
  },
  "PortalPublicDemoActionResult": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_public_demo_action_result.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "ea9d740772cc44291b7261b5b41b4ae897c65a5d68dc228183c862c559ec14c9",
    "source_schema": "contracts/schemas/portal_public_demo_action_result.schema.json"
  },
  "PortalPublicDemoCommand": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_public_demo_command.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "405be3fdf7dc24ceff498225db4dbadf4ef8aaa4206662c4ec0c8ac3e3bf10f3",
    "source_schema": "contracts/schemas/portal_public_demo_command.schema.json"
  },
  "PortalPublicDemoSignedStatePayload": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_public_demo_signed_state_payload.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "6c65cd32935c26d1762e6362133342b310d7b16e631d944b7b7f2c7f90e69be7",
    "source_schema": "contracts/schemas/portal_public_demo_signed_state_payload.schema.json"
  },
  "PortalTextPreviewActionResult": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_text_preview_action_result.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "dbe118fb8d8c6ad9019d74ab22099116060bcefb1d133b78d490402312532ea3",
    "source_schema": "contracts/schemas/portal_text_preview_action_result.schema.json"
  },
  "PortalTextPreviewAdmission": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_text_preview_admission.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "7991b463bd1fd87ba7a8666e0a24ed5658e0eafcb146969d10fe1967a558d885",
    "source_schema": "contracts/schemas/portal_text_preview_admission.schema.json"
  },
  "PortalTextPreviewBrowserCommand": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_text_preview_browser_command.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "6459fab48dd15e3330ec9beaab2dc0e94e7417109eaaea369d170d095e052cba",
    "source_schema": "contracts/schemas/portal_text_preview_browser_command.schema.json"
  },
  "PortalTextPreviewSignedStatePayload": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_text_preview_signed_state_payload.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "c141a591a5fecd850918c5a1af7d8cdf49322cfd038cb2a1a4f2bb717087617a",
    "source_schema": "contracts/schemas/portal_text_preview_signed_state_payload.schema.json"
  },
  "PortalVideoStartEffect": {
    "schema_id": "https://schemas.axtro.ai/v2/portal_video_start_effect.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "8c82aa10c9cdd53c5f31c64203591a9df3db9a326dbc06f4f353db3168abb8bd",
    "source_schema": "contracts/schemas/portal_video_start_effect.schema.json"
  },
  "PostCallWorkflowCommand": {
    "schema_id": "https://schemas.axtro.ai/v2/post_call_workflow_command.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "0fdffe812b859616318646996c7f95b219e6bc46aeeee4467f3549a35627aff4",
    "source_schema": "contracts/schemas/post_call_workflow_command.schema.json"
  },
  "PostCallWorkflowResult": {
    "schema_id": "https://schemas.axtro.ai/v2/post_call_workflow_result.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "5a3b803ba9c8e0598c0d6fa545cde750b8db38d9841aa92d5179b630b67a0827",
    "source_schema": "contracts/schemas/post_call_workflow_result.schema.json"
  },
  "PostCallWorkflowStatus": {
    "schema_id": "https://schemas.axtro.ai/v2/post_call_workflow_status.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "b44cb08eb0bb6a6c0f50a2034d5f87d801bfc3882fb870e20521f1153e010a65",
    "source_schema": "contracts/schemas/post_call_workflow_status.schema.json"
  },
  "PreCallBriefing": {
    "schema_id": "https://schemas.axtro.ai/v2/pre_call_briefing.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "2f299c4cf2feb46aa07a4f1e2d2865a588ff150cade828112feafc855c2cbe3a",
    "source_schema": "contracts/schemas/pre_call_briefing.schema.json"
  },
  "PrivateVideoAccess": {
    "schema_id": "https://schemas.axtro.ai/v2/private_video_access.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "f0452cbcb96ea116701091df6b6677fbd94385c0aa4a15f7e7196a9d90d19e87",
    "source_schema": "contracts/schemas/private_video_access.schema.json"
  },
  "ProviderCapability": {
    "schema_id": "https://schemas.axtro.ai/v2/provider_capability.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "34b35d929e7f5bfb368350217d510533da5f3072ddae227b6ab166e3c81ac7b7",
    "source_schema": "contracts/schemas/provider_capability.schema.json"
  },
  "ProviderEffectTerminationResult": {
    "schema_id": "https://schemas.axtro.ai/v2/provider_effect_termination_result.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "237787f98aaad567d64b8a7cd74fa86bc5722295418ae964a2cdc21b82e4f816",
    "source_schema": "contracts/schemas/provider_effect_termination_result.schema.json"
  },
  "ProviderProcessingProfile": {
    "schema_id": "https://schemas.axtro.ai/v2/provider_processing_profile.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "51f53cd19191572db66000ee72cb69440a1e7aa6ca0d5d2acbc8ddb1d8566c9b",
    "source_schema": "contracts/schemas/provider_processing_profile.schema.json"
  },
  "ProviderRegistryEntry": {
    "schema_id": "https://schemas.axtro.ai/v2/provider_registry_entry.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "a5df686e2152d90c9a4ec42da7b88492223eb6e5a6c02a14304f3bfe48c9c1ce",
    "source_schema": "contracts/schemas/provider_registry_entry.schema.json"
  },
  "RolePackManifest": {
    "schema_id": "https://schemas.axtro.ai/v2/role_pack_manifest.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "3c547e93a72f6a1110b5b940adb3e7cb3edb6e985b7ff60e2f481b29c1a8ad75",
    "source_schema": "contracts/schemas/role_pack_manifest.schema.json"
  },
  "RoleState": {
    "schema_id": "https://schemas.axtro.ai/v2/role_state.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "67f83b4138742728d88cdef4db3ef851175ae1ebd0ab7a2bfa2181346b3a65ba",
    "source_schema": "contracts/schemas/role_state.schema.json"
  },
  "RuntimeChannelAdmission": {
    "schema_id": "https://schemas.axtro.ai/v2/runtime_channel_admission.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "2d8798f23a9487f65c3ef7d2ed4639a9a70b45d701e47a1fe628762b2918b75c",
    "source_schema": "contracts/schemas/runtime_channel_admission.schema.json"
  },
  "RuntimeChannelGrant": {
    "schema_id": "https://schemas.axtro.ai/v2/runtime_channel_grant.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "ea37079e1707131cee7750b3bd387a08bfc01defd05752409274f660645f2e84",
    "source_schema": "contracts/schemas/runtime_channel_grant.schema.json"
  },
  "RuntimeConfiguration": {
    "schema_id": "https://schemas.axtro.ai/v2/runtime_configuration.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "437a3e0a5dfba4db44d655ae68cb35a88b91d1347b0d332ebfcf12f54a6b6dc8",
    "source_schema": "contracts/schemas/runtime_configuration.schema.json"
  },
  "SalesState": {
    "schema_id": "https://schemas.axtro.ai/v2/sales_state.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "b71dae859adfec31886e9c8bd49740bf1f078481f66e5f52556f42bdb2a6484b",
    "source_schema": "contracts/schemas/sales_state.schema.json"
  },
  "SceneDirective": {
    "schema_id": "https://schemas.axtro.ai/v2/scene_directive.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "afcdef82160e8df27fc4266e44c5c00a159225ec370c3edcacc1525ff8cf57ab",
    "source_schema": "contracts/schemas/scene_directive.schema.json"
  },
  "SceneExecutionReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/scene_execution_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "cfafb1dbee4a1f01666d011ffd4eb01f5d34ba5b4dc1aa13ea244350c20b7425",
    "source_schema": "contracts/schemas/scene_execution_receipt.schema.json"
  },
  "SceneManifest": {
    "schema_id": "https://schemas.axtro.ai/v2/scene_manifest.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "2e63a97ce37600b08695688b938fceab91c740e433ae4cf57dbc2e4c00f13430",
    "source_schema": "contracts/schemas/scene_manifest.schema.json"
  },
  "SessionHealthState": {
    "schema_id": "https://schemas.axtro.ai/v2/session_health_state.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "09db010a88aed2d8308094923ca1acdac9091fcaf1f8b5cb93a363f7ff0f03d5",
    "source_schema": "contracts/schemas/session_health_state.schema.json"
  },
  "SessionStateSnapshot": {
    "schema_id": "https://schemas.axtro.ai/v2/session_state_snapshot.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "cd600b47ca54f45587340db37b0db76ae2a885dfef300261cc9613ead203262a",
    "source_schema": "contracts/schemas/session_state_snapshot.schema.json"
  },
  "SkillPackManifest": {
    "schema_id": "https://schemas.axtro.ai/v2/skill_pack_manifest.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "4a9752f79a812a1152b1da2f6a315afb20e0220d91e42514e7d50bd9ff8af6d7",
    "source_schema": "contracts/schemas/skill_pack_manifest.schema.json"
  },
  "SpecialistRequest": {
    "schema_id": "https://schemas.axtro.ai/v2/specialist_request.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "7747c1c7ba88c2f1d8ceae5160e17616b524a389c2ed3cfb729404394ce6bc95",
    "source_schema": "contracts/schemas/specialist_request.schema.json"
  },
  "SpecialistResult": {
    "schema_id": "https://schemas.axtro.ai/v2/specialist_result.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "6dfaa40675eed45e165301369fc22a4d56d33d146aed5ed88728fbb12ba8441b",
    "source_schema": "contracts/schemas/specialist_result.schema.json"
  },
  "ToolContract": {
    "schema_id": "https://schemas.axtro.ai/v2/tool_contract.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "42d64c9423d35802a78f3c67d5927d2692d6f6c357fd7572e62da1001db65d07",
    "source_schema": "contracts/schemas/tool_contract.schema.json"
  },
  "ToolExecutionReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/tool_execution_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "597cd7829d0e32a52b79826fe93d8a932478af71ff772e9e9280d97b093bc377",
    "source_schema": "contracts/schemas/tool_execution_receipt.schema.json"
  },
  "TurnCommitted": {
    "schema_id": "https://schemas.axtro.ai/v2/turn_committed.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "7f490c188c3b700454ef15aa36503c5e25d9b30d14644a32b962e24653ba4b1d",
    "source_schema": "contracts/schemas/turn_committed.schema.json"
  },
  "TurnOutcomeRecorded": {
    "schema_id": "https://schemas.axtro.ai/v2/turn_outcome_recorded.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "bc489b0b0b8d853a2025278951d482dc1612410cf4c3e83401809c03c9d4f288",
    "source_schema": "contracts/schemas/turn_outcome_recorded.schema.json"
  },
  "TurnSubmission": {
    "schema_id": "https://schemas.axtro.ai/v2/turn_submission.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "42d3f539f3f1c8743e227fbd1d7401d51a9c4e134eb76ea6ef996f88e2806de4",
    "source_schema": "contracts/schemas/turn_submission.schema.json"
  },
  "WorkflowCommand": {
    "schema_id": "https://schemas.axtro.ai/v2/workflow_command.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "a11b261743249b2e3afbccdc4185d504c26cdfd3fc4024c804959beaca53dfe4",
    "source_schema": "contracts/schemas/workflow_command.schema.json"
  },
  "WorkflowEnqueueReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/workflow_enqueue_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "ba8b21575e77cd39cdd760cbeafadb6d99fc5448456520112342eee6e1038b63",
    "source_schema": "contracts/schemas/workflow_enqueue_receipt.schema.json"
  },
  "WorkflowStatus": {
    "schema_id": "https://schemas.axtro.ai/v2/workflow_status.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "290e0011bbed957d83af4d12a5d720721a41077e9965553f5920bc8e2961599f",
    "source_schema": "contracts/schemas/workflow_status.schema.json"
  },
  "WorkflowStepReceipt": {
    "schema_id": "https://schemas.axtro.ai/v2/workflow_step_receipt.schema.json",
    "schema_version": "2.0.0",
    "source_hash": "558c0cf2aea2ca30e1f24a173575f40bed7e0b4b2b04da9c2bf1e6dc5b88f45d",
    "source_schema": "contracts/schemas/workflow_step_receipt.schema.json"
  }
}

__all__ = [
    'CONTRACT_GENERATOR_VERSION',
    'CONTRACT_METADATA',
    'ActionIntent',
    'AgentSuggestion',
    'BehaviorDirective',
    'BillingCheckoutIntent',
    'CatalogLookupCommand',
    'ConsentEvidence',
    'ContextComposition',
    'ConversationState',
    'CostEvent',
    'DataGovernanceCommand',
    'DataGovernanceReceipt',
    'DataGovernanceStatus',
    'DataGovernanceWorkItem',
    'DataLegalHold',
    'DeploymentPromotion',
    'DerivedHypothesis',
    'DisclosureRecord',
    'EventDeliveryReceipt',
    'EventEnvelope',
    'ExperimentCandidate',
    'FakeProviderJournalEntry',
    'FakeProviderReplayDescriptor',
    'FakeProviderScenario',
    'HandoffPacket',
    'InteractionQualityState',
    'InteractionSessionState',
    'KnowledgeSearchResult',
    'LifeGuestAdmission',
    'MaryCalendarSlot',
    'MeetingTerminalNotificationCommand',
    'MeetingTerminalNotificationDeliveryReceipt',
    'OperatorReconciliationReceipt',
    'PerceptionSignal',
    'PolicyDecision',
    'PortalPublicDemoActionResult',
    'PortalPublicDemoCommand',
    'PortalPublicDemoSignedStatePayload',
    'PortalTextPreviewActionResult',
    'PortalTextPreviewAdmission',
    'PortalTextPreviewBrowserCommand',
    'PortalTextPreviewSignedStatePayload',
    'PortalVideoStartEffect',
    'PostCallWorkflowCommand',
    'PostCallWorkflowResult',
    'PostCallWorkflowStatus',
    'PreCallBriefing',
    'PrivateVideoAccess',
    'ProviderCapability',
    'ProviderEffectTerminationResult',
    'ProviderProcessingProfile',
    'ProviderRegistryEntry',
    'RolePackManifest',
    'RoleState',
    'RuntimeChannelAdmission',
    'RuntimeChannelGrant',
    'RuntimeConfiguration',
    'SalesState',
    'SceneDirective',
    'SceneExecutionReceipt',
    'SceneManifest',
    'SessionHealthState',
    'SessionStateSnapshot',
    'SkillPackManifest',
    'SpecialistRequest',
    'SpecialistResult',
    'ToolContract',
    'ToolExecutionReceipt',
    'TurnCommitted',
    'TurnOutcomeRecorded',
    'TurnSubmission',
    'WorkflowCommand',
    'WorkflowEnqueueReceipt',
    'WorkflowStatus',
    'WorkflowStepReceipt',
]
