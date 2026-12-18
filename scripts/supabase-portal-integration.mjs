import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const database = await import(new URL("../packages/database/dist/index.js", import.meta.url));
const domain = await import(new URL("../packages/domain/dist/index.js", import.meta.url));
const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const supabaseMigrationDirectory = join(repositoryRoot, "database", "supabase-only");
const externalDatabaseUrl = process.env.AXTRO_LOCAL_DATABASE_URL;
const postgresBin = resolvePostgresBin();
const psqlPath = process.env.AXTRO_PSQL_PATH ?? (postgresBin === null ? "psql" : join(postgresBin, "psql"));

const fixture = Object.freeze({
  tenantAlpha: "019f0000-0000-7000-8000-000000000001",
  tenantBeta: "019f0000-0000-7000-8000-000000000002",
  tenantGamma: "019f0000-0000-7000-8000-000000000003",
  tenantDelta: "019f0000-0000-7000-8000-000000000004",
  tenantEpsilon: "019f0000-0000-7000-8000-000000000005",
  tenantZeta: "019f0000-0000-7000-8000-000000000006",
  agentAlpha: "019f0000-0000-7000-8000-000000000101",
  agentBeta: "019f0000-0000-7000-8000-000000000102",
  agentGamma: "019f0000-0000-7000-8000-000000000103",
  agentDelta: "019f0000-0000-7000-8000-000000000104",
  agentEpsilon: "019f0000-0000-7000-8000-000000000105",
  agentZeta: "019f0000-0000-7000-8000-000000000106",
  actorAlpha: "019f0000-0000-7000-8000-000000000201",
  actorBeta: "019f0000-0000-7000-8000-000000000202",
  actorGamma: "019f0000-0000-7000-8000-000000000203",
  actorDelta: "019f0000-0000-7000-8000-000000000204",
  userAlpha: "10000000-0000-4000-8000-000000000001",
  userBeta: "10000000-0000-4000-8000-000000000002",
  userGamma: "10000000-0000-4000-8000-000000000003",
  userDelta: "10000000-0000-4000-8000-000000000004",
  transcriptBase: "019f0000-0000-7000-8000-000000001000",
  providerTranscript: "019f0000-0000-7000-8000-000000001100",
});

function parseCanonicalOutboxInteractionEvent(envelope) {
  const { payload_json: payloadJson, ...event } = envelope;
  return domain.parseInteractionEvent({ ...event, payload: JSON.parse(payloadJson) });
}

function meetingNotificationPayloadFingerprint(recipients, subject, html, idempotencyKey) {
  const canonical = [recipients.join("\n"), subject, html, idempotencyKey]
    .map((value) => `${Array.from(value).length}:${value};`)
    .join("");
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

let cluster;
let temporaryDirectory;
let baseDatabaseUrl;
let testDatabaseName;
let primaryError;
let cleanupStarted = false;

// Perfil que espelha o hospedado: 0058 mais 0060 a 0068, sem a cadeia de governança
// (0059, 0069 a 0073) nem o que depende dela (0075, 0077). Prova que 0074 e 0076
// aplicam sobre o schema real de produção e que o portão atual continua verde.
const hostedProfile = process.env.AXTRO_HARNESS_PROFILE === "hosted-without-governance";
// Ordem real de produção: o hospedado já tem 0060 a 0068 e a 0059 ainda vai entrar, depois
// delas. O harness padrão sempre aplicou a 0059 antes da 0060, então esta ordem não era testada.
const hostedOrder = process.env.AXTRO_HARNESS_PROFILE === "hosted-order";
const HOSTED_PROFILE_SKIPPED_MIGRATIONS = new Set([59, 69, 70, 71, 72, 73, 75, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89]);

// Capabilities que 0074 a 0076 entregam sem publicar e que a 0077 calcula do catálogo.
const SCHEMA_PUBLICATION_CAPABILITIES = Object.freeze([
  "hybridKnowledgeRetrieval",
  "conversationTurnRedactionProjector",
  "aiLedgerTimeoutsBounded",
]);

// O portão de prontidão (route.ts e production-readiness-bootstrap.mjs) exige a
// união abaixo. A lista fica aqui para o harness provar que o schema final a
// publica inteira, e não só as três flags novas.
const READINESS_INTEGRATION_CAPABILITIES = Object.freeze([
  "dataGovernanceCatalogComplete",
  "dataGovernanceCatalogOnboardingRepaired",
  "dataGovernanceWriteFenceRepaired",
  "businessActionCheckoutConnections",
  "businessActionCheckoutProducts",
  "businessActionCheckoutReservations",
  "businessActionCheckoutStripeEventReceipts",
  "videoAssetAssignmentGoverned",
  "aiUsageFinancialEvidenceRepair",
  ...SCHEMA_PUBLICATION_CAPABILITIES,
]);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    const cleanupErrors = cleanupResources();
    if (cleanupErrors.length > 0) console.error(`SUPABASE PORTAL CLEANUP FAILED: ${cleanupErrors.join("; ")}`);
    process.exit(1);
  });
}

try {
  baseDatabaseUrl = await resolveBaseDatabaseUrl();
  testDatabaseName = `axtro_portal_${process.pid}_${Date.now()}`;
  createDatabase(baseDatabaseUrl, psqlPath, testDatabaseName);
  const databaseUrl = databaseUrlFor(baseDatabaseUrl, testDatabaseName);

  // The portal layer was built on the stable portable 0001-0011 contract.
  // Newer portable migrations have their own gate and are intentionally not
  // pulled into this Supabase-only upgrade harness implicitly.
  const portable = database.applyLocalMigrations({ databaseUrl, psqlPath, targetVersion: 11 });
  assert.equal(portable.history.length, 11, "portable migrations 0001-0011 must apply first");
  assertSucceeded(runSql(databaseUrl, authPreludeSql()), "Supabase auth and role prelude");
  assertSucceeded(runSql(databaseUrl, postPortablePreludeSql()), "post-portable grants and deterministic fixtures");
  assertSucceeded(runSql(databaseUrl, vaultPreludeSql()), "Supabase Vault schema stub for local testing");

  const preExpandApplied = applySupabaseMigrations(databaseUrl, 1, 39);
  assert.deepEqual(preExpandApplied, Array.from({ length: 39 }, (_, index) => String(index + 1).padStart(4, "0")));
  assertProductionIntegrityMigrationRollback(databaseUrl);
  const expandApplied = [...preExpandApplied, ...applySupabaseMigrations(databaseUrl, 40, 40)];
  assert.deepEqual(expandApplied, Array.from({ length: 40 }, (_, index) => String(index + 1).padStart(4, "0")));
  assertExpandPhase(databaseUrl);
  const contractApplied = applySupabaseMigrations(databaseUrl, 41, 41);
  assert.deepEqual(contractApplied, ["0041"]);
  assertContractPhase(databaseUrl);
  const ledgerContractApplied = applySupabaseMigrations(databaseUrl, 42, 42);
  assert.deepEqual(ledgerContractApplied, ["0042"]);
  assertLedgerContractPhase(databaseUrl);
  const runtimeBridgeApplied = applySupabaseMigrations(databaseUrl, 43, 43);
  assert.deepEqual(runtimeBridgeApplied, ["0043"]);
  assertRuntimeBridgeContractPhase(databaseUrl);
  const runtimeBridgeIntegrityApplied = applySupabaseMigrations(databaseUrl, 44, 44);
  assert.deepEqual(runtimeBridgeIntegrityApplied, ["0044"]);
  assertRuntimeBridgeIntegrityRepairPhase(databaseUrl);
  const meetingStatusOverloadApplied = applySupabaseMigrations(databaseUrl, 45, 45);
  assert.deepEqual(meetingStatusOverloadApplied, ["0045"]);
  assertMeetingStatusOverloadRepairPhase(databaseUrl);
  const terminationFenceApplied = applySupabaseMigrations(databaseUrl, 46, 46);
  assert.deepEqual(terminationFenceApplied, ["0046"]);
  const appSchemaPrivilegesBefore = appSchemaPrivilegeSnapshot(databaseUrl);
  assert.equal(queryScalar(databaseUrl, "SELECT has_schema_privilege('service_role','app','USAGE');"), "f",
    "the harness must not mask the production service-role app-schema ACL gap before 0047");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_runtime_channel_status_service(
      '${fixture.tenantAlpha}'::app.uuid_v7,'${fixture.agentAlpha}'::app.uuid_v7,'bootstrap_probe','bootstrap_probe'
    );
  `)), "service role cannot invoke an explicitly typed app.uuid_v7 service RPC before the schema/type grant", /permission denied for schema app/);
  const serviceRoleSchemaUsageApplied = applySupabaseMigrations(databaseUrl, 47, 47);
  assert.deepEqual(serviceRoleSchemaUsageApplied, ["0047"]);
  assertServiceRoleAppSchemaUsagePhase(databaseUrl, appSchemaPrivilegesBefore);
  await assertPreV48TavusStageTimestampRegression(databaseUrl);
  const tavusStageTimestampApplied = applySupabaseMigrations(databaseUrl, 48, 48);
  assert.deepEqual(tavusStageTimestampApplied, ["0048"]);
  assertTavusStageSettlementTimestampPhase(databaseUrl);
  await assertTerminationFencePhase(databaseUrl, { expectedSchemaVersion: 48, expectTimestampFence: true });
  assertFailed(runFile(databaseUrl, join(supabaseMigrationDirectory, "0040_production_integrity_hardening.sql")), "non-idempotent 0040 cannot be replayed without a migration receipt gate");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.axtro_supabase_test_migrations;"), "48");
  seedPreV49CanonicalOutboxPayloadShapes(databaseUrl);
  const textPreviewApplied = applySupabaseMigrations(databaseUrl, 49, 49);
  assert.deepEqual(textPreviewApplied, ["0049"]);
  assertPortalTextPreviewCapabilityPhase(databaseUrl);
  assertSchemaLineageCapabilities(databaseUrl, 49, { textPreview: true, terminalNotification: false, businessActions: false });
  const terminalNotificationApplied = applySupabaseMigrations(databaseUrl, 50, 50);
  assert.deepEqual(terminalNotificationApplied, ["0050"]);
  await assertMeetingTerminalNotificationClaimPhase(databaseUrl);
  assertSchemaLineageCapabilities(databaseUrl, 50, { textPreview: true, terminalNotification: true, businessActions: false });
  const businessActionApplied = applySupabaseMigrations(databaseUrl, 51, 51);
  assert.deepEqual(businessActionApplied, ["0051"]);
  assertBusinessActionBridgeContractPhase(databaseUrl);
  const calendarSchedulingApplied = applySupabaseMigrations(databaseUrl, 52, 52);
  assert.deepEqual(calendarSchedulingApplied, ["0052"]);
  assertBusinessActionCalendarSchedulingPhase(databaseUrl);
  const calendarCredentialReadApplied = applySupabaseMigrations(databaseUrl, 53, 53);
  assert.deepEqual(calendarCredentialReadApplied, ["0053"]);
  assertBusinessActionCalendarCredentialReadPhase(databaseUrl);
  const liveCallContextApplied = applySupabaseMigrations(databaseUrl, 54, 54);
  assert.deepEqual(liveCallContextApplied, ["0054"]);
  assertBusinessActionLiveCallContextPhase(databaseUrl);
  // 0055 has no dedicated "phase" assertion function (see assertMigrationCapabilities'
  // comment on why portal_schema_capabilities_service() was deliberately
  // left untouched); its behavior is instead proven as an extension of
  // assertBusinessActionAdmissionAndLeads/assertBusinessActionCalendarScheduling
  // below, the same functions that already exercise every RPC it touches.
  const emailLengthBoundApplied = applySupabaseMigrations(databaseUrl, 55, 55);
  assert.deepEqual(emailLengthBoundApplied, ["0055"]);
  const lineageRepairApplied = applySupabaseMigrations(databaseUrl, 56, 56);
  assert.deepEqual(lineageRepairApplied, ["0056"]);
  assertSchemaLineageCapabilities(databaseUrl, 56, { textPreview: true, terminalNotification: true, businessActions: true });
  const preV57MeetingState = seedPreV57MeetingState(databaseUrl);
  const meetingNotificationOutboxApplied = applySupabaseMigrations(databaseUrl, 57, 57);
  assert.deepEqual(meetingNotificationOutboxApplied, ["0057"]);
  assertPreV57HistoricalTerminalWasNotBackfilled(databaseUrl, preV57MeetingState.historicalSessionId);
  assertPreV57ReservationMismatchIsQuarantined(databaseUrl, preV57MeetingState.mismatch);
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.axtro_supabase_test_migrations;"), "57");
  assertSchemaLineageCapabilities(databaseUrl, 57, { textPreview: true, terminalNotification: false, businessActions: true });
  await assertMeetingTerminalNotificationOutboxPhase(databaseUrl);
  const preV58TextPreview = seedPreV58PortalTextPreviewOrphanReference(databaseUrl);
  assertPortalTextPreviewGenerationPreflightRollback(databaseUrl, preV58TextPreview);
  const v57Capabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();"));
  const textPreviewAuthorityRepairApplied = applySupabaseMigrations(databaseUrl, 58, 58);
  assert.deepEqual(textPreviewAuthorityRepairApplied, ["0058"]);
  assertPortalTextPreviewAuthorityRepairPhase(databaseUrl, v57Capabilities, preV58TextPreview);
  assertSchemaLineageCapabilities(databaseUrl, 58, { textPreview: true, terminalNotification: false, businessActions: true });

  assertMigrationCapabilities(databaseUrl);
  assertLeastPrivilege(databaseUrl);
  assertWorkerHeartbeatLifecycle(databaseUrl);
  assertTranscriptValidation(databaseUrl);
  assertTranscriptTenantBoundaryAndLimit(databaseUrl);
  await assertProviderTranscriptConcurrency(databaseUrl);
  await assertBillingCheckoutContract(databaseUrl);
  await assertBillingCheckoutP1Hardening(databaseUrl);
  assertUsageSummaryLedgerTotals(databaseUrl);
  assertKnowledgeSourceDeletionRetention(databaseUrl);
  await assertReservationContract(databaseUrl);
  await assertAiUsageConcurrencyCap(databaseUrl);
  await assertTavusWebhookCapabilityFencing(databaseUrl);
  assertTavusDeliveryAndStageCapabilities(databaseUrl);
  await assertTavusNoDeliveryBudget(databaseUrl);
  assertProviderReconciliationLease(databaseUrl);
  assertRecallWebhookLeaseFencing(databaseUrl);
  assertProviderCommitPeriodBoundary(databaseUrl);
  assertAiCommitPeriodBoundary(databaseUrl);
  await assertStaleReservedSweepFencing(databaseUrl);
  assertRecallDailyPaidAttemptBudget(databaseUrl);
  assertCostEventSchemaVersion(databaseUrl);
  await assertRuntimeChannelBridge(databaseUrl);
  await assertPortalTextPreviewAdmission(databaseUrl);
  // assertBusinessActionAdmissionAndLeads is `async function` (unlike its
  // sibling assertBusinessActionCalendarScheduling right below, which is
  // synchronous) -- missing this `await` let the harness race ahead into
  // the next assertion before this one's internal awaited steps (including
  // its kill-switch admission/restore sequence) actually finished, since
  // Node only yields back to a caller's own continuation at each `await`
  // point. Found while verifying a kill-switch test fixture fix: reverting
  // that fix on its own produced a confusing, unrelated-looking failure
  // inside assertBusinessActionCalendarScheduling instead of the expected
  // one right here -- exactly the symptom of two assertions running
  // out of order against the same fixture tenant.
  await assertBusinessActionAdmissionAndLeads(databaseUrl);
  assertBusinessActionCalendarScheduling(databaseUrl);
  assertBusinessActionCalendarCredentialRead(databaseUrl);
  assertBusinessActionLiveCallContext(databaseUrl);

  if (!hostedProfile && !hostedOrder) {
    const v58Capabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
      "SELECT public.portal_schema_capabilities_service();"));
    const dataGovernanceApplied = applySupabaseMigrations(databaseUrl, 59, 59);
    assert.deepEqual(dataGovernanceApplied, ["0059"]);
    assertDataGovernanceDispositionPhase(databaseUrl, v58Capabilities);
    assertSchemaLineageCapabilities(databaseUrl, 59, { textPreview: true, terminalNotification: false, businessActions: true });
  }

  const meetingSlotLookupApplied = applySupabaseMigrations(databaseUrl, 60, 60);
  assert.deepEqual(meetingSlotLookupApplied, ["0060"]);
  assertBusinessActionMeetingSlotLookupPhase(databaseUrl);

  const sessionSlotApplied = applySupabaseMigrations(databaseUrl, 61, 61);
  assert.deepEqual(sessionSlotApplied, ["0061"]);
  assertBusinessActionSessionMeetingSlotPhase(databaseUrl);

  const knowledgeDigestApplied = applySupabaseMigrations(databaseUrl, 62, 62);
  assert.deepEqual(knowledgeDigestApplied, ["0062"]);
  assertKnowledgeDigestTruncationPhase(databaseUrl);

  const closerVerticalApplied = applySupabaseMigrations(databaseUrl, 63, 63);
  assert.deepEqual(closerVerticalApplied, ["0063"]);
  assertCloserVerticalPhase(databaseUrl);

  const actorClaimApplied = applySupabaseMigrations(databaseUrl, 64, 64);
  assert.deepEqual(actorClaimApplied, ["0064"]);
  assertActorClaimPhase(databaseUrl);

  const oauthStateApplied = applySupabaseMigrations(databaseUrl, 65, 65);
  assert.deepEqual(oauthStateApplied, ["0065"]);
  assertGoogleCalendarOAuthStatePhase(databaseUrl);

  const spokenLanguagesApplied = applySupabaseMigrations(databaseUrl, 66, 66);
  assert.deepEqual(spokenLanguagesApplied, ["0066"]);
  assertSpokenLanguagesPhase(databaseUrl);

  const unknownSweepApplied = applySupabaseMigrations(databaseUrl, 67, 67);
  assert.deepEqual(unknownSweepApplied, ["0067"]);
  assertAiUsageUnknownSweepPhase(databaseUrl);

  const videoConfigSelfServiceApplied = applySupabaseMigrations(databaseUrl, 68, 68);
  assert.deepEqual(videoConfigSelfServiceApplied, ["0068"]);
  assertAgentVideoConfigSelfServicePhase(databaseUrl);

  if (hostedOrder) {
    const v68Capabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
      "SELECT public.portal_schema_capabilities_service();"));
    assert.equal(v68Capabilities.version, 58, "0060 to 0068 leave the published version at the hosted value");
    const lateGovernanceApplied = applySupabaseMigrations(databaseUrl, 59, 59);
    assert.deepEqual(lateGovernanceApplied, ["0059"]);
    assertDataGovernanceDispositionPhase(databaseUrl, v68Capabilities);
    assertSchemaLineageCapabilities(databaseUrl, 59, { textPreview: true, terminalNotification: false, businessActions: true });
  }

  if (!hostedProfile) {
    const checkoutStripeConnectApplied = applySupabaseMigrations(databaseUrl, 69, 69);
    assert.deepEqual(checkoutStripeConnectApplied, ["0069"]);
    assertBusinessActionCheckoutStripeConnectPhase(databaseUrl);

    const catalogRepairApplied = applySupabaseMigrations(databaseUrl, 70, 70);
    assert.deepEqual(catalogRepairApplied, ["0070"]);
    assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_catalog_complete();"), "t");
    const fenceRepairApplied = applySupabaseMigrations(databaseUrl, 71, 71);
    assert.deepEqual(fenceRepairApplied, ["0071"]);
    assertDataGovernanceFenceRepairPhase(databaseUrl);
    // v59 structural and privilege checks remain at their historical phase.
    // End-to-end flows run at v71 to cover the six onboarded tables and their
    // installed write fences, including real calendar and checkout reservations.
    assertDataSubjectGovernanceRedaction(databaseUrl);
    assertTenantGovernanceDeletion(databaseUrl);
    assertDataGovernanceActiveRequestCancelLifecycle(databaseUrl);
    const videoAssetGovernanceApplied = applySupabaseMigrations(databaseUrl, 72, 72);
    assert.deepEqual(videoAssetGovernanceApplied, ["0072"]);
    await assertVideoAssetAssignmentGovernancePhase(databaseUrl);
    const financialHistoricalFixture = seedHistoricalAiTimeoutReceipt(databaseUrl);
    const inheritedFinancialCapabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
      "SELECT public.portal_schema_capabilities_service();"));
    const financialRepairApplied = applySupabaseMigrations(databaseUrl, 73, 73);
    assert.deepEqual(financialRepairApplied, ["0073"]);
    assertAiUsageFinancialEvidenceRepairPhase(databaseUrl, financialHistoricalFixture, inheritedFinancialCapabilities);
  }
  assert.deepEqual(applySupabaseMigrations(databaseUrl, 74, 74), ["0074"]);
  await assertHybridKnowledgePhase(databaseUrl);
  if (!hostedProfile) {
    const turnMigration = readFileSync(join(supabaseMigrationDirectory,"0075_conversation_turn_redaction_projector.sql"),"utf8");
    const turnShapePreflight = turnMigration.slice(turnMigration.indexOf("do $known_turn_shape$"),turnMigration.indexOf("$known_turn_shape$;")+"$known_turn_shape$;".length);
    assertFailed(runSql(databaseUrl,`BEGIN; ALTER TABLE public.conversation_turns ADD COLUMN unexpected_preexisting_content text; ${turnShapePreflight} COMMIT;`),"v75 refuses to enroll preexisting shape drift",/known conversation turn shape required/);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 75, 75), ["0075"]);
    assertConversationTurnRedactionPhase(databaseUrl);
  }
  assert.equal(
    queryScalar(databaseUrl, `
      SELECT count(*)
      FROM (VALUES
        ('public.portal_begin_ai_usage_reservation_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,integer,integer,numeric)'::regprocedure),
        ('public.portal_mark_ai_usage_in_flight_service(app.uuid_v7)'::regprocedure),
        ('public.portal_commit_ai_usage_service(app.uuid_v7,integer,integer,numeric)'::regprocedure)
      ) AS expected(oid)
      JOIN pg_proc p ON p.oid=expected.oid
      WHERE coalesce(p.proconfig,'{}'::text[])
        @> ARRAY['lock_timeout=2s','statement_timeout=15s'];
    `),
    // Sem a 0073 (perfil do hospedado) o commit ainda tem o SET da 0049.
    hostedProfile ? "1" : "0",
    "the timeout loss that v76 repairs (begin and mark always, commit when 0073 ran)",
  );
  assert.deepEqual(applySupabaseMigrations(databaseUrl, 76, 76), ["0076"]);
  assertAiLedgerTimeoutsSurviveLaterRedefinitions(databaseUrl);
  if (!hostedProfile) {
    const capabilitiesBefore077 = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
    assert.equal(capabilitiesBefore077.version, 73, "0074 to 0076 do not move the published schema version");
    for (const name of SCHEMA_PUBLICATION_CAPABILITIES) {
      assert.equal(capabilitiesBefore077[name], undefined, `${name} is invisible to the readiness gate before 0077`);
    }
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 77, 77), ["0077"]);
    assertSchemaCapabilityPublicationPhase(databaseUrl);
    const capabilitiesBefore078 = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
    assert.equal(capabilitiesBefore078.businessActionGrants, false,
      "0069 removed the four-argument overload that the 0056 businessActionGrants proof still names");
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 78, 78), ["0078"]);
    assertBusinessActionGrantsCapabilityRepairPhase(databaseUrl);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 79, 79), ["0079"]);
    assertBillionCloserAdmissionsPhase(databaseUrl);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 80, 80), ["0080"]);
    assertBillingExemptionPhase(databaseUrl);
    // Rehearse the authorized production subset without invitations or usage review.
    // The fixture rolls this entire rehearsal back before the contiguous migration checks.
    if (hostedOrder) {
      const subset = supabaseMigrationInventory().filter((name) => /^(0083|0084|0086|0087|0088)_/.test(name));
      assert.equal(subset.length, 5);
      const ddl = subset.map((file) => readFileSync(join(supabaseMigrationDirectory, file), "utf8")
        .replace(/^begin;$/m, "").replace(/commit;\s*$/i, "")).join("\n");
      const fixture = readFileSync(join(repositoryRoot, "tests", "portal", "mary-pilot.sql"), "utf8")
        .split("-- 0085.")[0].replace(/^begin;$/m, "");
      assert.ok(fixture.includes("T8605") && !/^(begin|commit|rollback);$/im.test(ddl + "\n" + fixture));
      assertSucceeded(runSql(databaseUrl, `begin;\n${ddl}\n${fixture}\nrollback;`),
        "Mary private pilot on 0080 + 0083 + 0084 + 0086 + 0087 + 0088");
    }
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 81, 81), ["0081"]);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 82, 82), ["0082"]);
    assertSucceeded(runFile(databaseUrl, join(repositoryRoot, "tests", "portal", "mary-invitations.sql")),
      "Mary one-time appointment, disclosure, channel receipt, isolation and stop");
    await assertMaryInvitationRace(databaseUrl);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 83, 83), ["0083"]);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 84, 84), ["0084"]);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 85, 85), ["0085"]);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 86, 86), ["0086"]);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 87, 87), ["0087"]);
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 88, 88), ["0088"]);
    assertSucceeded(runFile(databaseUrl, join(repositoryRoot, "tests", "portal", "mary-pilot.sql")),
      "Mary private pilot, admission, billing isolation and replay");
    assert.deepEqual(applySupabaseMigrations(databaseUrl, 89, 89), ["0089"]);
  } else {
    // Opção C do plano de integração: 0074 e 0076 sobre o schema hospedado (0058 mais 0060 a 0068,
    // sem a cadeia de governança) não mudam a versão publicada, então o portão atual segue verde.
    const hostedGate = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
    assert.equal(hostedGate.version, 58, "0074 and 0076 leave the published schema version at the hosted value");
    assert.equal(hostedGate.portalTextPreviewAuthorityRepair, true);
    assert.equal(hostedGate.hybridKnowledgeRetrieval, undefined, "no capability promotion without 0077");
  }
  assertMigrationReceiptLineage(databaseUrl, hostedProfile ? HOSTED_PROFILE_SKIPPED_MIGRATIONS : new Set());

  console.log(hostedOrder
    ? "SUPABASE PORTAL INTEGRATION PASSED (hosted-order profile): 0059 applied after 0060-0068, then 0069-0089, same final contract"
    : hostedProfile
    ? "SUPABASE PORTAL INTEGRATION PASSED (hosted-without-governance profile): 0001-0058, 0060-0068, 0074 and 0076 over the hosted schema, published version unchanged"
    : "SUPABASE PORTAL INTEGRATION PASSED: migrations 0001-0089 in contiguous order, immutable checksums, grants, RLS, transcripts, reservations, data governance and readiness capability");
} catch (error) {
  primaryError = error;
  throw error;
} finally {
  const cleanupErrors = cleanupResources();
  if (cleanupErrors.length > 0) {
    console.error(`SUPABASE PORTAL CLEANUP FAILED: ${cleanupErrors.join("; ")}`);
    if (primaryError === undefined) throw new Error("Supabase portal integration cleanup failed");
  }
}

function applySupabaseMigrations(databaseUrl, firstVersion, lastVersion) {
  const migrations = supabaseMigrationInventory();
  const applied = [];
  for (const migration of migrations) {
    const numericVersion = Number(migration.slice(0, 4));
    if (numericVersion < firstVersion || numericVersion > lastVersion) continue;
    const result = runFile(databaseUrl, join(supabaseMigrationDirectory, migration));
    assertSucceeded(result, `Supabase-only migration ${migration}`);
    const version = migration.slice(0, 4);
    const checksum = migrationChecksum(migration);
    assertSucceeded(runSql(databaseUrl, `INSERT INTO public.axtro_supabase_test_migrations (version, filename, checksum_sha256) VALUES (${Number(version)}, '${sqlLiteral(migration)}', '${checksum}');`), `migration test receipt ${migration}`);
    applied.push(version);
  }
  return applied;
}

function assertConversationTurnRedactionPhase(databaseUrl) {
  const id = (n) => `019f0000-0075-7000-8000-${String(n).padStart(12,"0")}`;
  const tenant = fixture.tenantAlpha;
  const session = id(1), participant = id(2), turn = id(3), otherTurn = id(4), subject = id(5);
  const request = id(6), item = id(7), approval = id(8), worker = id(9), lease = id(10);
  const row = () => queryJson(databaseUrl, `SELECT to_jsonb(t) FROM public.conversation_turns t WHERE tenant_id='${tenant}' AND id='${turn}';`);
  const stripped = (value) => { const {transcript_text: _text, transcript_ciphertext: _cipher, ...rest} = value; return rest; };
  const service = (sql) => queryJson(databaseUrl, asRoleSql("service_role",null,sql));
  assert.equal(queryScalar(databaseUrl,"SELECT app.data_governance_catalog_complete();"),"t");
  assert.equal(service("SELECT public.portal_schema_capabilities_service();").dataGovernanceCanonicalContractsReady,false);
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.sessions(tenant_id,id,agent_id,role_pack_id,role_pack_version,channel_type,status)
    VALUES('${tenant}','${session}','${fixture.agentAlpha}','sales_closer','1.0.0','native_room','completed');
    INSERT INTO public.session_participants(tenant_id,id,session_id,participant_type)
    VALUES('${tenant}','${participant}','${session}','customer');
    INSERT INTO public.conversation_turns(tenant_id,id,session_id,participant_id,turn_index,role,transcript_text,transcript_ciphertext,language,started_at,ended_at,interrupted)
    VALUES('${tenant}','${turn}','${session}','${participant}',0,'participant','synthetic redaction fixture',decode('aabb','hex'),'pt',now()-interval '10 seconds',now(),true),
      ('${tenant}','${otherTurn}','${session}','${participant}',1,'presenter','synthetic untouched fixture',null,'en',now(),null,false);
  `),"v75 synthetic turn fixtures");
  const original = row();
  for (const mutation of ["transcript_text=null,transcript_ciphertext=null", "role='system'", "language='es'", "interrupted=false", "created_at=now()", "started_at=now()", `id='${id(99)}'`]) {
    assertFailed(runSql(databaseUrl, `UPDATE public.conversation_turns SET ${mutation} WHERE tenant_id='${tenant}' AND id='${turn}';`),"ordinary turn mutation denied",/append-only|projection|authority|relocation/);
  }
  assertFailed(runSql(databaseUrl, `DELETE FROM public.conversation_turns WHERE tenant_id='${tenant}' AND id='${turn}';`),"ordinary turn deletion denied",/append-only/);
  assertFailed(runSql(databaseUrl,asRoleSql("service_role",null,`UPDATE public.conversation_turns SET transcript_text=null WHERE tenant_id='${tenant}' AND id='${turn}';`)),"service has no direct turn mutation authority",/permission denied/);
  const linked = service(`SELECT public.portal_register_data_governance_subject_link_service('${tenant}','${subject}','hmac-sha256:${"7".repeat(64)}','db_conversation_turns',null,'${turn}');`);
  const locator = linked.resourceLocatorHmac;
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.data_governance_requests(tenant_id,id,scope,subject_id,requested_action,purpose_code,state,policy_version,policy_fingerprint,inventory_version,inventory_fingerprint,command_fingerprint,write_epoch,authorized_at,authorization_expires_at,authorized_approval_ids,inventory_completed_at,inventory_item_count,inventory_resource_count)
    SELECT '${tenant}','${request}','data_subject','${subject}','redact','data_subject_request','ready','1.0.0','${"a".repeat(64)}','1.0.0',app.data_governance_catalog_fingerprint(),'${"b".repeat(64)}',data_write_epoch,now(),now()+interval '1 hour',ARRAY['${approval}'::app.uuid_v7],now(),1,1 FROM public.tenants WHERE id='${tenant}';
    INSERT INTO public.data_governance_policy_decisions(tenant_id,id,request_id,decision,reason_code,policy_version,policy_fingerprint,command_fingerprint,authorization_expires_at)
    SELECT tenant_id,'${id(11)}',id,'allow','policy_allowed',policy_version,policy_fingerprint,command_fingerprint,authorization_expires_at FROM public.data_governance_requests WHERE id='${request}';
    INSERT INTO public.data_governance_approvals(tenant_id,id,request_id,actor_user_id,actor_id,actor_fingerprint,decision,command_fingerprint)
    VALUES('${tenant}','${approval}','${request}','${fixture.userAlpha}','${fixture.actorAlpha}','hmac-sha256:${"c".repeat(64)}','approve','${"b".repeat(64)}');
    INSERT INTO public.data_governance_work_items(tenant_id,id,request_id,subject_id,resource_code,resource_locator_hmac,database_row_id,action,state)
    VALUES('${tenant}','${item}','${request}','${subject}','db_conversation_turns','${locator}','${turn}','redact','pending');
  `),"seed durable synthetic authorized governance records for actual lease/apply/verify RPCs");
  const leased = service(`SELECT public.portal_lease_data_governance_work_items_service('${tenant}','${request}','${worker}','${lease}',1,60);`)[0];
  assert.equal(leased.resourceCode,"db_conversation_turns");
  const applySql = (leaseArg = `'${lease}'`, fenceArg = String(leased.fencingToken), tenantArg = tenant, itemArg = item) =>
    `SELECT public.portal_apply_data_governance_database_item_service('${tenantArg}','${request}','${itemArg}',${leaseArg},${fenceArg});`;
  for (const [token, fence] of [["null",String(leased.fencingToken)],[`'${lease}'`,"null"],["null","null"],[`'${id(12)}'`,String(leased.fencingToken)],[`'${lease}'`,String(leased.fencingToken+1)]]) {
    assertFailed(runSql(databaseUrl,asRoleSql("service_role",null,applySql(token,fence))),"apply requires exact nonnull lease and fence",/valid work item lease/);
  }
  assertFailed(runSql(databaseUrl,asRoleSql("service_role",null,applySql(undefined,undefined,fixture.tenantBeta))),"cross tenant apply denied",/request is not executing/);
  assertFailed(runSql(databaseUrl,asRoleSql("service_role",null,applySql(undefined,undefined,tenant,id(13)))),"wrong item denied",/valid work item lease/);
  const heldKey = queryJson(databaseUrl,"SELECT jsonb_build_object('id',key_id,'fingerprint',key_fingerprint) FROM app.data_legal_hold_authority_keys WHERE authority_code='counsel_instruction' AND active LIMIT 1;");
  const holdSeed = `INSERT INTO public.data_legal_holds(tenant_id,id,purpose_code,authority_code,authorization_id,authorization_fingerprint,authority_key_id,authority_key_fingerprint,issuer_actor_fingerprint,state,expires_at)
    VALUES('${tenant}','${id(14)}','litigation','counsel_instruction','${id(15)}','${"d".repeat(64)}','${heldKey.id}','${heldKey.fingerprint}','${"e".repeat(64)}','active',now()+interval '1 hour');
    INSERT INTO public.data_legal_hold_scope_items(tenant_id,hold_id,id,resource_code,subject_id,resource_locator_hmac) VALUES('${tenant}','${id(14)}','${id(16)}','db_conversation_turns','${subject}','${locator}');`;
  assertSucceeded(runSql(databaseUrl,`BEGIN; ${holdSeed} DO $test$ DECLARE result jsonb; BEGIN result:=public.portal_apply_data_governance_database_item_service('${tenant}','${request}','${item}','${lease}',${leased.fencingToken}); IF result->>'state'<>'held' THEN RAISE EXCEPTION 'hold ignored'; END IF; END $test$; ROLLBACK;`),"matching hold prevents projector effect");
  const applying = `UPDATE public.data_governance_work_items SET state='applying' WHERE id='${item}';`;
  for (const mutation of ["role='system'", "language='es'", "interrupted=false", "created_at=created_at+interval '1 second'", "started_at=started_at+interval '1 second'", "ended_at=ended_at+interval '1 second'", "turn_index=3", `participant_id='${id(99)}'`, `session_id='${id(99)}'`, "transcript_text='restored'"]) {
    const content = mutation.startsWith("transcript_text=") ? "transcript_ciphertext=null" : "transcript_text=null,transcript_ciphertext=null";
    assertFailed(runSql(databaseUrl,`BEGIN; ${applying} UPDATE public.conversation_turns SET ${content},${mutation} WHERE tenant_id='${tenant}' AND id='${turn}'; COMMIT;`),"even leased worker cannot alter other columns or restore text",/projection/);
  }
  for (const corrupt of ["lease_expires_at=now()-interval '1 second'", "fencing_token=0", `database_row_id='${otherTurn}'`, "resource_code='db_conversation_transcripts'"]) {
    assertFailed(runSql(databaseUrl,`BEGIN; ${applying} UPDATE public.data_governance_work_items SET ${corrupt} WHERE id='${item}'; UPDATE public.conversation_turns SET transcript_text=null,transcript_ciphertext=null WHERE tenant_id='${tenant}' AND id='${turn}'; COMMIT;`),"stale or wrong target authority denied",/authority|fenced/);
  }
  assertFailed(runSql(databaseUrl,`BEGIN; UPDATE public.tenants SET data_write_epoch=data_write_epoch+1 WHERE id='${tenant}'; ${asRoleSql("service_role",null,applySql()).replace(/^BEGIN;|COMMIT;$/g,"")} COMMIT;`),"stale tenant generation denied",/write fence is stale/);
  assertFailed(runSql(databaseUrl,`BEGIN; UPDATE public.data_governance_resource_catalog SET projection_version='conversation-turn-redaction@2' WHERE resource_code='db_conversation_turns'; ${applySql()} COMMIT;`),"projection version drift denied",/catalog drift/);
  assertFailed(runSql(databaseUrl,`BEGIN; UPDATE public.data_governance_resource_catalog SET legal_hold_applicable=false WHERE resource_code='db_conversation_turns'; ${applySql()} COMMIT;`),"catalog fingerprint drift denied despite complete shape",/catalog drift/);
  assertSucceeded(runSql(databaseUrl,`BEGIN; ALTER TABLE public.conversation_turns ADD COLUMN unexpected_content text; DO $test$ BEGIN IF app.data_governance_catalog_complete() THEN RAISE EXCEPTION 'shape drift accepted'; END IF; END $test$; ROLLBACK;`),"live turn shape drift closes catalog");
  assertFailed(runSql(databaseUrl,`BEGIN; SET LOCAL app.data_governance_disposition='true'; UPDATE public.conversation_turns SET transcript_text=null,transcript_ciphertext=null WHERE id='${turn}'; COMMIT;`),"GUC alone never grants projection authority",/authority|fenced/);
  assertFailed(runSql(databaseUrl,`BEGIN; ${holdSeed} ${applying} UPDATE public.conversation_turns SET transcript_text=null,transcript_ciphertext=null WHERE id='${turn}'; COMMIT;`),"direct projection also respects matching hold",/authority|fenced/);
  assertSucceeded(runSql(databaseUrl,`BEGIN; ${applying} UPDATE public.conversation_turns SET transcript_text=null,transcript_ciphertext=null WHERE id='${turn}'; UPDATE public.conversation_turns SET transcript_text=null,transcript_ciphertext=null WHERE id='${turn}'; ROLLBACK;`),"NULL projection replay is idempotent within exact live authority");
  assertSucceeded(runSql(databaseUrl,`BEGIN; ALTER TABLE public.conversation_turns DISABLE TRIGGER conversation_turns_append_only; DO $test$ BEGIN IF app.data_governance_catalog_complete() THEN RAISE EXCEPTION 'disabled projector accepted'; END IF; END $test$; ROLLBACK;`),"disabled projector closes catalog");
  assert.equal(service(applySql()).state,"verification_pending");
  assert.deepEqual(stripped(row()),stripped(original),"every non-content column remains exactly unchanged");
  assert.equal(row().transcript_text,null);assert.equal(row().transcript_ciphertext,null);
  assert.equal(queryScalar(databaseUrl,`SELECT transcript_text FROM public.conversation_turns WHERE id='${otherTurn}';`),"synthetic untouched fixture");
  const completeSql = `SELECT public.portal_complete_data_governance_request_service('${tenant}','${request}','${id(17)}');`;
  assertFailed(runSql(databaseUrl,asRoleSql("service_role",null,completeSql)),"final completion requires independent verification",/not independently verified/);
  const verifyLease = id(18);
  const verify = service(`SELECT public.portal_lease_data_governance_work_items_service('${tenant}','${request}','${worker}','${verifyLease}',1,60);`)[0];
  assert.equal(verify.operation,"verify");
  for (const [token,fence] of [["null",String(verify.fencingToken)],[`'${verifyLease}'`,"null"],["null","null"]]) {
    assertFailed(runSql(databaseUrl,asRoleSql("service_role",null,applySql(token,fence))),"verify requires exact nonnull lease and fence",/valid work item lease/);
  }
  // Trusted test owner simulates storage tamper inside rollback transactions;
  // runtime/projector code never disables triggers or opens a generic bypass.
  const tamper = (mutation) => `ALTER TABLE public.conversation_turns DISABLE TRIGGER conversation_turns_append_only; ALTER TABLE public.conversation_turns DISABLE TRIGGER data_governance_write_fence; ${mutation} ALTER TABLE public.conversation_turns ENABLE TRIGGER conversation_turns_append_only; ALTER TABLE public.conversation_turns ENABLE TRIGGER data_governance_write_fence;`;
  const corruptions = [`UPDATE public.conversation_turns SET transcript_text='synthetic corrupt text' WHERE id='${turn}';`, `UPDATE public.conversation_turns SET transcript_ciphertext=decode('ccdd','hex') WHERE id='${turn}';`, `DELETE FROM public.conversation_turns WHERE id='${turn}';`];
  for (const mutation of corruptions) {
    assertFailed(runSql(databaseUrl,`BEGIN; ${tamper(mutation)} ${applySql(`'${verifyLease}'`,String(verify.fencingToken))} COMMIT;`),"independent verify rejects text, ciphertext or missing row",/independent database verification failed/);
  }
  assert.equal(service(applySql(`'${verifyLease}'`,String(verify.fencingToken))).state,"verified");
  assert.equal(queryScalar(databaseUrl,`SELECT app.data_governance_database_absent('${tenant}','${request}');`),"t");
  for (const mutation of corruptions) {
    assertSucceeded(runSql(databaseUrl,`BEGIN; ${tamper(mutation)} DO $test$ BEGIN IF app.data_governance_database_absent('${tenant}','${request}') THEN RAISE EXCEPTION 'tampered content accepted'; END IF; END $test$; ROLLBACK;`),"final physical scan rejects text, ciphertext or missing row despite verify receipt");
    assertFailed(runSql(databaseUrl,`BEGIN; ${tamper(mutation)} ${completeSql} COMMIT;`),"final completion cannot rely solely on verification receipt",/surviving governed content/);
  }
  assert.equal(service(completeSql).state,"completed");
  assert.equal(service(completeSql).replayed,true);
  assert.deepEqual(stripped(row()),stripped(original));
  assertFailed(runSql(databaseUrl,`UPDATE public.conversation_turns SET transcript_text='restore' WHERE id='${turn}';`),"content restore remains denied",/projection|authority/);
  assert.equal(service("SELECT public.portal_schema_capabilities_service();").version,73,"capability bundle version remains73 by decision");
  assert.equal(service("SELECT public.portal_schema_capabilities_service();").dataGovernanceCanonicalContractsReady,false);
}

async function assertHybridKnowledgePhase(databaseUrl) {
  const tenant = "019f0000-0074-7000-8000-000000000001";
  const uid = (n) => `019f0000-0074-7000-8000-${String(n).padStart(12,"0")}`;
  const service = (sql) => asRoleSql("service_role",null,sql);
  const query = (text, vector=null, limit=6, scope=tenant) => `SELECT public.portal_search_knowledge_hybrid_service('${scope}','${sqlLiteral(text)}',${vector===null ? 'null' : `'${JSON.stringify(vector)}'::jsonb`},${limit});`;
  const vec = (first,second=0) => [first,second,...Array(1534).fill(0)];
  const fixtures = [
    [10, "lexical", "hibridofixture garantia premium", "active",null,null, null],
    [20, "semantic", "Cobertura ampliada para seu investimento", "active",null,null,vec(1,0)],
    [30, "expired", "hibridofixture garantia premium", "active",null,"now()-interval '1 second'",vec(1,0)],
    [40, "future", "hibridofixture garantia premium", "active","now()+interval '1 day'",null,vec(1,0)],
    [50, "disabled", "hibridofixture garantia premium", "disabled",null,null,vec(1,0)],
    [60, "zero", "hibridofixture zero", "active",null,null,vec(0,0)],
    [70, "extreme-positive", "Magnitude positiva", "active",null,null,vec(1e30,0)],
    [80, "extreme-negative", "Magnitude negativa", "active",null,null,vec(-1e30,0)],
    [90, "opaque-policy", "hibridofixture garantia premium", "active",null,null,vec(1,0)],
  ];
  assertSucceeded(runSql(databaseUrl,`INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
    VALUES('${tenant}','hybrid-fixture','Hybrid synthetic fixture','trial','us-east-1','pt-BR','UTC');`),"hybrid tenant fixture");
  for (const [n,name,text,status,from,to,vector] of fixtures) {
    assertSucceeded(runSql(databaseUrl,`INSERT INTO public.knowledge_sources(tenant_id,id,source_type,display_name,data_classification,status,access_policy)
      VALUES('${tenant}','${uid(n)}','document','${name}','internal','${status}',${n===90 ? `' {"roles":["restricted"]}'::jsonb` : `'{}'::jsonb`});
      INSERT INTO public.knowledge_versions(tenant_id,id,source_id,version,content_hash,valid_from,valid_to)
      VALUES('${tenant}','${uid(n+1)}','${uid(n)}','1','${"a".repeat(64)}',${from??'null'},${to??'null'});
      INSERT INTO public.knowledge_chunks(tenant_id,id,version_id,chunk_index,content_text)
      VALUES('${tenant}','${uid(n+2)}','${uid(n+1)}',0,'${sqlLiteral(text)}');
      ${vector===null ? '' : `INSERT INTO public.knowledge_embeddings(tenant_id,id,chunk_id,embedding_model,embedding_dimensions,embedding)
        VALUES('${tenant}','${uid(n+3)}','${uid(n+2)}','openai/text-embedding-3-small',1536,'${JSON.stringify(vector)}'::vector);`}`),"hybrid corpus fixture");
  }
  const signature="public.portal_search_knowledge_hybrid_service(app.uuid_v7,text,jsonb,integer)";
  for (const role of ["anon","authenticated"]) assert.equal(queryScalar(databaseUrl,`SELECT has_function_privilege('${role}','${signature}','EXECUTE');`),"f");
  assert.equal(queryScalar(databaseUrl,`SELECT has_function_privilege('service_role','${signature}','EXECUTE');`),"t");
  assert.equal(queryScalar(databaseUrl,"SELECT has_function_privilege('anon','public.portal_search_knowledge_hybrid(text,jsonb,integer)','EXECUTE');"),"f");
  assertFailed(runSql(databaseUrl,asRoleSql("authenticated",null,"SELECT public.portal_search_knowledge_hybrid('garantia');")),"hybrid authentication required",/authentication required/);
  const lexical=queryJson(databaseUrl,service(query("hibridofixture garantia premium")));
  assert.equal(lexical.schema_version,"2.0.0"); assert.equal(lexical.tenant_id,tenant);
  assert.deepEqual(lexical.matches.map(m=>m.source_name),["lexical"]);
  assert.equal(lexical.matches[0].similarity,null); assert.equal(lexical.matches[0].match_kind,"lexical");
  assert.equal(lexical.matches[0].trusted,false); assert.equal(lexical.matches[0].chunk_id,uid(12));
  const hybrid=queryJson(databaseUrl,service(query("hibridofixture garantia premium",vec(1,0),12)));
  assert.equal(hybrid.matches.length,3,"only lexical + semantic + positive extreme survive scope, validity, policy and vector floor");
  assert.ok(hybrid.matches.every(m=>Number.isFinite(m.score) && m.score>0 && m.score<=1 && (m.similarity===null || Number.isFinite(m.similarity))));
  assert.equal(hybrid.matches.find(m=>m.source_name==="extreme-positive").similarity,1);
  const negative=queryJson(databaseUrl,service(query("no lexical match",vec(-1e30,0),12)));
  assert.deepEqual(negative.matches.map(m=>m.source_name),["extreme-negative"],"extreme opposite vectors never clamp NaN to a perfect match");
  const tiny=queryJson(databaseUrl,service(query("no lexical match",vec(1e-300,0),12)));
  assert.ok(tiny.matches.some(m=>m.source_name==="semantic"),"normalize before float cast avoids subnormal query collapse");
  const repeat=queryJson(databaseUrl,service(query("hibridofixture garantia premium",vec(1,0),12)));
  assert.deepEqual(repeat,hybrid,"synthetic rankings and citation identities reproduce exactly");
  assert.deepEqual(queryJson(databaseUrl,service(query("no lexical match"))).matches,[]);
  assert.deepEqual(queryJson(databaseUrl,service(query("hibridofixture",null,12,fixture.tenantBeta))).matches,[]);
  const authenticated=queryJson(databaseUrl,asRoleSql("authenticated",fixture.userAlpha,"SELECT public.portal_search_knowledge_hybrid('hibridofixture');"));
  assert.equal(authenticated.tenant_id,fixture.tenantAlpha); assert.deepEqual(authenticated.matches,[]);
  for (const bad of [query("x",vec(0,0)),query("x",[1]),query("é".repeat(1001)),query("x",null,0),query("x",null,13)]) {
    assertFailed(runSql(databaseUrl,service(bad)),"bounded hybrid query rejects malformed input",/invalid hybrid query bounds|embedding must/);
  }
  const malformed=vec(1,0); malformed[2]="NaN";
  assertFailed(runSql(databaseUrl,service(query("x",malformed))),"non-numeric embedding rejected",/embedding components must/);
  // Same lexical term must survive even when orthogonal to the query vector.
  assertSucceeded(runSql(databaseUrl,`INSERT INTO public.knowledge_embeddings(tenant_id,id,chunk_id,embedding_model,embedding_dimensions,embedding)
    VALUES('${tenant}','${uid(13)}','${uid(12)}','openai/text-embedding-3-small',1536,'${JSON.stringify(vec(0,1))}'::vector);`),"orthogonal lexical embedding");
  assert.equal(queryJson(databaseUrl,service(query("garantia",vec(1,0)))).matches.find(m=>m.source_name==="lexical").match_kind,"lexical");

  const questionCases=[
    [140,"Quanto custa SKU-42?","SKU-42: valor BRL 500 por unidade","Quanto custa um item sem cadastro?"],
    [150,"How much does SKU-43 cost?","SKU-43: USD 100 per unit","How much does a service cost?"],
    [160,"Cuánto cuesta SKU-44?","SKU-44: EUR 200 por unidad","Cuánto cuesta una consulta?"],
  ];
  for (const [n,question,content,distractor] of questionCases) {
    for(const [offset,text] of [[0,content],[5,distractor]]) {
      assertSucceeded(runSql(databaseUrl,`INSERT INTO public.knowledge_sources(tenant_id,id,source_type,display_name,data_classification,status)
        VALUES('${tenant}','${uid(n+offset)}','document','Question fixture ${n+offset}','internal','active');
        INSERT INTO public.knowledge_versions(tenant_id,id,source_id,version,content_hash)
        VALUES('${tenant}','${uid(n+offset+1)}','${uid(n+offset)}','1','${"a".repeat(64)}');
        INSERT INTO public.knowledge_chunks(tenant_id,id,version_id,chunk_index,content_text)
        VALUES('${tenant}','${uid(n+offset+2)}','${uid(n+offset+1)}',0,'${sqlLiteral(text)}');`),"multilingual natural question fixture");
    }
    const results=queryJson(databaseUrl,service(query(question,null,6)));
    assert.ok(results.matches.some(m=>m.chunk_id===uid(n+2)),"unpaid natural PT/EN/ES question recalls canonical SKU chunk");
    assert.equal(results.matches[0].chunk_id,uid(n+2),"catalog match ranks above question-only distractors");
    assert.deepEqual(queryJson(databaseUrl,service(query(question,null,6,fixture.tenantBeta))).matches,[]);
  }
  assertFailed(runSql(databaseUrl,service(query("x",null,0,uid(9999)))),"unknown tenant rejected before query bounds",/unknown tenant/);
  const user=uid(120); const actor=uid(121);
  assertSucceeded(runSql(databaseUrl,`INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES('${user}','hybrid-fixture@example.invalid','{}'::jsonb);
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role) VALUES('${user}','${tenant}','${actor}','tenant_admin');`),"hybrid authenticated membership");
  const legacyService=queryJson(databaseUrl,service(`SELECT public.portal_search_knowledge_service('${tenant}','${JSON.stringify(vec(1e30,0))}'::jsonb,12);`));
  assert.deepEqual(legacyService.map(m=>m.source_name),["semantic","extreme-positive"],"legacy service shares validity, policy and numerical fences");
  const legacyAuth=queryJson(databaseUrl,asRoleSql("authenticated",user,`SELECT public.portal_search_knowledge('${JSON.stringify(vec(1,0))}'::jsonb,12);`));
  assert.deepEqual(legacyAuth,legacyService,"authenticated legacy wire shape remains compatible and safe");
  const legacyForeign=queryJson(databaseUrl,asRoleSql("authenticated",fixture.userBeta,`SELECT public.portal_search_knowledge('${JSON.stringify(vec(1,0))}'::jsonb,12);`));
  assert.ok(legacyForeign.every(m=>!fixtures.some(f=>f[1]===m.source_name)),"legacy authenticated path cannot cross tenant");
  const digest=queryJson(databaseUrl,asRoleSql("authenticated",user,"SELECT public.portal_knowledge_digest(6000);"));
  for (const name of ["expired","future","disabled","opaque-policy"]) assert.ok(!digest.sources.includes(name),`${name} excluded from callable digest`);
  assert.ok(digest.sources.includes("lexical"));
  const source=uid(110);
  assertSucceeded(runSql(databaseUrl,`INSERT INTO public.knowledge_sources(tenant_id,id,source_type,display_name,data_classification,status)
    VALUES('${tenant}','${source}','document','Admission fixture','internal','pending');`),"source admission fixture");
  const begin=(n,scope=tenant,src=source) => `SELECT public.portal_begin_ai_usage_reservation_service('${uid(n)}','${uid(n+1000)}','${scope}',null,'${src}',
    'hybrid-ingestion-${n}','knowledge_ingestion_embedding',20000,0,0.01);`;
  const dispatch=(n) => `SELECT public.portal_mark_ai_usage_in_flight_service('${uid(n)}');`;
  const status=(value) => assertSucceeded(runSql(databaseUrl,`UPDATE public.knowledge_sources SET status='${value}' WHERE tenant_id='${tenant}' AND id='${source}';`),"source status transition");
  const release=(n) => queryScalar(databaseUrl,service(`SELECT public.portal_release_ai_usage_service('${uid(n)}','not_dispatched');`));
  assert.equal(queryJson(databaseUrl,service(begin(200))).outcome,"reserved");
  status("disabled");
  assert.deepEqual(queryJson(databaseUrl,service(dispatch(200))),{acquired:false,state:"released"});
  assert.equal(queryScalar(databaseUrl,`SELECT release_evidence FROM public.ai_usage_reservations WHERE id='${uid(200)}';`),"not_dispatched");
  assert.equal(queryScalar(databaseUrl,`SELECT count(*) FROM public.cost_events WHERE tenant_id='${tenant}';`),"0");
  assert.equal(queryJson(databaseUrl,service(begin(201))).outcome,"unavailable");
  status("deleted"); assert.equal(queryJson(databaseUrl,service(begin(202))).outcome,"unavailable");
  assertFailed(runSql(databaseUrl,service(begin(203,fixture.tenantBeta))),"source wrong tenant",/source not found for tenant/);
  assertFailed(runSql(databaseUrl,service(begin(204,tenant,uid(999)))),"source missing",/source not found for tenant/);
  status("stale"); assert.equal(queryJson(databaseUrl,service(begin(205))).outcome,"reserved");
  assert.equal(queryJson(databaseUrl,service(dispatch(205))).acquired,true);
  status("disabled");
  assert.equal(release(205),"f","source revocation after dispatch is not a no-charge receipt");
  assert.equal(queryJson(databaseUrl,service(dispatch(205))).state,"provider_in_flight");
  assert.equal(queryJson(databaseUrl,service(`SELECT public.portal_commit_ai_usage_service('${uid(205)}',123,0,0.000012345678);`)).committed,true);
  assert.equal(queryJson(databaseUrl,service(begin(205))).state,"committed","historical receipt replay remains valid after revocation");
  assert.equal(queryScalar(databaseUrl,`SELECT reported_cost_usd::text FROM public.ai_usage_reservations WHERE id='${uid(205)}';`),"0.00001235","v73 canonical reported financial precision is preserved");
  status("active"); assert.equal(queryJson(databaseUrl,service(begin(206))).outcome,"reserved");
  assert.equal(queryJson(databaseUrl,service(dispatch(206))).acquired,true);
  assert.equal(queryScalar(databaseUrl,service(`SELECT public.portal_mark_ai_usage_unknown_service('${uid(206)}','ambiguous_timeout');`)),"t");
  status("disabled"); assert.equal(queryJson(databaseUrl,service(dispatch(206))).state,"unknown"); assert.equal(release(206),"f");
  assert.equal(queryJson(databaseUrl,service(`SELECT public.portal_reconcile_ai_usage_service('${uid(207)}','${uid(206)}','provider_invoice_no_charge','synthetic-invoice-no-charge');`)).state,"released");
  status("pending");
  for (const n of [210,211]) assert.equal(queryJson(databaseUrl,service(begin(n))).outcome,"reserved");
  status("disabled");
  const denied=await Promise.all([210,211].map(n=>runSqlAsync(databaseUrl,service(dispatch(n)))));
  denied.forEach((r)=>{assertSucceeded(r,"concurrent source-fenced dispatch");assert.deepEqual(parseLastJson(r.stdout),{acquired:false,state:"released"});});
  status("active");
  for (const n of [212,213]) assert.equal(queryJson(databaseUrl,service(begin(n))).outcome,"reserved");
  const competed=await Promise.all([212,213].map(n=>runSqlAsync(databaseUrl,service(dispatch(n)))));
  competed.forEach(r=>assertSucceeded(r,"concurrent paid dispatch"));
  assert.equal(competed.map(r=>parseLastJson(r.stdout)).filter(r=>r.acquired).length,1,"existing tenant single-flight fence remains intact");
  console.log(`HYBRID SYNTHETIC RECALL PASSED: pgvector ${queryScalar(databaseUrl,"SELECT extversion FROM pg_extension WHERE extname='vector';")}, corpus=${fixtures.length+6}, lexical Recall@6=1/1, natural-question Recall@6=3/3, vector Recall@12=2/2, exclusions=5/5, RRF score=${lexical.matches[0].score}; fixture evidence only`);
}

async function assertMaryInvitationRace(databaseUrl) {
  const tenant = "019f0000-0000-7000-8000-00000000fc01";
  const agent = "019f0000-0000-7000-8000-00000000fc02";
  const admin = "10000000-0000-4000-8000-00000000fc03";
  const invitation = "019f0000-0000-7000-8000-00000000fc04";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email) VALUES ('${admin}','mary-race@example.test');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${tenant}','mary-race','Test','active','local','pt','UTC');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
      VALUES ('${admin}','${tenant}','019f0000-0000-7000-8000-00000000fc05','tenant_admin');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${tenant}','${agent}','Mary','sales','active','default');
    INSERT INTO public.agent_video_config(tenant_id,agent_id,tavus_persona_id,language,closer_vertical)
      VALUES ('${tenant}','${agent}','maryqa002','portuguese','life_insurance_qualification');
    INSERT INTO public.agent_brain_config(tenant_id,agent_id,secret_hash)
      VALUES ('${tenant}','${agent}',app.sha256_text('mary-race-fixture'));
  `), "Mary isolated race fixture");
  assert.equal(queryScalar(databaseUrl, asRoleSql("authenticated", admin,
    `SELECT public.mary_issue_invitation('${invitation}','${agent}',repeat('1',64),now());`)), "t");
  const results = await runConcurrentSqlBehindBarrier(databaseUrl, [2,3].map((n) => ({
    lockId: 81000 + n,
    sql: asRoleSql("service_role", null, `
      SELECT jsonb_build_object('winner',public.mary_claim_invitation_service(
        repeat('1',64),repeat('${n}',64),repeat('4',64),'${tenant}','${agent}','maryqa002') IS NOT NULL);`),
  })), "mary-concurrent-claims");
  results.forEach((result) => assertSucceeded(result, "concurrent Mary claim"));
  assert.equal(results.filter(({stdout}) => parseLastJson(stdout).winner).length, 1, "one invitation, one consumer");
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 77);
  assert.deepEqual(readinessGateCapabilityNames().filter((name) => capabilities[name] !== true), [], "0081 preserves readiness");
}

function migrationChecksum(filename) {
  return createHash("sha256")
    .update(readFileSync(join(supabaseMigrationDirectory, filename)))
    .digest("hex");
}

function supabaseMigrationInventory() {
  const migrations = readdirSync(supabaseMigrationDirectory)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
  assert.equal(migrations.length, 89, "the harness must cover every Supabase-only migration through 0089");
  assert.deepEqual(
    migrations.map((migration) => Number(migration.slice(0, 4))),
    Array.from({ length: 89 }, (_, index) => index + 1),
    "Supabase-only migration versions must be contiguous and unique from 0001 through 0089",
  );
  assert.equal(migrations[48], "0049_portal_text_preview_admission.sql");
  assert.equal(migrations[49], "0050_meeting_terminal_notification_claim.sql");
  assert.equal(migrations[57], "0058_portal_text_preview_authority_repair.sql");
  assert.equal(migrations[58], "0059_data_governance_disposition_workflow.sql");
  assert.equal(migrations[59], "0060_business_action_meeting_slot_lookup.sql");
  assert.equal(migrations[60], "0061_business_action_session_meeting_slot.sql");
  assert.equal(migrations[61], "0062_knowledge_digest_truncates_instead_of_discarding.sql");
  assert.equal(migrations[62], "0063_agent_video_config_closer_vertical.sql");
  assert.equal(migrations[63], "0064_sync_actor_id_into_app_metadata.sql");
  assert.equal(migrations[64], "0065_google_calendar_oauth_state_store.sql");
  assert.equal(migrations[65], "0066_agent_video_config_spoken_languages.sql");
  assert.equal(migrations[66], "0067_ai_usage_unknown_timeout_sweep.sql");
  assert.equal(migrations[67], "0068_agent_video_config_self_service_catches_up.sql");
  assert.equal(migrations[68], "0069_business_action_checkout_stripe_connect.sql");
  assert.equal(migrations[69], "0070_data_governance_catalog_onboarding_repair.sql");
  assert.equal(migrations[70], "0071_data_governance_write_fence_repair.sql");
  assert.equal(migrations[71], "0072_agent_video_asset_assignment_governance.sql");
  assert.equal(migrations[72], "0073_ai_usage_financial_evidence_repair.sql");
  assert.equal(migrations[73], "0074_portal_hybrid_knowledge_retrieval.sql");
  assert.equal(migrations[74], "0075_conversation_turn_redaction_projector.sql");
  assert.equal(migrations[75], "0076_ai_usage_ledger_timeout_repair.sql");
  assert.equal(migrations[76], "0077_schema_capability_publication.sql");
  assert.equal(migrations[77], "0078_business_action_grants_capability_repair.sql");
  assert.equal(migrations[78], "0079_billion_closer_admissions.sql");
  assert.equal(migrations[79], "0080_billing_exemption_for_internal_tenants.sql");
  assert.equal(migrations[80], "0081_mary_video_invitations.sql");
  assert.equal(migrations[81], "0082_mary_review.sql");
  assert.equal(migrations[82], "0083_mary_pilot.sql");
  assert.equal(migrations[83], "0084_mary_pilot_recovery.sql");
  assert.equal(migrations[84], "0085_mary_usage_reviews.sql");
  assert.equal(migrations[85], "0086_mary_visual_consent.sql");
  assert.equal(migrations[86], "0087_mary_guided_video.sql");
  assert.equal(migrations[87], "0088_mary_native_video.sql");
  assert.equal(migrations[88], "0089_lia_hero.sql");
  assert.equal(migrationChecksum(migrations[48]), "79b24e7fdc768a30b02d3596b71799fae484043e37561ddfcd435f46076b3100");
  assert.equal(migrationChecksum(migrations[49]), "262e033328175f704f8cfef1cafdcb0a2ef9b9aac7e4cc86f2b33890044c7224");
  return migrations;
}

// ADR-041 (D-V2-162): 0060 traduz o slotIndex 0-based que o modelo leu em voz
// alta para o slot_id real que portal_reserve_business_meeting_slot_service
// exige. Ela nao toca portal_schema_capabilities_service() de proposito (o
// unico chamador sobe no mesmo release), entao a capability continua em 59:
// esta fase prova a RPC pela assinatura e pelo comportamento, nunca por
// capability, e trava a mesma disciplina anti-oraculo de 0053/0054.
function assertBusinessActionMeetingSlotLookupPhase(databaseUrl) {
  const signature = "public.portal_business_action_resolve_meeting_slot_service(app.uuid_v7,app.uuid_v7,integer)";
  assert.equal(queryScalar(databaseUrl, `SELECT to_regprocedure('${signature}') IS NOT NULL;`), "t",
    "0060 must publish the meeting slot lookup RPC");

  assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('service_role','${signature}','EXECUTE');`), "t",
    "service_role keeps EXECUTE on the meeting slot lookup RPC");
  for (const role of ["anon", "authenticated"]) {
    assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('${role}','${signature}','EXECUTE');`), "f",
      `${role} must never execute the meeting slot lookup RPC directly`);
  }

  // Anti-oraculo: proposta inexistente e indice fora do ofertado colapsam no
  // mesmo outcome, sem deixar o chamador distinguir os dois casos.
  const unknownProposal = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_business_action_resolve_meeting_slot_service(
       '${fixture.tenantAlpha}','019f0000-0000-7000-8000-00000000f060',0);`));
  assert.deepEqual(unknownProposal, { outcome: "not_found" },
    "an unknown proposal id resolves to the declared not_found outcome");

  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service() ->> 'version';")), hostedProfile || hostedOrder ? "58" : "59",
  "0060 deliberately does not bump the schema capability version");
}

// ADR-041 (D-V2-168): 0061 resolve a proposta viva da sessao para que o modelo
// nunca precise devolver proposalId. Prova as tres propriedades que importam:
// privilegio minimo, anti-oraculo, e a regra de "mais recente ainda nao
// expirada", que e o unico ponto onde esta RPC pode escolher errado.
function assertBusinessActionSessionMeetingSlotPhase(databaseUrl) {
  const signature = "public.portal_business_action_resolve_session_meeting_slot_service(app.uuid_v7,app.uuid_v7,integer)";
  assert.equal(queryScalar(databaseUrl, `SELECT to_regprocedure('${signature}') IS NOT NULL;`), "t",
    "0061 must publish the session meeting slot resolver");

  assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('service_role','${signature}','EXECUTE');`), "t",
    "service_role keeps EXECUTE on the session meeting slot resolver");
  for (const role of ["anon", "authenticated"]) {
    assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('${role}','${signature}','EXECUTE');`), "f",
      `${role} must never execute the session meeting slot resolver directly`);
  }

  const resolve = (tenantId, sessionId, slotIndex) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_business_action_resolve_session_meeting_slot_service('${tenantId}','${sessionId}',${slotIndex});`));

  // Sessao sem nenhuma proposta: not_found declarado, nunca excecao.
  assert.deepEqual(resolve(fixture.tenantAlpha, "019f0000-0000-7000-8000-00000000f061", 0), { outcome: "not_found" },
    "a session with no proposal resolves to the declared not_found outcome");

  // A fase de calendario ja deixou propostas reais gravadas. Reaproveita a mais
  // recente nao expirada para provar o caminho found e a regra de escolha.
  // Leitura de fixture pela conexao de owner do harness, nunca por service_role:
  // as tabelas do dominio revogam DML direto ate da propria service_role (o
  // acesso legitimo e so pelas RPC SECURITY DEFINER), entao consultar aqui como
  // service_role daria permission denied por design, nao por bug.
  const live = queryJson(databaseUrl, `
    SELECT jsonb_build_object('tenantId',p.tenant_id,'sessionId',p.session_id,'proposalId',p.id,'slots',count(s.id),
      'createdAt',max(p.created_at)::text,'expiresAt',max(p.expires_at)::text)
    FROM public.portal_business_action_proposals p
    JOIN public.portal_business_action_proposal_slots s ON s.tenant_id=p.tenant_id AND s.proposal_id=p.id
    WHERE p.expires_at>now()
    GROUP BY p.tenant_id,p.session_id,p.id,p.created_at
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT 1;`);

  if (live && live.proposalId) {
    const found = resolve(live.tenantId, live.sessionId, 0);
    assert.equal(found.outcome, "found", "a live proposal in the session resolves its slot 0");
    assert.equal(found.proposalId, live.proposalId,
      "the resolver returns the most recent non-expired proposal of that session, which reserve needs");
    assert.ok(typeof found.slotId === "string" && found.slotId.length > 0, "found must carry the slot id reserve requires");

    // Indice fora do ofertado colapsa no MESMO outcome de sessao sem proposta:
    // o modelo nao consegue distinguir os casos, e a acao correta e a mesma.
    assert.deepEqual(resolve(live.tenantId, live.sessionId, 49), { outcome: "not_found" },
      "an index beyond what was offered collapses into the same anti-oracle outcome");

    // Isolamento entre tenants: a mesma sessao sob outro tenant nao existe.
    assert.deepEqual(resolve(fixture.tenantBeta, live.sessionId, 0), { outcome: "not_found" },
      "another tenant can never resolve a slot of this session");

    // Proposta expirada deixa de ser elegivel, sem apagar nada.
    //
    // Desloca TODAS as propostas da sessao, nao so a mais recente: a primeira
    // versao deste teste expirava so a mais nova e falhava, porque o resolver
    // corretamente caia na proposta anterior ainda valida daquela mesma sessao.
    // O deslocamento uniforme tambem e o unico jeito reversivel: a constraint
    // portal_business_action_proposals_expiry_chk exige expires_at>created_at e
    // expires_at<=created_at+60min, entao mover os dois campos pelo mesmo
    // intervalo preserva a constraint e a ordem, e somar de volta restaura o
    // estado exato para as fases seguintes.
    const shiftProposals = (direction) => assertSucceeded(runSql(databaseUrl,
      `UPDATE public.portal_business_action_proposals
         SET created_at=created_at ${direction} interval '3 hours',
             expires_at=expires_at ${direction} interval '3 hours'
       WHERE tenant_id='${live.tenantId}' AND session_id='${live.sessionId}';`),
    `shift every proposal of the session ${direction === "-" ? "into the past" : "back to its original instant"}`);

    shiftProposals("-");
    assert.deepEqual(resolve(live.tenantId, live.sessionId, 0), { outcome: "not_found" },
      "an expired proposal is never silently reused, even when it is the most recent one");
    shiftProposals("+");
    assert.equal(resolve(live.tenantId, live.sessionId, 0).outcome, "found",
      "restoring the original instants brings the session's proposal back, leaving the fixture untouched for later phases");
  }

  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service() ->> 'version';")), hostedProfile || hostedOrder ? "58" : "59",
  "0061 deliberately does not bump the schema capability version");
}

// D-V2-172: antes da 0062 o digest era tudo-ou-nada por fonte. Se o PRIMEIRO
// chunk nao coubesse no orcamento por fonte (piso de 600), o laco saia sem
// acumular nada e a fonte inteira era descartada. Como o chunker do portal
// mira 1200 chars, isso valia para praticamente toda fonte real: medido em
// producao em 2026-09-13, 14 fontes ativas produziam 358 chars vindos de UMA
// so. Esta fase trava as tres propriedades que a correcao precisa ter ao mesmo
// tempo, porque cada uma sozinha permite uma regressao diferente.
function assertKnowledgeDigestTruncationPhase(databaseUrl) {
  const sourceId = "019f0000-0000-7000-8000-000000001130";
  const versionId = "019f0000-0000-7000-8000-000000001131";
  const chunkId = "019f0000-0000-7000-8000-000000001132";
  const displayName = "Digest truncation fixture";

  // O orcamento e derivado, nunca chutado: depende de quantas fontes ativas o
  // tenant tem quando esta fase roda, e fixar 600 aqui quebraria no dia em que
  // outra fase criasse mais uma fonte.
  const activeSources = Number(queryScalar(databaseUrl,
    `SELECT count(*) + 1 FROM public.knowledge_sources WHERE tenant_id='${fixture.tenantAlpha}' AND status='active';`));
  const budget = Math.max(600, Math.floor(3500 / activeSources));
  const room = budget - 1 - " [...]".length;

  // O trecho que fica DENTRO do recorte depois da frase. Contem um numero com
  // ponto decimal e nenhum terminador de frase seguido de espaco, entao so
  // sobrevive se o corte respeitar a regra do \s depois do ponto.
  const tailInsideSlice = "e o kit custa R$ 18.900 instalado sem prazo definido ainda";
  const sentenceLength = room - tailInsideSlice.length - 1;
  let sentence = "Esta primeira frase precisa sobreviver inteira ao corte do digest ";
  while (sentence.length < sentenceLength - 1) sentence += "com detalhe adicional ";
  sentence = `${sentence.slice(0, sentenceLength - 1)}.`;
  const chunkText = `${sentence} ${tailInsideSlice} continuacao que fica fora do recorte porque o chunk passa do orcamento por fonte e precisa ser cortado`;
  assert.ok(chunkText.length > budget, "a fixture so prova algo se o chunk estourar o orcamento");

  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.knowledge_sources(tenant_id,id,source_type,display_name,data_classification,status)
    VALUES ('${fixture.tenantAlpha}','${sourceId}','document','${sqlLiteral(displayName)}','internal','active');
    INSERT INTO public.knowledge_versions(tenant_id,id,source_id,version,content_hash,valid_from)
    VALUES ('${fixture.tenantAlpha}','${versionId}','${sourceId}','1','${"a".repeat(64)}',now());
    INSERT INTO public.knowledge_chunks(tenant_id,id,version_id,chunk_index,content_text)
    VALUES ('${fixture.tenantAlpha}','${chunkId}','${versionId}',0,'${sqlLiteral(chunkText)}');
  `), "knowledge digest truncation fixture");

  const digest = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    "SELECT public.portal_knowledge_digest(3500);"));

  // 1) A fonte entra. Este e o defeito original: ela sumia inteira.
  assert.ok(digest.sources.includes(displayName),
    "uma fonte cujo primeiro chunk estoura o orcamento precisa entrar cortada, nunca ser descartada");

  const section = digest.content.split("### Fonte: ").find((part) => part.startsWith(displayName));
  assert.ok(section !== undefined, "a secao da fonte precisa existir no conteudo");
  const body = section.slice(displayName.length);

  // 2) O corte cai na fronteira de frase, nao no ponto decimal. Se a regra do
  // \s cair, o corte vira "... custa R$ 18." e o modelo le um preco truncado
  // como se fosse o preco real.
  assert.ok(body.includes(sentence), "a frase completa anterior ao corte precisa sobreviver");
  assert.ok(!body.includes("R$ 18."),
    "o corte nunca pode cair no ponto decimal de um numero e entregar preco pela metade");
  assert.ok(body.includes(" [...]"), "o trecho cortado precisa sinalizar que continua");

  // 3) O orcamento continua sendo teto. Cortar nao pode virar desculpa para
  // estourar o envelope que protege o prompt.
  assert.ok(body.length <= budget,
    `a fonte cortada precisa caber no orcamento (${body.length} > ${budget})`);

  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.knowledge_sources WHERE tenant_id='${fixture.tenantAlpha}' AND id='${sourceId}';`),
    "knowledge digest truncation cleanup");
}

// D-V2-173: a vertical de doutrina do agente. O valor default e o conjunto
// fechado importam mais que a coluna: 'metodo_silva' e o unico estado seguro
// para um agente que ninguem classificou, e um enum aberto deixaria o portal
// receber uma string qualquer e ter de adivinhar o que fazer com ela.
function assertCloserVerticalPhase(databaseUrl) {
  const agentId = "019f0000-0000-7000-8000-000000001140";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
    VALUES ('${fixture.tenantAlpha}','${agentId}','Closer vertical fixture','sales','active','default');
    INSERT INTO public.agent_video_config(tenant_id,agent_id,tavus_persona_id,language)
    VALUES ('${fixture.tenantAlpha}','${agentId}','p000000closer','portuguese');
  `), "closer vertical fixture");

  // 1) Agente existente nunca vira vertical regulada por acidente.
  assert.equal(queryScalar(databaseUrl,
    `SELECT closer_vertical FROM public.agent_video_config WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${agentId}';`),
    "metodo_silva", "toda config de video nasce na doutrina generica");

  // 2) As duas verticais reguladas sao aceitas.
  for (const vertical of ["life_insurance_qualification", "life_insurance_recruitment"]) {
    assertSucceeded(runSql(databaseUrl,
      `UPDATE public.agent_video_config SET closer_vertical='${vertical}' WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${agentId}';`),
      `closer vertical aceita ${vertical}`);
  }

  // 3) Qualquer outro valor e recusado pelo banco. Sem isto, um typo viraria
  // uma call em que o portal cai no default e ninguem percebe que a vertical
  // regulada nunca foi aplicada.
  assertFailed(runSql(databaseUrl,
    `UPDATE public.agent_video_config SET closer_vertical='life_insurance' WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${agentId}';`),
    "closer vertical recusa valor fora do conjunto");

  // 4) A RPC do portal passa a expor a vertical, senao a UI nao tem como
  // mostrar em que doutrina o agente esta.
  const config = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_agent_video_config('${agentId}');`));
  assert.equal(config.configured, true);
  assert.equal(config.closer_vertical, "life_insurance_recruitment",
    "portal_agent_video_config precisa devolver a vertical junto do resto da config");

  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.agents WHERE tenant_id='${fixture.tenantAlpha}' AND id='${agentId}';`),
    "closer vertical cleanup");
}

// D-V2-174: `app_metadata.actor_id` era lido em cinco caminhos do portal e
// escrito em nenhum, entao valia null para todo mundo, inclusive contas
// provisionadas meses antes. Isso bloqueava a conexao do Google Calendar
// (`sessao_invalida`) e fazia o matador de efeito pago devolver sempre
// `not_stoppable`, que e a falha pior das duas: um matador que diz "nao da
// pra parar" e indistinguivel de um que nao existe.
function assertActorClaimPhase(databaseUrl) {
  const userId = "10000000-0000-4000-8000-000000000640";
  const actorId = "019f0000-0000-7000-8000-000000001641";
  const tenantId = "019f0000-0000-7000-8000-000000001642";

  // 1) Backfill: quem ja tinha associacao sem claim passa a ter.
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email,raw_app_meta_data)
    VALUES ('${userId}','actor-claim@example.com','{}'::jsonb);
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
    VALUES ('${tenantId}','actor-claim-fixture','Actor Claim Fixture','trial','us-east-1','pt-BR','America/Sao_Paulo');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
    VALUES ('${userId}','${tenantId}','${actorId}','tenant_admin');
  `), "actor claim fixture");

  // A associacao sozinha NAO publica a claim: quem publica e a funcao de
  // provisionamento. Este estado intermediario e exatamente o bug de producao.
  assert.equal(queryScalar(databaseUrl,
    `SELECT coalesce(raw_app_meta_data->>'actor_id','(ausente)') FROM auth.users WHERE id='${userId}';`),
    "(ausente)", "a fixture precisa comecar sem a claim para o teste significar algo");

  // 2) Auto-cura: chamar provision para um usuario que JA tem tenant publica a
  // claim que faltava, sem criar tenant nenhum nem duplicar associacao.
  const returned = queryScalar(databaseUrl, asRoleSql("authenticated", userId,
    `SELECT public.provision_self_serve_tenant('${tenantId}','${actorId}','ignorado','Ignorado','us-east-1','pt-BR','America/Sao_Paulo');`));
  assert.equal(returned, tenantId, "usuario com tenant recebe o tenant existente de volta");
  assert.equal(queryScalar(databaseUrl,
    `SELECT raw_app_meta_data->>'actor_id' FROM auth.users WHERE id='${userId}';`),
    actorId, "provision publica a claim de quem ja tinha associacao");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.user_tenant_memberships WHERE user_id='${userId}';`),
    "1", "auto-cura nunca duplica associacao");

  // 3) A claim vive em app_metadata, NAO em user_metadata: o usuario final
  // edita o segundo, e um actor_id editavel pelo dono seria escalacao de
  // privilegio, nao conveniencia.
  assert.equal(queryScalar(databaseUrl,
    `SELECT coalesce(raw_user_meta_data->>'actor_id','(ausente)') FROM auth.users WHERE id='${userId}';`),
    "(ausente)", "actor_id nunca pode cair em user_metadata");

  assertSucceeded(runSql(databaseUrl, `
    DELETE FROM public.user_tenant_memberships WHERE user_id='${userId}';
    DELETE FROM public.tenants WHERE id='${tenantId}';
    DELETE FROM auth.users WHERE id='${userId}';
  `), "actor claim cleanup");
}

// D-V2-174: o `state` do OAuth vivia num Map de processo que a Server Action e
// o route handler do callback nunca compartilharam (bundles separados do
// Next.js), entao a conexao de calendario nunca pode ser concluida. Agora o
// estado e tabela, e as regras que saiam de graca no Map (uso unico, TTL, teto
// por tenant) precisam ser provadas contra Postgres de verdade.
function assertGoogleCalendarOAuthStatePhase(databaseUrl) {
  const hashOf = (seed) => createHash("sha256").update(seed, "utf8").digest("hex");
  const otherTenant = "019f0000-0000-7000-8000-000000001650";
  const actorId = "019f0000-0000-7000-8000-000000001651";

  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
    VALUES ('${otherTenant}','oauth-state-other','OAuth State Other','trial','us-east-1','pt-BR','America/Sao_Paulo');
  `), "oauth state fixture");

  // 1) Nenhum papel de cliente enxerga a tabela: o acesso legitimo e so pelas
  // duas RPC. Sem isto, um tenant_admin poderia ler o hash pendente de outro.
  for (const role of ["anon", "authenticated", "service_role"]) {
    assert.equal(queryScalar(databaseUrl,
      `SELECT has_table_privilege('${role}','public.google_calendar_oauth_states','SELECT');`), "f",
      `${role} nunca pode ler google_calendar_oauth_states direto`);
  }

  // 2) Round-trip: abrir e consumir devolve o par que o callback usa como
  // cross-check contra a sessao viva.
  const openHash = hashOf("state-round-trip");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_begin_google_calendar_oauth_state_service('${openHash}','${fixture.tenantAlpha}','${actorId}',600);`)).ok, true);
  const consumed = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_consume_google_calendar_oauth_state_service('${openHash}');`));
  assert.equal(consumed.outcome, "found");
  assert.equal(consumed.tenantId, fixture.tenantAlpha);
  assert.equal(consumed.actorId, actorId);

  // 3) Uso unico de verdade. O `Map.get` seguido de `Map.delete` do original
  // nao impedia sozinho duas leituras concorrentes; o DELETE ... RETURNING sim.
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_consume_google_calendar_oauth_state_service('${openHash}');`)).outcome, "not_found",
    "replay do mesmo state nunca pode ser aceito de novo");

  // 4) Anti-oraculo: nunca existiu, ja usado e formato invalido colapsam no
  // mesmo not_found, entao a resposta nao diz ao atacante se ele acertou.
  for (const probe of [hashOf("nunca-existiu"), "nao-e-hash"]) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_consume_google_calendar_oauth_state_service('${probe}');`)).outcome, "not_found");
  }

  // 5) TTL: um state expirado e indistinguivel de inexistente. Expiro pelo
  // banco em vez de esperar 10 minutos.
  const expiredHash = hashOf("state-expirado");
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_begin_google_calendar_oauth_state_service('${expiredHash}','${fixture.tenantAlpha}','${actorId}',600);`)),
    "state a expirar");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.google_calendar_oauth_states
    SET created_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes'
    WHERE state_hash='${expiredHash}';
  `), "envelhece o state");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_consume_google_calendar_oauth_state_service('${expiredHash}');`)).outcome, "not_found",
    "state expirado nunca e aceito");

  // 6) O achado da revisao adversarial que gerou o teto por tenant: um tenant
  // que abre fluxos sem concluir nunca pode empurrar para fora o state
  // pendente de OUTRO tenant. Primeiro planto a vitima, depois inundo.
  const victimHash = hashOf("state-vitima");
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_begin_google_calendar_oauth_state_service('${victimHash}','${otherTenant}','${actorId}',600);`)),
    "state da vitima");
  for (let index = 0; index < 20; index += 1) {
    assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_begin_google_calendar_oauth_state_service('${hashOf(`flood-${index}`)}','${fixture.tenantAlpha}','${actorId}',600);`)),
      `flood ${index}`);
  }
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_consume_google_calendar_oauth_state_service('${victimHash}');`)).outcome, "found",
    "a poda por tenant nunca pode atingir o state pendente de outro tenant");

  // E o proprio inundador fica limitado, senao a tabela cresceria sem teto.
  assert.ok(Number(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.google_calendar_oauth_states WHERE tenant_id='${fixture.tenantAlpha}';`)) <= 8,
    "o teto por tenant precisa limitar quem inunda");

  assertSucceeded(runSql(databaseUrl, `
    DELETE FROM public.google_calendar_oauth_states;
    DELETE FROM public.tenants WHERE id='${otherTenant}';
  `), "oauth state cleanup");
}

// D-V2-175: idiomas falados por agente. O que a fase trava nao e a coluna, e
// os tres estados invalidos que o banco precisa recusar, porque cada um deles
// produz uma call quebrada de um jeito diferente e silencioso.
function assertSpokenLanguagesPhase(databaseUrl) {
  const agentId = "019f0000-0000-7000-8000-000000001660";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
    VALUES ('${fixture.tenantAlpha}','${agentId}','Spoken languages fixture','sales','active','default');
    INSERT INTO public.agent_video_config(tenant_id,agent_id,tavus_persona_id,language)
    VALUES ('${fixture.tenantAlpha}','${agentId}','p000000idioma','english');
  `), "spoken languages fixture");

  const setLanguages = (value) =>
    runSql(databaseUrl, `UPDATE public.agent_video_config SET spoken_languages=${value} WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${agentId}';`);

  // 1) NULL e o default, e significa exatamente o comportamento de hoje. Se um
  // agente existente nascesse com array, todos mudariam de comportamento.
  assert.equal(queryScalar(databaseUrl,
    `SELECT spoken_languages IS NULL FROM public.agent_video_config WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${agentId}';`),
    "t", "agente existente nao pode ganhar idiomas por acidente");

  // 2) O caso da Sofia: tres idiomas, com o de abertura dentro do conjunto.
  assertSucceeded(setLanguages(`array['english','spanish','portuguese']`), "tres idiomas validos");

  // 3) Idioma de abertura FORA da lista e o pior estado possivel: a agente
  // fala primeiro num idioma que ela mesma nao reconhece, entao nao entende a
  // resposta. Precisa ser impossivel de gravar, nao apenas evitado no codigo.
  assertFailed(setLanguages(`array['spanish','portuguese']`),
    "idioma de abertura precisa estar entre os reconhecidos");

  // 4) Duplicata nao significa nada e seria repassada duas vezes ao provider.
  assertFailed(setLanguages(`array['english','english']`), "duplicata recusada");

  // 5) Vocabulario fechado: codigo de provider aqui amarraria o schema a um
  // fornecedor, e um typo viraria um idioma silenciosamente ignorado.
  assertFailed(setLanguages(`array['en','es']`), "codigo de provider nao pertence ao dominio");
  assertFailed(setLanguages(`array['english','klingon']`), "idioma desconhecido recusado");

  // 6) A RPC do portal passa a expor a lista, senao a UI nao tem como mostrar.
  assertSucceeded(setLanguages(`array['english','spanish','portuguese']`), "restaura o caso valido");
  const config = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_agent_video_config('${agentId}');`));
  assert.deepEqual(config.spoken_languages, ["english", "spanish", "portuguese"],
    "portal_agent_video_config precisa devolver os idiomas falados");

  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.agents WHERE tenant_id='${fixture.tenantAlpha}' AND id='${agentId}';`),
    "spoken languages cleanup");
}

// Historical v67 behavior is exercised before v73. This is a regression
// fixture, not endorsement: ADR-048 disables these synthetic settlements.
// The v73 phase proves that historical rows are preserved without claiming
// they were reconciled by an invoice or corrected retroactively.
function assertAiUsageUnknownSweepPhase(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000001670";
  const costEventId = "019f0000-0000-7000-8000-000000001671";
  const nextId = "019f0000-0000-7000-8000-000000001672";
  const nextCostEventId = "019f0000-0000-7000-8000-000000001673";
  const begin = (id, costId, key) => asRoleSql("service_role", null,
    `SELECT public.portal_begin_ai_usage_reservation_service('${id}','${costId}','${fixture.tenantAlpha}','${fixture.agentAlpha}',null,'${key}','brain_generation',20000,512,0.05);`);

  assert.equal(queryJson(databaseUrl, begin(reservationId, costEventId, "ai:brain:sweep-one")).outcome, "reserved");
  // A cerca de dispatch vem ANTES: marcar ambigua so e valido a partir de
  // `provider_in_flight`, e pular a cerca faria a fixture testar um estado que
  // producao nunca produz.
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${reservationId}');`)).acquired, true, "cerca de dispatch");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_unknown_service('${reservationId}','provider timeout');`)), "t", "marca ambigua");

  // 1) Ambigua RECENTE continua bloqueando. Se a varredura destravasse na
  // hora, ela viraria um jeito de ignorar a ambiguidade em vez de resolve-la,
  // e uma chamada que o provider ainda vai faturar passaria despercebida.
  assert.equal(queryJson(databaseUrl, begin(nextId, nextCostEventId, "ai:brain:sweep-two")).outcome, "blocked_unknown",
    "ambigua recente precisa continuar bloqueando");

  // 2) O prazo tem piso: ninguem pode pedir uma varredura de 1 segundo.
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_sweep_stale_ai_usage_unknown_service('${fixture.tenantAlpha}',1);`)),
    "prazo abaixo do piso recusado");

  // 3) Envelhecida, a proxima tentativa destrava sozinha, sem worker nem rota.
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.ai_usage_reservations SET updated_at = now() - interval '2 hours' WHERE id='${reservationId}';`),
    "envelhece a ambigua");
  assert.equal(queryJson(databaseUrl, begin(nextId, nextCostEventId, "ai:brain:sweep-two")).outcome, "reserved",
    "depois do prazo o tenant volta a poder reservar");

  // 4) Preserve the historical maximum-envelope behavior as a fixture.
  // These token/cost assumptions are not a real provider invoice.
  const campo = (coluna) => queryScalar(databaseUrl,
    `SELECT ${coluna} FROM public.ai_usage_reservations WHERE id='${reservationId}';`);
  assert.equal(campo("state"), "committed");
  assert.equal(Number(campo("actual_input_tokens")), 20000, "assume o teto de entrada");
  assert.equal(Number(campo("actual_output_tokens")), 512, "assume o teto de saida");
  assert.equal(Number(campo("reported_cost_usd")), 0.05, "assume o custo maximo reservado");

  // 5) The historical receipt identifies its synthetic assumption even
  // though the old cost row incorrectly labels its source provider_reported.
  assert.equal(queryScalar(databaseUrl,
    `SELECT evidence FROM public.ai_usage_reconciliation_receipts WHERE reservation_id='${reservationId}';`),
    "timeout_assumed_max");
  assert.ok(queryScalar(databaseUrl,
    `SELECT provider_receipt_ref FROM public.ai_usage_reconciliation_receipts WHERE reservation_id='${reservationId}';`)
    .startsWith("timeout:"), "a referencia precisa denunciar a origem");

  // 6) O caminho de operador NAO foi afrouxado: continua exigindo evidencia
  // real do provider, para quem tiver a fatura e quiser corrigir para baixo.
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_reconcile_ai_usage_service('${costEventId}','${reservationId}','timeout_assumed_max','timeout:x');`)),
    "a RPC de operador continua recusando evidencia que nao seja do provider");

  // `cost_events` e append-only por desenho e nao entra na limpeza: apagar
  // evidencia de gasto seria exatamente o que a tabela existe para impedir.
  assertSucceeded(runSql(databaseUrl, `
    DELETE FROM public.ai_usage_reconciliation_receipts WHERE tenant_id='${fixture.tenantAlpha}';
    DELETE FROM public.ai_usage_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id IN ('${reservationId}','${nextId}');
  `), "sweep cleanup");
}

function aiFinancialSnapshot(databaseUrl, tenantIds) {
  const tenants = tenantIds.map((id) => `'${id}'`).join(",");
  return queryJson(databaseUrl, `SELECT jsonb_build_object(
    'reservations',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]'::jsonb) FROM public.ai_usage_reservations r WHERE tenant_id IN (${tenants})),
    'receipts',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]'::jsonb) FROM public.ai_usage_reconciliation_receipts r WHERE tenant_id IN (${tenants})),
    'ledger',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY id),'[]'::jsonb) FROM public.cost_events c WHERE tenant_id IN (${tenants}))
  );`);
}

function seedHistoricalAiTimeoutReceipt(databaseUrl) {
  const tenantId = governanceUuid(73000);
  const agentId = governanceUuid(73001);
  const reservationId = governanceUuid(73002);
  const costId = governanceUuid(73003);
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${tenantId}','ai-financial-historical','AI Financial Historical Fixture','active','local','en','UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${tenantId}','${agentId}','AI Financial Historical Agent','sales','active','default');
  `), "isolated historical financial fixture");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '${reservationId}','${costId}','${tenantId}','${agentId}',null,'ai:v73:historical','brain_generation',20000,512,0.05);`)).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${reservationId}');`)).acquired, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_unknown_service('${reservationId}','historical_timeout_fixture');`)), "t");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.ai_usage_reservations SET updated_at=now()-interval '2 hours' WHERE id='${reservationId}';`),
    "age historical v67 reservation");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_sweep_stale_ai_usage_unknown_service('${tenantId}');`)), "1");
  // Generate legacy zero-token commits through the actual pre-v73 RPC, not
  // forged INSERTs. They are preserved for exact raw replay after the repair.
  const legacyCommits = ["0.05", "0", "0.000003155"].map((cost, index) => ({
    id: governanceUuid(73004 + index), costId: governanceUuid(73100 + index), cost,
    canonicalCost: cost === "0.000003155" ? 0.00000316 : Number(cost),
  }));
  for (const [index, legacy] of legacyCommits.entries()) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
      '${legacy.id}','${legacy.costId}','${tenantId}','${agentId}',null,'ai:v73:legacy-zero-${index}','brain_generation',20000,512,0.05);`)).outcome, "reserved");
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_mark_ai_usage_in_flight_service('${legacy.id}');`)).acquired, true);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_commit_ai_usage_service('${legacy.id}',0,0,${legacy.cost});`)).committed, true);
    if (legacy.cost === "0.000003155") assertFailed(spawnSync(psqlPath,
      psqlArgs(databaseUrl, ["--set", "VERBOSITY=verbose", "--command", asRoleSql("service_role", null,
        `SELECT public.portal_commit_ai_usage_service('${legacy.id}',0,0,${legacy.cost});`)]),
      { encoding: "utf8", env: childEnvironment() }), "pre-v73 raw nine-decimal cost reproduces the replay conflict", /ERROR:.*23505:/);
  }
  const snapshot = aiFinancialSnapshot(databaseUrl, [tenantId]);
  assert.equal(snapshot.receipts.length, 1);
  assert.equal(snapshot.receipts[0].evidence, "timeout_assumed_max");
  assert.equal(snapshot.ledger.length, 4);
  for (const legacy of legacyCommits) {
    const reservation = snapshot.reservations.find(({ id }) => id === legacy.id);
    const event = snapshot.ledger.find(({ id }) => id === legacy.costId);
    assert.equal(reservation.actual_input_tokens, 0);
    assert.equal(reservation.actual_output_tokens, 0);
    assert.equal(reservation.reported_cost_usd, legacy.canonicalCost);
    assert.equal(event.quantity, 0);
    assert.equal(event.amount_usd, 0);
  }
  return { tenantId, agentId, reservationId, costId, snapshot, legacyCommits };
}

function assertAiUsageFinancialEvidenceRepairPhase(databaseUrl, historical, inheritedCapabilities) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.deepEqual(capabilities, { ...inheritedCapabilities, version: 73,
    aiUsageTimeoutSettlementEnabled: false, aiUsageFinancialEvidenceRepair: true });
  assert.equal(capabilities.aiUsageReservations, true);
  assert.equal(capabilities.aiUsageReconciliation, true);
  assert.equal(capabilities.dataGovernanceCanonicalContractsReady, false);
  assert.deepEqual(aiFinancialSnapshot(databaseUrl, [historical.tenantId]), historical.snapshot,
    "v73 preserves every historical reservation, synthetic receipt and immutable cost field");

  const tenants = [73010, 73020, 73030, 73040].map((sequence) => ({ tenantId: governanceUuid(sequence), agentId: governanceUuid(sequence + 1) }));
  assertSucceeded(runSql(databaseUrl, tenants.map(({ tenantId, agentId }, index) => `
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${tenantId}','ai-financial-v73-${index}','AI Financial V73 ${index}','active','local','en','UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${tenantId}','${agentId}','AI Financial V73 Agent ${index}','sales','active','default');
  `).join("\n")), "isolated v73 financial tenants");
  const [zero, quota, invoice, noCharge] = tenants;
  const reserve = (tenant, id, costId, key) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_begin_ai_usage_reservation_service('${id}','${costId}','${tenant.tenantId}','${tenant.agentId}',null,'${key}','brain_generation',20000,512,0.05);`));
  const dispatch = (id) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${id}');`));
  const commitSql = (id, cost) => `SELECT public.portal_commit_ai_usage_service('${id}',0,0,${cost});`;
  const deny = (sql, message, expectedState) => assertFailed(spawnSync(psqlPath,
    psqlArgs(databaseUrl, ["--set", "VERBOSITY=verbose", "--command", sql]),
    { encoding: "utf8", env: childEnvironment() }), message, new RegExp(`ERROR:.*${expectedState}:`));

  for (const legacy of historical.legacyCommits) {
    assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, commitSql(legacy.id, legacy.cost))),
      { committed: true, replayed: true, costEventId: legacy.costId },
      "a pre-v73 zero tuple with a positive or zero cost keeps its exact raw replay");
    deny(asRoleSql("service_role", null, `SELECT public.portal_commit_ai_usage_service('${legacy.id}',1,0,${legacy.cost});`),
      "altered token tuple conflicts with the historical raw commit", "23505");
    deny(asRoleSql("service_role", null, commitSql(legacy.id, legacy.cost === "0" ? "0.01" : "0")),
      "altered reported cost conflicts with the historical raw commit", "23505");
    if (legacy.cost === "0.000003155") {
      assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, commitSql(legacy.id, "0.000003159"))).replayed, true,
        "a legacy cost equivalent at numeric(20,8) precision replays");
      deny(asRoleSql("service_role", null, commitSql(legacy.id, "0.000003166")), "changed canonical legacy cost conflicts", "23505");
    }
    for (const invalidCost of ["-0.000000001", "0.050000001"]) deny(asRoleSql("service_role", null, commitSql(legacy.id, invalidCost)),
      "original monetary bounds apply before legacy replay canonicalization", "22023");
    assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.cost_events WHERE id='${legacy.costId}';`), "1");
    assert.deepEqual(aiFinancialSnapshot(databaseUrl, [historical.tenantId]), historical.snapshot,
      "legacy raw replay/conflicts preserve complete reservations, ledger, receipts and timestamps without rewriting old evidence");
  }

  // A dollar cost alone cannot make missing token usage free against quota.
  // Reservation evidence preserves the exact cost; ledger keeps its canonical
  // rounded quantity*unit reconciliation and therefore mixed precision.
  for (const [index, cost] of ["0.05", "0", "null"].entries()) {
    const id = governanceUuid(74100 + index);
    const costId = governanceUuid(74200 + index);
    assert.equal(reserve(zero, id, costId, `ai:v73:zero-${index}`).outcome, "reserved");
    assert.equal(dispatch(id).acquired, true);
    assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, commitSql(id, cost))),
      { committed: true, replayed: false, costEventId: costId });
    const row = queryJson(databaseUrl, `SELECT jsonb_build_object(
      'input',r.actual_input_tokens,'output',r.actual_output_tokens,'reported',r.reported_cost_usd,
      'quantity',c.quantity,'unit',c.unit_cost_usd,'amount',c.amount_usd,'source',c.source,
      'reconciles',c.amount_usd=round(c.quantity*c.unit_cost_usd,8),
      'precisionEight',c.amount_usd=round(c.amount_usd,8)
    ) FROM public.ai_usage_reservations r JOIN public.cost_events c ON c.tenant_id=r.tenant_id AND c.id=r.cost_event_id WHERE r.id='${id}';`);
    assert.equal(row.input, 20000);
    assert.equal(row.output, 512);
    assert.equal(row.quantity, 20512);
    assert.equal(row.reported, cost === "null" ? null : Number(cost));
    assert.equal(row.source, cost === "null" ? "estimated" : "provider_reported");
    assert.equal(row.reconciles, true);
    assert.equal(row.precisionEight, true);
    assert.equal(row.unit, cost === "0" ? 0 : 0.0000024376);
    assert.equal(row.amount, cost === "0" ? 0 : 0.05000005,
      "20512-token envelope keeps the existing canonical unit quantization instead of fabricating exact invoice dollars");
    const snapshot = aiFinancialSnapshot(databaseUrl, [zero.tenantId]);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, commitSql(id, cost))).replayed, true,
      "the original raw zero tuple remains replayable after normalization");
    deny(asRoleSql("service_role", null, `SELECT public.portal_commit_ai_usage_service('${id}',1,0,${cost});`),
      "different token tuple conflicts with normalized commit evidence", "23505");
    const changedCost = cost === "null" ? "0" : "null";
    deny(asRoleSql("service_role", null, commitSql(id, changedCost)), "different raw reported cost conflicts", "23505");
    assert.deepEqual(aiFinancialSnapshot(databaseUrl, [zero.tenantId]), snapshot,
      "raw replay/conflict neither writes a second cost nor changes timestamps or evidence");
    assert.equal(reserve(zero, governanceUuid(74300 + index), governanceUuid(74400 + index), `ai:v73:zero-${index}`).reservationId, id,
      "begin replay retains the original reservation identity");
  }
  deny(asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '${governanceUuid(74500)}','${governanceUuid(74501)}','${zero.tenantId}','${invoice.agentId}',null,'ai:v73:cross-tenant','brain_generation',20000,512,0.05);`),
    "service boundary rejects another tenant's agent", "42501");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.ai_usage_reservations WHERE id='${governanceUuid(74500)}';`), "0");

  const precisionId = governanceUuid(74502);
  const precisionCostId = governanceUuid(74503);
  assert.equal(reserve(zero, precisionId, precisionCostId, "ai:v73:monetary-scale").outcome, "reserved");
  assert.equal(dispatch(precisionId).acquired, true);
  const beforePrecisionCommit = aiFinancialSnapshot(databaseUrl, [zero.tenantId]);
  for (const invalidCost of ["-0.000000001", "0.050000001"]) deny(asRoleSql("service_role", null, commitSql(precisionId, invalidCost)),
    "original monetary bounds are checked before rounding a new commit", "22023");
  assert.deepEqual(aiFinancialSnapshot(databaseUrl, [zero.tenantId]), beforePrecisionCommit,
    "tiny negative and fractional over-envelope costs have zero writes");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, commitSql(precisionId, "0.000003155"))).committed, true);
  const afterPrecisionCommit = aiFinancialSnapshot(databaseUrl, [zero.tenantId]);
  assert.equal(afterPrecisionCommit.reservations.find(({ id }) => id === precisionId).reported_cost_usd, 0.00000316);
  assert.equal(afterPrecisionCommit.ledger.filter(({ id }) => id === precisionCostId).length, 1);
  for (const equivalentCost of ["0.000003155", "0.000003159", "0.00000316"]) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, commitSql(precisionId, equivalentCost))).replayed, true,
      "new nine-decimal costs replay against their canonical eight-decimal storage value");
  }
  deny(asRoleSql("service_role", null, commitSql(precisionId, "0.000003166")), "a different canonical monetary value conflicts", "23505");
  for (const invalidCost of ["-0.000000001", "0.050000001"]) deny(asRoleSql("service_role", null, commitSql(precisionId, invalidCost)),
    "original monetary bounds apply before committed replay", "22023");
  assert.deepEqual(aiFinancialSnapshot(databaseUrl, [zero.tenantId]), afterPrecisionCommit,
    "canonical monetary replay/conflicts add no event or timestamp write");

  const negativeId = governanceUuid(74510);
  assert.equal(reserve(zero, negativeId, governanceUuid(74511), "ai:v73:negative-tuple").outcome, "reserved");
  assert.equal(dispatch(negativeId).acquired, true);
  deny(asRoleSql("service_role", null, `SELECT public.portal_commit_ai_usage_service('${negativeId}',-1,1,null);`),
    "negative inputs adding up to zero are not a missing-usage tuple", "55000");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.ai_usage_reservations WHERE id='${negativeId}';`), "provider_in_flight");
  for (const invalidCost of ["-0.01", "0.05000001"]) deny(asRoleSql("service_role", null, commitSql(negativeId, invalidCost)),
    "zero-tuple normalization preserves reported-cost bounds", "22023");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.ai_usage_reservations SET provider_dispatched_at=now()-interval '2 days',
    updated_at=now()-interval '2 days' WHERE id='${negativeId}';`), "age provider-in-flight fixture beyond every sweep TTL");

  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.cost_events(tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
    VALUES ('${quota.tenantId}','${governanceUuid(74600)}','openrouter','ai.v73.cap.fixture','token',479488,0,0,'estimated',now());`), "v73 exact daily quota boundary");
  const quotaId = governanceUuid(74601);
  assert.equal(reserve(quota, quotaId, governanceUuid(74602), "ai:v73:quota-zero").outcome, "reserved");
  assert.equal(dispatch(quotaId).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, commitSql(quotaId, "0.05"))).committed, true);
  const capped = reserve(quota, governanceUuid(74603), governanceUuid(74604), "ai:v73:quota-after");
  assert.equal(capped.outcome, "capped");
  assert.equal(capped.bucket, "ai_tokens_daily");
  assert.equal(capped.usage, 500000, "zero tuple with positive cost consumes its entire quota envelope");

  const unknowns = [invoice, noCharge].map((tenant, index) => ({ ...tenant,
    id: governanceUuid(74700 + index), costId: governanceUuid(74800 + index), receiptId: governanceUuid(74900 + index) }));
  for (const [index, unknown] of unknowns.entries()) {
    assert.equal(reserve(unknown, unknown.id, unknown.costId, `ai:v73:unknown-${index}`).outcome, "reserved");
    assert.equal(dispatch(unknown.id).acquired, true);
    assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_mark_ai_usage_unknown_service('${unknown.id}','v73_ambiguous_fixture');`)), "t");
    assertSucceeded(runSql(databaseUrl, `UPDATE public.ai_usage_reservations SET created_at=now()-interval '3 days',
      provider_dispatched_at=now()-interval '2 days',updated_at=now()-interval '2 days' WHERE id='${unknown.id}';`), "age ambiguous financial fixture beyond every sweep TTL");
  }
  const allTenants = [...tenants.map(({ tenantId }) => tenantId), historical.tenantId];
  const beforeSweeps = aiFinancialSnapshot(databaseUrl, allTenants);
  for (let repetition = 0; repetition < 2; repetition += 1) {
    for (const unknown of [zero, ...unknowns]) {
      for (const age of [900, 1800, 86400]) assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
        `SELECT public.portal_sweep_stale_ai_usage_unknown_service('${unknown.tenantId}',${age});`)), "0");
      assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
        `SELECT public.portal_sweep_stale_ai_usage_unknown_service('${unknown.tenantId}');`)), "0");
      assert.equal(reserve(unknown, governanceUuid(75000 + repetition), governanceUuid(75100 + repetition), `ai:v73:blocked-${repetition}`).outcome, "blocked_unknown",
        "elapsed time cannot admit another paid AI attempt");
    }
  }
  assert.deepEqual(aiFinancialSnapshot(databaseUrl, allTenants), beforeSweeps,
    "repeated explicit and reservation-triggered sweeps change no rows, timestamps, receipts or ledger entries");
  for (const invalidAge of ["null", "899", "86401"]) deny(asRoleSql("service_role", null,
    `SELECT public.portal_sweep_stale_ai_usage_unknown_service('${invoice.tenantId}',${invalidAge});`), "sweep age contract is unchanged", "22023");

  const mutationSignatures = [
    "public.portal_commit_ai_usage_service(app.uuid_v7,integer,integer,numeric)",
    "public.portal_sweep_stale_ai_usage_unknown_service(app.uuid_v7,integer)",
    "public.portal_reconcile_ai_usage_service(app.uuid_v7,app.uuid_v7,text,text,integer,integer,numeric)",
  ];
  for (const signature of mutationSignatures) {
    for (const role of ["anon", "authenticated"]) assert.equal(queryScalar(databaseUrl,
      `SELECT has_function_privilege('${role}','${signature}','EXECUTE');`), "f");
    assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('service_role','${signature}','EXECUTE');`), "t");
  }
  for (const role of ["anon", "authenticated"]) {
    const user = role === "authenticated" ? fixture.userAlpha : null;
    for (const sql of [commitSql(unknowns[0].id, "0.05"),
      `SELECT public.portal_sweep_stale_ai_usage_unknown_service('${invoice.tenantId}');`,
      `SELECT public.portal_reconcile_ai_usage_service('${unknowns[0].receiptId}','${unknowns[0].id}','provider_invoice_no_charge','invoice:v73:unauthorized');`]) {
      deny(asRoleSql(role, user, sql), "browser/anonymous caller has no financial reconciliation authority", "42501");
    }
  }
  assert.deepEqual(aiFinancialSnapshot(databaseUrl, allTenants), beforeSweeps, "invalid/unauthorized calls have zero financial side effects");

  for (const [index, unknown] of unknowns.entries()) {
    const evidence = index === 0 ? "provider_invoice_usage_confirmed" : "provider_invoice_no_charge";
    const extra = index === 0 ? ",6,4,0.000003155" : "";
    const reference = `invoice:v73:${index}`;
    const reconcileSql = `SELECT public.portal_reconcile_ai_usage_service('${unknown.receiptId}','${unknown.id}','${evidence}','${reference}'${extra});`;
    const beforeEvidence = aiFinancialSnapshot(databaseUrl, [unknown.tenantId]);
    for (const invalidCost of ["-0.000000001", "0.050000001"]) {
      deny(asRoleSql("service_role", null, `SELECT public.portal_reconcile_ai_usage_service('${unknown.receiptId}','${unknown.id}',
        '${evidence}','${reference}',${index === 0 ? "6,4" : "null,null"},${invalidCost});`),
        "real-evidence original monetary bounds are enforced before rounding", "22023");
    }
    if (index === 1) {
      for (const nonNullCost of ["0.000003155", "0.000000001", "0"]) {
        deny(asRoleSql("service_role", null, `SELECT public.portal_reconcile_ai_usage_service('${unknown.receiptId}','${unknown.id}',
          '${evidence}','${reference}',null,null,${nonNullCost});`),
          "no-charge evidence requires NULL even when the monetary value rounds to zero", "22023");
      }
    }
    assert.deepEqual(aiFinancialSnapshot(databaseUrl, [unknown.tenantId]), beforeEvidence,
      "invalid original invoice costs and no-charge payloads leave ambiguous evidence untouched");
    const result = queryJson(databaseUrl, asRoleSql("service_role", null, reconcileSql));
    assert.equal(result.reconciled, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state, index === 0 ? "committed" : "released");
    const after = aiFinancialSnapshot(databaseUrl, [unknown.tenantId]);
    assert.equal(after.receipts.length, 1);
    assert.equal(after.receipts[0].evidence, evidence);
    assert.equal(after.ledger.length, index === 0 ? 1 : 0);
    if (index === 0) {
      assert.equal(after.reservations[0].reported_cost_usd, 0.00000316);
      assert.equal(after.receipts[0].reported_cost_usd, 0.00000316);
      assert.equal(after.ledger[0].quantity, 10);
      assert.equal(after.ledger[0].amount_usd, 0.00000316);
    } else assert.equal(after.receipts[0].reported_cost_usd, null);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reconcileSql)).replayed, true);
    if (index === 0) {
      assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
        reconcileSql.replace("0.000003155", "0.000003159"))).replayed, true, "invoice costs equivalent at eight decimals replay");
      deny(asRoleSql("service_role", null, reconcileSql.replace("0.000003155", "0.000003166")),
        "changed canonical invoice cost conflicts", "23505");
    } else {
      deny(asRoleSql("service_role", null, `SELECT public.portal_reconcile_ai_usage_service('${unknown.receiptId}','${unknown.id}',
        '${evidence}','${reference}',null,null,0.000000001);`),
        "no-charge receipt NULL remains distinct from a monetary value rounded to zero", "23505");
    }
    for (const invalidCost of ["-0.000000001", "0.050000001"]) deny(asRoleSql("service_role", null,
      `SELECT public.portal_reconcile_ai_usage_service('${unknown.receiptId}','${unknown.id}','${evidence}',
        '${reference}',${index === 0 ? "6,4" : "null,null"},${invalidCost});`), "original cost bounds remain effective on receipt replay", "22023");
    deny(asRoleSql("service_role", null, reconcileSql.replace(reference, `${reference}:changed`)), "conflicting invoice/no-charge receipt is immutable", "23505");
    assert.deepEqual(aiFinancialSnapshot(databaseUrl, [unknown.tenantId]), after,
      "real-evidence replay/conflict has exactly one receipt and no timestamp/ledger rewrite");
    const nextId = governanceUuid(75200 + index);
    assert.equal(reserve(unknown, nextId, governanceUuid(75300 + index), `ai:v73:resolved-${index}`).outcome, "reserved",
      "only real service evidence restores AI admission");
  }
  deny(asRoleSql("service_role", null, `SELECT public.portal_reconcile_ai_usage_service(
    '${governanceUuid(75400)}','${historical.reservationId}','provider_invoice_usage_confirmed','invoice:v73:historical',6,4,0.005);`),
    "historical timeout receipt cannot be silently overwritten by a later invoice", "23505");
  deny(asRoleSql("service_role", null, `SELECT public.portal_reconcile_ai_usage_service(
    '${governanceUuid(75401)}','${unknowns[0].id}','timeout_assumed_max','timeout:v73:forged',20000,512,0.05);`),
    "real-evidence RPC cannot create a new timeout receipt", "22023");
  assertFailed(runSql(databaseUrl, `UPDATE public.cost_events SET amount_usd=0 WHERE id='${historical.costId}';`),
    "historical cost event remains append-only even for the fixture superuser");
  assert.deepEqual(aiFinancialSnapshot(databaseUrl, [historical.tenantId]), historical.snapshot,
    "historical synthetic settlement is preserved, not retrospectively certified or reconciled");
}

// D-V2-179: `portal_set_agent_video_config` tinha zero chamadores em todo o
// repositorio e estava duas migrations atrasada em relacao ao schema que ela
// mesma escreve (sem replica_id, sem closer_vertical, sem spoken_languages, e
// language travado em portuguese/english). Esta fase prova que a assinatura
// nova de fato persiste os quatro campos e recusa exatamente o que a tabela
// recusaria, em vez de deixar a constraint estourar sem contexto pro
// self-service.
function assertAgentVideoConfigSelfServicePhase(databaseUrl) {
  const agentId = "019f0000-0000-7000-8000-000000001680";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
    VALUES ('${fixture.tenantAlpha}','${agentId}','Video config self-service fixture','sales','active','default');
  `), "self-service video config fixture");

  const setConfig = (personaId, replicaId, language, spokenLanguages, closerVertical) => asRoleSql(
    "authenticated", fixture.userAlpha,
    `SELECT public.portal_set_agent_video_config('${agentId}','${personaId}',${replicaId === null ? "null" : `'${replicaId}'`},'${language}',${spokenLanguages === null ? "null" : `array[${spokenLanguages.map((l) => `'${l}'`).join(",")}]`},'${closerVertical}');`,
  );

  // 1) tenant_operator (nao tenant_admin) nao pode configurar video de ninguem.
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.user_tenant_memberships SET role='tenant_operator' WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';`),
    "rebaixa para tenant_operator");
  assertFailed(runSql(databaseUrl, setConfig("p000000fixture", null, "english", null, "metodo_silva")),
    "tenant_operator nao pode configurar video do agente");
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.user_tenant_memberships SET role='tenant_admin' WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';`),
    "restaura tenant_admin");

  // 2) 'spanish' e vocabulario valido desde a 0066 mas a RPC antiga so aceitava
  // portuguese/english. Se isto falhar, a RPC ainda esta atras do schema.
  // replica_id tambem precisa ser aceito: a RPC antiga sempre zerava essa
  // coluna, entao um agente configurado por replica nunca era alcancavel por
  // aqui.
  assertSucceeded(runSql(databaseUrl, setConfig("p000000fixture", "r000000fixture", "spanish", ["spanish", "english"], "life_insurance_qualification")),
    "tenant_admin configura persona, replica, idioma e vertical regulada");

  const config = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_agent_video_config('${agentId}');`));
  assert.equal(config.persona_id, "p000000fixture");
  assert.equal(config.replica_id, "r000000fixture");
  assert.equal(config.language, "spanish");
  assert.deepEqual(config.spoken_languages, ["spanish", "english"]);
  assert.equal(config.closer_vertical, "life_insurance_qualification");

  // 3) A RPC precisa recusar o mesmo que a constraint da tabela recusaria
  // (idioma de abertura fora do array falado), com mensagem legivel em vez de
  // um erro de constraint cru.
  assertFailed(runSql(databaseUrl, setConfig("p000000fixture", null, "portuguese", ["spanish", "english"], "metodo_silva")),
    "idioma de abertura fora dos idiomas falados e recusado pela RPC");

  // 4) Vertical desconhecida e recusada antes de tocar a tabela.
  assertFailed(runSql(databaseUrl, setConfig("p000000fixture", null, "english", null, "recruitment_generico")),
    "closer_vertical desconhecido e recusado");

  // 5) Reconfigurar e upsert: a segunda chamada substitui a primeira, nao
  // acumula linha nova.
  assertSucceeded(runSql(databaseUrl, setConfig("p000000outro", null, "english", null, "metodo_silva")),
    "reconfigurar substitui a config anterior");
  const reconfigured = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_agent_video_config('${agentId}');`));
  assert.equal(reconfigured.persona_id, "p000000outro");
  assert.equal(reconfigured.replica_id, null, "reconfigurar sem replica_id zera a replica anterior");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.agent_video_config WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${agentId}';`),
    "1", "reconfigurar e upsert, nao acumula linha");

  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.agents WHERE tenant_id='${fixture.tenantAlpha}' AND id='${agentId}';`),
    "self-service video config cleanup");
}

// ADR-040: cobranca do cliente final via Stripe Connect Standard. Prova a
// aprovacao humana obrigatoria de ponta a ponta (pending_approval nunca
// chama a Stripe), as recusas declaradas de reserva (checkout desligado por
// agente, conta Stripe nao conectada) e o ciclo completo aprovar->dispatch->
// commit->webhook. Cria seu proprio agente/sessao fixture (mesmo padrao de
// assertAgentVideoConfigSelfServicePhase acima) pra nao depender do estado
// que outras fases ja deixaram em tenantAlpha/agentAlpha.
async function assertVideoAssetAssignmentGovernancePhase(databaseUrl) {
  const ids = [1701, 1702, 1703, 1704].map((offset) => governanceUuid(offset));
  const persona = "p0072fixture";
  const replica = "r0072fixture";
  const governedMessage = /video asset assignment requires governed provisioning/;
  const sqlText = (value) => value === null ? "null" : `'${sqlLiteral(value)}'`;
  const invoke = (agentId, personaId, replicaId, language = "spanish", spoken = "array['spanish','english']", vertical = "life_insurance_qualification") =>
    `SELECT public.portal_set_agent_video_config('${agentId}',${sqlText(personaId)},${sqlText(replicaId)},${sqlText(language)},${spoken},${sqlText(vertical)});`;
  const asAdmin = (sql) => asRoleSql("authenticated", fixture.userAlpha, sql);
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 72);
  assert.equal(capabilities.videoAssetAssignmentGoverned, true);
  assert.equal(capabilities.dataGovernanceCanonicalContractsReady, false);
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id) VALUES
      ${ids.map((agentId, index) => `('${fixture.tenantAlpha}','${agentId}','Video governance fixture ${index}','sales','active','default')`).join(",")};
    INSERT INTO public.agent_video_config(tenant_id,agent_id,tavus_persona_id,tavus_replica_id,language,presentation_kind) VALUES
      ('${fixture.tenantAlpha}','${ids[0]}','${persona}','${replica}','english','platform'),
      ('${fixture.tenantAlpha}','${ids[1]}','${persona}',null,'english','sales'),
      ('${fixture.tenantAlpha}','${ids[2]}',null,'${replica}','english','sales');
  `), "seed existing, null-replica, replica-only and unconfigured bindings");
  const countBefore = queryScalar(databaseUrl,
    `SELECT count(*) FROM public.agent_video_config WHERE tenant_id='${fixture.tenantAlpha}';`);
  for (const [agentId, personaId, replicaId] of [[ids[0], persona, replica], [ids[1], persona, null], [ids[2], null, replica]]) {
    assertSucceeded(runSql(databaseUrl, asAdmin(invoke(agentId, personaId, replicaId))),
      "unchanged assets allow language and vertical preferences, including null IDs");
    const row = queryJson(databaseUrl, `SELECT jsonb_build_object('persona',tavus_persona_id,'replica',tavus_replica_id,
      'language',language,'spoken',spoken_languages,'vertical',closer_vertical,'kind',presentation_kind)
      FROM public.agent_video_config WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${agentId}';`);
    assert.deepEqual(row, { persona: personaId, replica: replicaId, language: "spanish", spoken: ["spanish", "english"],
      vertical: "life_insurance_qualification", kind: agentId === ids[0] ? "platform" : "sales" });
  }
  for (const [agentId, personaId, replicaId] of [
    [ids[0], "pforeignasset", replica], [ids[0], persona, "rforeignasset"],
    [ids[0], null, replica], [ids[0], persona, null], [ids[1], persona, replica],
    [ids[2], persona, replica], [ids[3], persona, replica], [ids[3], null, null],
  ]) {
    const sql = invoke(agentId, personaId, replicaId);
    assertFailed(runSql(databaseUrl, asAdmin(sql)), "asset changes and new bindings require governed provisioning", governedMessage);
    const perform = sql.replace(/^SELECT /, "PERFORM ");
    assertSucceeded(runSql(databaseUrl, asAdmin(`DO $denial$ BEGIN
      BEGIN ${perform} RAISE EXCEPTION 'expected SQLSTATE 42501';
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END $denial$;`)), "asset assignment denies specifically with SQLSTATE 42501");
  }
  assertFailed(runSql(databaseUrl, asAdmin(invoke(fixture.agentBeta, persona, replica))),
    "an administrator cannot edit another tenant's asset binding", /agent not found for this account/);
  assertFailed(runSql(databaseUrl, `BEGIN;
    UPDATE public.user_tenant_memberships SET role='tenant_operator' WHERE user_id='${fixture.userAlpha}';
    ${asAdmin(invoke(ids[0], persona, replica))}
  `), "tenant_operator cannot edit even unchanged assets", /only a tenant_admin/);
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", null, invoke(ids[0], persona, replica))),
    "a missing authenticated identity cannot edit preferences", /authentication required/);
  assertFailed(runSql(databaseUrl, asAdmin(invoke(ids[0], persona, replica, null, "null"))),
    "null language is rejected without changing assets", /language must be/);
  assertFailed(runSql(databaseUrl, asAdmin(invoke(ids[0], persona, replica, "english", "array['spanish']"))),
    "opening language must be recognized", /spoken_languages must have/);
  for (const role of ["anon", "authenticated", "service_role"]) {
    assert.equal(queryScalar(databaseUrl, `SELECT has_table_privilege('${role}','public.agent_video_config','INSERT')
      OR has_table_privilege('${role}','public.agent_video_config','UPDATE')
      OR has_table_privilege('${role}','public.agent_video_config','DELETE');`), "f", `${role} has no direct asset mutation ACL`);
    assertFailed(runSql(databaseUrl, asRoleSql(role, role === "authenticated" ? fixture.userAlpha : null,
      `UPDATE public.agent_video_config SET tavus_persona_id='pforeignasset' WHERE agent_id='${ids[0]}';`)),
    "direct asset assignment is denied", /permission denied/);
  }
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.agent_video_config WHERE tenant_id='${fixture.tenantAlpha}';`), countBefore,
  "no denied request creates a video binding");

  const barrier = "video-asset-v72-race";
  const owner = runSqlAsync(databaseUrl, `BEGIN;
    UPDATE public.agent_video_config SET tavus_replica_id='r0072changed' WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${ids[0]}';
    SELECT pg_advisory_xact_lock(72001);
    DO $barrier$ DECLARE deadline timestamptz:=clock_timestamp()+interval '5 seconds'; BEGIN LOOP
      EXIT WHEN EXISTS(SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${barrier}');
      IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'asset race barrier timeout'; END IF;
      PERFORM pg_sleep(0.01);
    END LOOP; END $barrier$; COMMIT;`);
  let editor;
  try {
    await waitForAdvisoryLockHolder(databaseUrl, 72001);
    editor = runSqlAsync(databaseUrl, `SET application_name='video_asset_stale_edit'; ${asAdmin(invoke(ids[0], persona, replica))}`);
    await waitForBlockedApplicationLocks(databaseUrl, ["video_asset_stale_edit"]);
    assertSucceeded(runSql(databaseUrl, `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES('${barrier}');`),
      "release the concurrent privileged provisioning write");
    assertSucceeded(await owner, "platform write establishes the new asset identity");
    assertFailed(await editor, "FOR UPDATE rechecks IDs after a concurrent binding change", governedMessage);
    assert.equal(queryScalar(databaseUrl, `SELECT tavus_replica_id FROM public.agent_video_config
      WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${ids[0]}';`), "r0072changed",
    "the stale preference call cannot overwrite concurrent provisioning");
  } finally {
    runSql(databaseUrl, `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES('${barrier}') ON CONFLICT DO NOTHING;`);
    await Promise.allSettled([owner, ...(editor ? [editor] : [])]);
    runSql(databaseUrl, `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${barrier}';`);
  }
  assertSucceeded(runSql(databaseUrl, `DELETE FROM public.agents WHERE tenant_id='${fixture.tenantAlpha}' AND id IN (${ids.map((id) => `'${id}'`).join(",")});`),
    "clean isolated video governance fixtures");
}

function assertBusinessActionCheckoutStripeConnectPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 69, "0069 enables the ADR-040 checkout via Stripe Connect contract");
  for (const capability of ["businessActionCheckoutConnections", "businessActionCheckoutProducts", "businessActionCheckoutReservations", "businessActionCheckoutStripeEventReceipts"]) {
    assert.equal(capabilities[capability], true, capability);
  }

  let seq = 0xb0000;
  const nextId = () => `019f0000-0000-7000-8000-${(seq++).toString(16).padStart(12, "0")}`;
  let fpSeq = 0;
  const nextFingerprint = () => (fpSeq++).toString(16).padStart(64, "0");
  let evtSeq = 0;
  const nextEventId = () => `evt_checkoutharness${(evtSeq++).toString(16)}`;

  const agentId = nextId();
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
    VALUES ('${fixture.tenantAlpha}','${agentId}','Checkout harness fixture','sales','active','default');
  `), "checkout fixture agent");

  const session = nextId();
  const presenter = nextId();
  assertSucceeded(runSql(databaseUrl, businessActionSessionFixtureSql(fixture.tenantAlpha, agentId, session, presenter, "delivered", "granted")), "checkout session fixture");

  const admitAction = (overrides = {}) => {
    const p = { grantId: nextId(), tenantId: fixture.tenantAlpha, agentId, sessionId: session, presenterId: presenter, actionKind: "request_checkout", fingerprint: nextFingerprint(), generation: 0, ...overrides };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_admit_business_action_service(
      '${p.grantId}','${p.tenantId}','${p.agentId}','${p.sessionId}','${p.presenterId}','${p.actionKind}','${p.fingerprint}',${p.generation}
    );`));
  };
  const reserve = (overrides = {}) => {
    const p = {
      reservationId: nextId(), receiptId: nextId(), grantId: null, tenantId: fixture.tenantAlpha, agentId, sessionId: session, presenterId: presenter,
      productId: "harness_kit", idempotencyKey: `harness-idem-${nextId()}`, quantity: 1, contactEmail: null, ...overrides,
    };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reserve_business_checkout_service(
      '${p.reservationId}','${p.receiptId}','${p.grantId}','${p.tenantId}','${p.agentId}','${p.sessionId}','${p.presenterId}',
      '${sqlLiteral(p.productId)}','${sqlLiteral(p.idempotencyKey)}',${p.quantity},${p.contactEmail === null ? "null" : `'${sqlLiteral(p.contactEmail)}'`}
    );`));
  };
  const approve = (overrides = {}) => {
    const p = { tenantId: fixture.tenantAlpha, reservationId: null, actorId: fixture.actorAlpha, contactEmail: null, ...overrides };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_approve_business_checkout_service(
      '${p.tenantId}','${p.reservationId}','${p.actorId}',${p.contactEmail === null ? "null" : `'${sqlLiteral(p.contactEmail)}'`}
    );`));
  };
  const reject = (overrides = {}) => {
    const p = { tenantId: fixture.tenantAlpha, reservationId: null, actorId: fixture.actorAlpha, reason: null, ...overrides };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reject_business_checkout_service(
      '${p.tenantId}','${p.reservationId}','${p.actorId}',${p.reason === null ? "null" : `'${sqlLiteral(p.reason)}'`}
    );`));
  };
  const dispatch = (reservationId) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_dispatch_business_checkout_reservation_service('${fixture.tenantAlpha}','${reservationId}');`));
  const commit = (reservationId, sessionSuffix) => queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_commit_business_checkout_reservation_service(
    '${fixture.tenantAlpha}','${reservationId}','cs_test_harness${sessionSuffix}','https://checkout.stripe.com/harness/${sessionSuffix}'
  );`));
  const release = (reservationId, evidence) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_business_checkout_reservation_service('${fixture.tenantAlpha}','${reservationId}','${evidence}');`));

  const setCheckoutEnabled = (enabled, autoConfirm = false) => assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_set_business_action_agent_settings_service('${fixture.tenantAlpha}','${fixture.actorAlpha}','${agentId}',${autoConfirm},${enabled});`)),
    `set checkout_enabled=${enabled}`);

  // 1) Nao conectado ainda: reserva recusa declarado, nunca chama a Stripe.
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_stripe_connect_status_service('${fixture.tenantAlpha}');`)).outcome, "not_connected");
  setCheckoutEnabled(true);
  const grantBeforeConnect = admitAction();
  assert.equal(grantBeforeConnect.outcome, "issued");
  const reserveBeforeConnect = reserve({ grantId: grantBeforeConnect.grantId });
  assert.equal(reserveBeforeConnect.outcome, "rejected");
  assert.equal(reserveBeforeConnect.reason, "stripe_not_connected");

  // 2) Conecta, mas checkout_enabled=false pro agente: outra recusa declarada.
  const connectId = nextId();
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_stripe_connect_service('${connectId}','${fixture.tenantAlpha}','${fixture.actorAlpha}','acct_harnessstripe001');`)).outcome, "connected");

  // 2a) portal_resolve_stripe_connect_tenant_service: o account.updated da
  // Stripe nao carrega tenant_id nenhum, entao o webhook precisa resolver o
  // tenant so a partir do stripe_account_id. Achado/consertado nesta rodada:
  // a migration original nao tinha esse RPC nem a constraint unique que o
  // sustenta.
  assert.deepEqual(
    queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_resolve_stripe_connect_tenant_service('acct_harnessstripe001');")),
    { outcome: "found", tenantId: fixture.tenantAlpha },
  );
  assert.equal(
    queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_resolve_stripe_connect_tenant_service('acct_doesnotexist001');")).outcome,
    "not_found",
  );

  // 2b) A mesma conta Stripe nao pode ficar conectada a dois tenants: sem
  // isto, a resolucao de tenant por account.updated ficaria ambigua e um
  // tenant poderia acabar recebendo eventos assinados de conta alheia. A
  // constraint unique(stripe_account_id) faz o RPC falhar fechado com um
  // outcome legivel, nunca uma excecao crua de violacao de constraint.
  const crossTenantUserId = "10000000-0000-4000-8000-00000000b001";
  const crossTenantId = "019f0000-0000-7000-8000-00000000b002";
  const crossTenantActorId = "019f0000-0000-7000-8000-00000000b003";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email) VALUES ('${crossTenantUserId}','checkout-cross-tenant-harness@example.test');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${crossTenantId}','checkout-cross-tenant-harness','Checkout Cross Tenant Harness','active','local','pt','America/Sao_Paulo');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role) VALUES ('${crossTenantUserId}','${crossTenantId}','${crossTenantActorId}','tenant_admin');
  `), "isolated cross-tenant stripe connect harness fixture");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_stripe_connect_service('${nextId()}','${crossTenantId}','${crossTenantActorId}','acct_harnessstripe001');`)).outcome,
    "account_already_connected_elsewhere");
  // A conexao original do tenantAlpha continua intacta, sem efeito colateral do conflito.
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_stripe_connect_status_service('${fixture.tenantAlpha}');`)).stripeAccountId, "acct_harnessstripe001");

  setCheckoutEnabled(false);
  const grantDisabled = admitAction();
  const reserveDisabled = reserve({ grantId: grantDisabled.grantId });
  assert.equal(reserveDisabled.outcome, "rejected");
  assert.equal(reserveDisabled.reason, "checkout_disabled_for_agent");
  setCheckoutEnabled(true);

  // 3) account.updated ainda nao chegou: charges_enabled=false, mas o
  // status de conexao em si ja e 'connected' -- so reserva recusa por
  // catalogo vazio agora (product_not_found), nao por stripe_not_connected.
  const grantNoProduct = admitAction();
  const reserveNoProduct = reserve({ grantId: grantNoProduct.grantId, productId: "does_not_exist" });
  assert.equal(reserveNoProduct.outcome, "rejected");
  assert.equal(reserveNoProduct.reason, "product_not_found");

  // 4) sincroniza account.updated e cadastra o catalogo.
  const syncFp = nextFingerprint();
  const syncEventId = nextEventId();
  const syncResult = queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_sync_stripe_connect_capabilities_service(
    '${syncEventId}','${fixture.tenantAlpha}','acct_harnessstripe001','${syncFp}',true,true,true
  );`));
  assert.equal(syncResult.outcome, "synced");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_stripe_connect_status_service('${fixture.tenantAlpha}');`)).chargesEnabled, true);
  // Replay do mesmo event_id nunca aplica duas vezes.
  const syncReplay = queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_sync_stripe_connect_capabilities_service(
    '${syncEventId}','${fixture.tenantAlpha}','acct_harnessstripe001','${syncFp}',true,true,true
  );`));
  assert.equal(syncReplay.outcome, "duplicate_event");

  const productId = nextId();
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_upsert_business_checkout_product_service(
    '${productId}','${fixture.tenantAlpha}','${fixture.actorAlpha}','harness_kit','Harness onboarding kit','price_harnesskit001',9900,3
  );`)).outcome, "saved");

  // 5) Caminho feliz: reserve -> pending_approval (nunca toca a Stripe) ->
  // approve -> reserved -> dispatch -> provider_in_flight -> commit ->
  // committed -> webhook checkout.session.completed -> payment_completed.
  const happyGrant = admitAction();
  const happyReserve = reserve({ grantId: happyGrant.grantId, contactEmail: "prospect@example.test" });
  assert.equal(happyReserve.outcome, "pending_approval");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${happyReserve.reservationId}';`), "pending_approval");
  assert.equal(queryScalar(databaseUrl, `SELECT stripe_checkout_session_id FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${happyReserve.reservationId}';`), "",
    "pending_approval never touches the Stripe checkout session column");
  const happyReceiptOutcome = queryScalar(databaseUrl, `SELECT outcome FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${happyGrant.grantId}';`);
  assert.equal(happyReceiptOutcome, "pending_approval", "the grant's one receipt is written as pending_approval at reserve time, per Art. 7");

  const happyApprove = approve({ reservationId: happyReserve.reservationId });
  assert.equal(happyApprove.outcome, "approved");
  const happyDispatch = dispatch(happyReserve.reservationId);
  assert.equal(happyDispatch.acquired, true);
  // O snapshot completo precisa vir junto da fence: sem ele a aplicacao nao
  // tem como montar createConnectedAccountCheckoutSession sem uma segunda
  // leitura que reabriria a corrida que o "for update" fecha.
  assert.equal(happyDispatch.reservationId, happyReserve.reservationId);
  assert.equal(happyDispatch.productId, "harness_kit");
  assert.equal(happyDispatch.displayName, "Harness onboarding kit");
  assert.equal(happyDispatch.quantity, 1);
  assert.equal(happyDispatch.unitAmountCents, 9900);
  assert.equal(happyDispatch.currency, "usd");
  assert.equal(happyDispatch.stripePriceId, "price_harnesskit001");
  assert.equal(happyDispatch.stripeAccountId, "acct_harnessstripe001");
  assert.equal(happyDispatch.contactEmail, "prospect@example.test");
  const redispatch = dispatch(happyReserve.reservationId);
  assert.equal(redispatch.acquired, false, "a fence ja foi adquirida uma vez; um segundo dispatch nunca reabre provider_in_flight");
  assert.equal(redispatch.state, "provider_in_flight");
  const happyCommit = commit(happyReserve.reservationId, "happy001");
  assert.equal(happyCommit.outcome, "succeeded");
  assert.equal(queryScalar(databaseUrl, `SELECT outcome FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${happyGrant.grantId}';`), "pending_approval",
    "committing never rewrites the grant's one receipt -- request_checkout's receipt never reaches succeeded");

  const webhookFp = nextFingerprint();
  const webhookEventId = nextEventId();
  const webhookResult = queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_business_checkout_connect_event_service(
    '${webhookEventId}','checkout.session.completed','${fixture.tenantAlpha}','${happyReserve.reservationId}','acct_harnessstripe001','${webhookFp}',
    'pi_harness001','ch_harness001',9900
  );`));
  assert.equal(webhookResult.outcome, "payment_completed");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${happyReserve.reservationId}';`), "payment_completed");
  // Replay do mesmo evento nunca reaplica.
  const replayResult = queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_business_checkout_connect_event_service(
    '${webhookEventId}','checkout.session.completed','${fixture.tenantAlpha}','${happyReserve.reservationId}','acct_harnessstripe001','${webhookFp}',
    'pi_harness001','ch_harness001',9900
  );`));
  assert.equal(replayResult.outcome, "duplicate_event");

  // 5b) O account que a Stripe manda no evento precisa bater com o
  // stripe_account_id snapshotado na propria reserva, ou o evento e
  // rejeitado (ADR-040). Reserva propria dedicada, comitada mas ainda sem
  // webhook aplicado, pra provar que um account errado nao muda o estado
  // e que o mesmo evento com o account certo em seguida aplica normalmente.
  const mismatchGrant = admitAction();
  const mismatchReserve = reserve({ grantId: mismatchGrant.grantId, contactEmail: "mismatch@example.test" });
  approve({ reservationId: mismatchReserve.reservationId });
  dispatch(mismatchReserve.reservationId);
  commit(mismatchReserve.reservationId, "mismatch001");
  const mismatchResult = queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_business_checkout_connect_event_service(
    '${nextEventId()}','checkout.session.completed','${fixture.tenantAlpha}','${mismatchReserve.reservationId}','acct_someoneelsesaccount','${nextFingerprint()}',
    'pi_harnessmismatch001','ch_harnessmismatch001',9900
  );`));
  assert.equal(mismatchResult.outcome, "ignored_account_mismatch");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${mismatchReserve.reservationId}';`), "committed",
    "a mismatched connected account id must never move the reservation off committed");
  const mismatchThenCorrect = queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_business_checkout_connect_event_service(
    '${nextEventId()}','checkout.session.completed','${fixture.tenantAlpha}','${mismatchReserve.reservationId}','acct_harnessstripe001','${nextFingerprint()}',
    'pi_harnessmismatch001','ch_harnessmismatch001',9900
  );`));
  assert.equal(mismatchThenCorrect.outcome, "payment_completed", "the same reservation applies normally once the event carries the account it was actually dispatched to");

  // 5c) portal_release_business_checkout_reservation_service: dois momentos
  // possiveis, cada um com seu proprio state exigido. product_deactivated/
  // stripe_disconnected sao pre-dispatch (state=reserved). price_preflight_failed
  // e a unica evidencia pos-dispatch aceita (state=provider_in_flight),
  // porque o preflight de preco vivo roda depois da fence, antes de
  // qualquer chamada de rede a Stripe -- um desfecho declarado, nunca
  // "unknown".
  const preDispatchGrant = admitAction();
  const preDispatchReserve = reserve({ grantId: preDispatchGrant.grantId, contactEmail: "predispatch@example.test" });
  approve({ reservationId: preDispatchReserve.reservationId });
  const preDispatchRelease = release(preDispatchReserve.reservationId, "product_deactivated");
  assert.equal(preDispatchRelease.outcome, "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${preDispatchReserve.reservationId}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT release_evidence FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${preDispatchReserve.reservationId}';`), "product_deactivated");
  // Releasing again is idempotent, not an error.
  assert.equal(release(preDispatchReserve.reservationId, "stripe_disconnected").outcome, "released");

  // price_preflight_failed on a merely-reserved row (fence never acquired) is refused: not_releasable, never silently downgraded to the pre-dispatch path.
  const wrongStateGrant = admitAction();
  const wrongStateReserve = reserve({ grantId: wrongStateGrant.grantId, contactEmail: "wrongstate@example.test" });
  approve({ reservationId: wrongStateReserve.reservationId });
  const wrongStateRelease = release(wrongStateReserve.reservationId, "price_preflight_failed");
  assert.equal(wrongStateRelease.outcome, "not_releasable");
  assert.equal(wrongStateRelease.state, "reserved");

  // Symmetrically: a pre-dispatch evidence reason against a provider_in_flight row is also refused.
  const postDispatchGrant = admitAction();
  const postDispatchReserve = reserve({ grantId: postDispatchGrant.grantId, contactEmail: "postdispatch@example.test" });
  approve({ reservationId: postDispatchReserve.reservationId });
  dispatch(postDispatchReserve.reservationId);
  assert.equal(release(postDispatchReserve.reservationId, "product_deactivated").outcome, "not_releasable");
  const postDispatchRelease = release(postDispatchReserve.reservationId, "price_preflight_failed");
  assert.equal(postDispatchRelease.outcome, "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${postDispatchReserve.reservationId}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT release_evidence FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${postDispatchReserve.reservationId}';`), "price_preflight_failed");
  // A released reservation never re-enters the flow: dispatch refuses to re-acquire the fence.
  assert.equal(dispatch(postDispatchReserve.reservationId).acquired, false);

  // 5d) An undeclared evidence string is rejected before touching any row.
  const invalidEvidence = runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_business_checkout_reservation_service('${fixture.tenantAlpha}','${wrongStateReserve.reservationId}','not_a_real_reason');`));
  assert.equal(invalidEvidence.status, 1, "an undeclared evidence string must raise, not silently succeed");
  assert.match(invalidEvidence.stderr, /checkout release requires declared post-approval evidence/);

  // 6) Caminho de rejeicao: tenant_admin rejeita, nunca toca a Stripe.
  const rejectGrant = admitAction();
  const rejectReserve = reserve({ grantId: rejectGrant.grantId, contactEmail: "prospect-reject@example.test" });
  assert.equal(rejectReserve.outcome, "pending_approval");
  const rejected = reject({ reservationId: rejectReserve.reservationId, reason: "prospect decided not to buy" });
  assert.equal(rejected.outcome, "rejected");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${rejectReserve.reservationId}';`), "rejected");
  assert.equal(queryScalar(databaseUrl, `SELECT stripe_checkout_session_id FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${rejectReserve.reservationId}';`), "");
  // Rejeitar de novo e idempotente, nao um erro.
  assert.equal(reject({ reservationId: rejectReserve.reservationId }).outcome, "already_rejected");
  // Aprovar uma reserva ja rejeitada e recusado, nunca some silenciosamente pro estado reserved.
  assert.equal(approve({ reservationId: rejectReserve.reservationId }).outcome, "already_rejected");

  // 7) contact_email ausente na call inteira: aprovacao exige o parametro.
  const noEmailGrant = admitAction();
  const noEmailReserve = reserve({ grantId: noEmailGrant.grantId });
  assert.equal(noEmailReserve.outcome, "pending_approval");
  assert.equal(queryScalar(databaseUrl, `SELECT contact_email FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${noEmailReserve.reservationId}';`), "");
  assert.equal(approve({ reservationId: noEmailReserve.reservationId }).outcome, "contact_email_required");
  assert.equal(approve({ reservationId: noEmailReserve.reservationId, contactEmail: "late-capture@example.test" }).outcome, "approved");

  // 8) Expiracao: uma reserva pending_approval com approval_expires_at no
  // passado (forcado direto na tabela, o worker real nunca antecipa) vira
  // approval_expired pela varredura, nunca toca a Stripe.
  const expireGrant = admitAction();
  const expireReserve = reserve({ grantId: expireGrant.grantId, contactEmail: "expire@example.test" });
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.portal_business_action_checkout_reservations SET approval_expires_at=now()-interval '1 minute' WHERE tenant_id='${fixture.tenantAlpha}' AND id='${expireReserve.reservationId}';`),
    "force pending_approval into the past for the expiry sweep");
  const expiredCount = queryScalar(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_expire_pending_business_checkout_reservations_service(500);"));
  assert.ok(Number(expiredCount) >= 1, "the expiry sweep must expire at least the one reservation this test forced into the past");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND id='${expireReserve.reservationId}';`), "approval_expired");
  assert.equal(approve({ reservationId: expireReserve.reservationId }).outcome, "approval_expired");

  // 9) Idempotencia: repetir a mesma reserva (mesmo grantId) nunca cria uma
  // segunda linha. O outcome devolvido e sempre o do receipt (pending_approval,
  // travado pra sempre nesta acao, ADR-040 "Aprovacao humana do tenant"),
  // mesmo que a propria reserva ja tenha avancado ate payment_completed: o
  // receipt nunca e reescrito, so a reserva carrega o desfecho real.
  const replayReserve = reserve({ grantId: happyGrant.grantId, contactEmail: "prospect@example.test" });
  assert.equal(replayReserve.outcome, "pending_approval", "replaying reserve on an already-resolved grant returns the receipt's own frozen outcome, never a state read off the reservation");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${happyGrant.grantId}';`), "1");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_checkout_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${happyGrant.grantId}';`), "payment_completed",
    "the reservation itself still correctly shows the real, current state");

  // No cleanup DELETE here on purpose: every checkout table uses "on delete
  // restrict" against agents (same as the grants/receipts/leads/calendar
  // tables this fixture also wrote through), so deleting the fixture agent
  // would fail against its own reservations/products/settings rows. The
  // ephemeral harness database is discarded at the end of the whole run
  // anyway; assertBusinessActionCalendarScheduling's shared tenantAlpha/
  // agentAlpha fixture is never deleted for the same reason.
}

function assertMigrationReceiptLineage(databaseUrl, skippedVersions = new Set()) {
  const expected = supabaseMigrationInventory().map((filename, index) => (
    skippedVersions.has(index + 1) ? null : `${index + 1}|${filename}|${migrationChecksum(filename)}`
  )).filter((row) => row !== null);
  const actual = queryRows(databaseUrl, `
    SELECT version::text || '|' || filename || '|' || checksum_sha256
    FROM public.axtro_supabase_test_migrations
    ORDER BY version;
  `);
  assert.deepEqual(actual, expected, "migration receipts preserve exact name, checksum and numeric order");
}

function assertSchemaLineageCapabilities(databaseUrl, expectedVersion, expected) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, expectedVersion);
  for (const capability of [
    "portalTextPreviewAdmission",
    "portalTextPreviewTurnFence",
    "portalTextPreviewEgressAuthorization",
    "portalTextPreviewProviderFailureReceipt",
    "portalTextTranscriptOptIn",
    "portalTextPreviewCleanup",
    "portalTextPreviewCanonicalOutbox",
    "portalTextPreviewSecurityBoundary",
    "legacyAuthenticatedChatTranscriptWriterAvailable",
  ]) assert.equal(capabilities[capability] === true, expected.textPreview, capability);
  assert.equal(capabilities.meetingTerminalNotificationClaim === true, expected.terminalNotification);
  if (expected.businessActions) {
    for (const capability of [
      "businessActionKillSwitches",
      "businessActionGrants",
      "businessActionReceipts",
      "businessActionLeads",
      "businessActionProposals",
      "businessActionCalendarReservations",
      "businessActionCalendarConnections",
      "businessActionCalendarCredentialRead",
      "businessActionLiveCallContext",
      "businessActionEmailLengthBound",
    ]) assert.equal(capabilities[capability], true, capability);
  }
}

function assertDataGovernanceDispositionPhase(databaseUrl, v58Capabilities) {
  assert.equal(queryScalar(databaseUrl, "SELECT app.data_legal_hold_authorities_ready();"), "f",
    "legal hold admission must fail closed before independent authority keys are provisioned");
  provisionGovernanceAttestationAuthorities(databaseUrl);
  const capabilities = queryJson(databaseUrl, asRoleSql(
    "service_role",
    null,
    "SELECT public.portal_schema_capabilities_service();",
  ));
  assert.equal(capabilities.version, 59);
  for (const [key, value] of Object.entries(v58Capabilities)) {
    if (key === "version") continue;
    assert.deepEqual(capabilities[key], value, `v59 must preserve the v58 capability ${key}`);
  }
  assert.equal(capabilities.dataGovernanceProfile, "data_governance_disposition@1.0.0");
  // Na ordem real de produção a 0065 (google_calendar_oauth_states) já existe quando a 0059
  // entra, e a tabela só é catalogada pela 0070. Até lá o catálogo é incompleto de propósito.
  assert.equal(capabilities.dataGovernanceCatalogComplete, !hostedOrder,
    hostedOrder ? "hosted order: the 0065 table is uncatalogued until 0070" : "catalog is complete at v59");
  assert.match(capabilities.dataGovernanceCatalogFingerprint, /^[0-9a-f]{64}$/);
  assert.equal(capabilities.dataGovernanceHistoricalTenantRelations, true);
  assert.equal(capabilities.dataGovernanceExternalSurfaces, true);
  assert.equal(capabilities.dataGovernanceSubjectCoverageAuthorities, true);
  assert.equal(capabilities.dataGovernanceLegalHoldAuthorityReady, true);
  assert.equal(capabilities.dataGovernanceCanonicalContractsReady, false);
  assert.equal(capabilities.dataGovernanceSecurityBoundary, true);
  assert.equal(capabilities.dataGovernanceLegacyDeletionClosed, true);
  assert.equal(capabilities.dataGovernanceAppendOnlyTerminalFence, true);
  assert.equal(capabilities.dataGovernanceControlProjection, true);

  assert.deepEqual(queryRows(databaseUrl, `
    SELECT catalog_generation||'|'||count(*)::text
    FROM public.data_governance_resource_catalog
    GROUP BY catalog_generation
    ORDER BY catalog_generation;
  `), ["external|7", "pre_v59|86", "v59_control|12"]);
  if (hostedOrder) {
    // Ordem real de produção: o único desvio esperado até a 0070 é a tabela da 0065, ainda sem catálogo.
    assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_catalog_complete();"), "f",
      "hosted order: the catalog is incomplete until 0070 onboards the 0065 table");
    assert.deepEqual(queryRows(databaseUrl, `
      WITH tenant_relations AS (
        SELECT 'public.'||table_name relation_name FROM information_schema.columns
        WHERE table_schema='public' AND column_name='tenant_id' UNION ALL SELECT 'public.tenants'
      ), catalog_relations AS (
        SELECT relation_name FROM public.data_governance_resource_catalog WHERE surface='database'
      )
      SELECT relation_name FROM (
        (SELECT relation_name FROM tenant_relations EXCEPT SELECT relation_name FROM catalog_relations)
        UNION ALL
        (SELECT relation_name FROM catalog_relations EXCEPT SELECT relation_name FROM tenant_relations)
      ) drift ORDER BY relation_name;
    `), ["public.google_calendar_oauth_states"], "the only uncataloged tenant relation is the 0065 table");
  } else {
    assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_catalog_complete();"), "t");
    assertSucceeded(runSql(databaseUrl, "ALTER TABLE public.conversation_transcripts ADD COLUMN governance_shape_drift text;"),
      "inject a redaction projector column drift");
    assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_catalog_complete();"), "f",
      "an uncataloged transcript content column fails the redaction projector gate");
    assertSucceeded(runSql(databaseUrl, "ALTER TABLE public.conversation_transcripts DROP COLUMN governance_shape_drift;"),
      "remove the redaction projector column drift");
    assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_catalog_complete();"), "t");
    assert.equal(queryScalar(databaseUrl, `
      WITH tenant_relations AS (
        SELECT 'public.'||table_name relation_name
        FROM information_schema.columns
        WHERE table_schema='public' AND column_name='tenant_id'
        UNION ALL SELECT 'public.tenants'
      ), catalog_relations AS (
        SELECT relation_name
        FROM public.data_governance_resource_catalog
        WHERE surface='database'
      )
      SELECT count(*) FROM (
        (SELECT relation_name FROM tenant_relations EXCEPT SELECT relation_name FROM catalog_relations)
        UNION ALL
        (SELECT relation_name FROM catalog_relations EXCEPT SELECT relation_name FROM tenant_relations)
      ) drift;
    `), "0", "catalog and tenant relation inventory must be a two-way exact match");
  }
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM public.data_governance_resource_catalog c
    WHERE c.catalog_generation='pre_v59'
      AND c.surface='database'
      AND c.relation_name<>'public.tenants'
      AND 1<>(
        SELECT count(*)
        FROM pg_trigger t
        WHERE t.tgrelid=c.relation_name::regclass
          AND t.tgname='data_governance_write_fence'
          AND NOT t.tgisinternal
      );
  `), "0", "every historical tenant relation must have exactly one write fence");
  assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_cycle_break_complete();"), "t",
    "the one supported session presenter FK cycle must match its exact validated shape");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM pg_constraint fk
    JOIN public.data_governance_resource_catalog child
      ON fk.conrelid=to_regclass(child.relation_name)
     AND child.catalog_generation='pre_v59'
    JOIN public.data_governance_resource_catalog parent
      ON fk.confrelid=to_regclass(parent.relation_name)
     AND parent.catalog_generation='pre_v59'
    WHERE fk.contype='f' AND child.relation_name<>parent.relation_name
      AND NOT (
        fk.conname='sessions_active_presenter_fk'
        AND fk.conrelid='public.sessions'::regclass
        AND fk.confrelid='public.session_participants'::regclass
      )
      AND child.deletion_order>=parent.deletion_order;
  `), "0", "every cataloged foreign-key child must be deleted before its parent");

  const governanceTables = [
    "data_governance_resource_catalog",
    "data_governance_subjects",
    "data_governance_subject_artifact_links",
    "data_governance_subject_coverage_attestations",
    "data_governance_requests",
    "data_governance_policy_decisions",
    "data_governance_approvals",
    "data_legal_holds",
    "data_legal_hold_scope_items",
    "data_legal_hold_receipts",
    "data_governance_work_items",
    "data_governance_attempt_receipts",
    "data_governance_final_receipts",
  ];
  const governanceTableSql = governanceTables.map((name) => `'${name}'`).join(",");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (${governanceTableSql})
      AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity;
  `), String(governanceTables.length));
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (${governanceTableSql})
      AND (
        has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      );
  `), "0", "governance state is reachable only through typed RPCs");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='app'
      AND (p.proname LIKE 'data_governance_%' OR p.proname LIKE 'data_legal_hold_%' OR p.proname IN (
        'enforce_data_governance_write_fence',
        'prevent_mutation_or_governed_disposition',
        'prevent_data_governance_receipt_mutation'
      ))
      AND (
        has_function_privilege('anon',p.oid,'EXECUTE')
        OR has_function_privilege('authenticated',p.oid,'EXECUTE')
        OR has_function_privilege('service_role',p.oid,'EXECUTE')
      );
  `), "0", "internal governance primitives must not be externally executable");

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_delete_conversation_transcript_service(
      '${fixture.tenantAlpha}','019f0000-0000-7000-8000-00000000f001'
    );
  `)), "legacy service transcript deletion is revoked");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_purge_old_conversation_transcripts_service(30);
  `)), "legacy global transcript purge is revoked");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_delete_conversation_transcript(
      '019f0000-0000-7000-8000-00000000f001'
    );
  `)), "authenticated point deletion is hard-closed", /direct deletion disabled/);

}

function assertDataGovernanceFenceRepairPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 71);
  assert.equal(capabilities.dataGovernanceCatalogComplete, true);
  assert.equal(capabilities.dataGovernanceWriteFenceRepaired, true);
  assert.equal(capabilities.dataGovernanceCanonicalContractsReady, false);
  const unfenced = queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_resource_catalog c
    WHERE c.catalog_generation='pre_v59' AND c.relation_name<>'public.tenants'
      AND NOT EXISTS(SELECT 1 FROM pg_trigger t
        WHERE t.tgrelid=to_regclass(c.relation_name)
          AND t.tgname='data_governance_write_fence' AND NOT t.tgisinternal
          AND t.tgfoid=to_regprocedure('app.enforce_data_governance_write_fence()')
          AND t.tgenabled IN ('O','A') AND t.tgtype=31);
  `);
  assert.equal(unfenced, "0", "all 91 business relations have the exact enabled row write fence");
  for (const mutation of [
    "ALTER TABLE public.google_calendar_oauth_states DISABLE TRIGGER data_governance_write_fence;",
    "DROP TRIGGER data_governance_write_fence ON public.google_calendar_oauth_states;",
    `DROP TRIGGER data_governance_write_fence ON public.google_calendar_oauth_states;
     CREATE TRIGGER data_governance_write_fence BEFORE INSERT OR UPDATE OR DELETE
       ON public.google_calendar_oauth_states FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();`,
    "ALTER TABLE public.google_calendar_oauth_states ENABLE REPLICA TRIGGER data_governance_write_fence;",
  ]) {
    assertSucceeded(runSql(databaseUrl, `BEGIN; ${mutation}
      DO $probe$ BEGIN
        IF app.data_governance_catalog_complete() THEN
          RAISE EXCEPTION 'catalog accepted a broken write fence';
        END IF;
      END $probe$; ROLLBACK;`),
    "missing, disabled, wrong-function or replica-only fences make the catalog incomplete");
  }
  assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_catalog_complete();"), "t");
  assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_attestation_authorities_ready(true);"), "f",
    "new subject surfaces still require independent production authority provisioning");
  for (const [index, resourceCode] of [
    "db_portal_business_action_checkout_reservations",
    "db_portal_business_action_checkout_reconcile_approvals",
  ].entries()) {
    const secret = governanceAuthoritySecret("coverage_producer", resourceCode);
    const fingerprint = createHash("sha256").update(Buffer.from(secret, "hex")).digest("hex");
    assertSucceeded(runSql(databaseUrl, `
      INSERT INTO app.data_governance_attestation_authorities(
        authority_id,authority_kind,resource_code,key_material,key_fingerprint)
      VALUES('${governanceUuid(12500 + index)}','coverage_producer','${resourceCode}',
        decode('${secret}','hex'),'${fingerprint}');
    `), `provision isolated fake authority for ${resourceCode}`);
  }
}

function governanceAuthoritySecret(kind, resourceCode) {
  return createHash("sha256").update(`axtro-governance-authority:${kind}:${resourceCode}`, "utf8").digest("hex");
}

function governanceAuthoritySignature(kind, resourceCode, payload) {
  return `hmac-sha256:${createHmac("sha256", Buffer.from(governanceAuthoritySecret(kind, resourceCode), "hex"))
    .update(payload, "utf8").digest("hex")}`;
}

function governanceAuthorityId(databaseUrl, kind, resourceCode) {
  return queryScalar(databaseUrl, `
    SELECT authority_id FROM app.data_governance_attestation_authorities
    WHERE authority_kind='${kind}' AND resource_code='${resourceCode}' AND active;
  `);
}

function legalHoldAuthoritySecret(authorityCode, generation = "primary") {
  return createHash("sha256")
    .update(`axtro-legal-hold-authority:${authorityCode}:${generation}`, "utf8")
    .digest("hex");
}

function legalHoldAuthoritySignature(authorityCode, payload, generation = "primary") {
  return `hmac-sha256:${createHmac(
    "sha256",
    Buffer.from(legalHoldAuthoritySecret(authorityCode, generation), "hex"),
  )
    .update(payload, "utf8").digest("hex")}`;
}

function legalHoldAuthorityId(databaseUrl, authorityCode) {
  return queryScalar(databaseUrl, `
    SELECT key_id FROM app.data_legal_hold_authority_keys
    WHERE authority_code='${authorityCode}' AND active;
  `);
}

function provisionGovernanceAttestationAuthorities(databaseUrl) {
  const rows = queryRows(databaseUrl, `
    SELECT authority_kind||'|'||resource_code
    FROM (
      SELECT 'coverage_producer' authority_kind,resource_code,inventory_order
      FROM public.data_governance_resource_catalog
      WHERE catalog_generation='pre_v59' AND subject_link_required
      UNION ALL
      SELECT 'external_verifier',resource_code,inventory_order
      FROM public.data_governance_resource_catalog
      WHERE catalog_generation='external'
    ) authorities
    ORDER BY authority_kind,inventory_order;
  `);
  rows.forEach((row, index) => {
    const [kind, resourceCode] = row.split("|");
    const secret = governanceAuthoritySecret(kind, resourceCode);
    const keyFingerprint = createHash("sha256").update(Buffer.from(secret, "hex")).digest("hex");
    assertSucceeded(runSql(databaseUrl, `
      INSERT INTO app.data_governance_attestation_authorities(
        authority_id,authority_kind,resource_code,key_material,key_fingerprint
      ) VALUES(
        '${governanceUuid(10000 + index)}','${kind}','${resourceCode}',decode('${secret}','hex'),'${keyFingerprint}'
      );
    `), `provision isolated ${kind} authority for ${resourceCode}`);
  });
  assert.equal(queryScalar(databaseUrl, "SELECT app.data_governance_attestation_authorities_ready(true);"), "t");
  const legalHoldAuthorityCodes = [
    "court_order",
    "regulator_request",
    "statutory_duty",
    "counsel_instruction",
    "contractual_preservation",
  ];
  legalHoldAuthorityCodes.forEach((authorityCode, index) => {
    const secret = legalHoldAuthoritySecret(authorityCode);
    const keyFingerprint = createHash("sha256").update(Buffer.from(secret, "hex")).digest("hex");
    assertSucceeded(runSql(databaseUrl, `
      INSERT INTO app.data_legal_hold_authority_keys(
        key_id,authority_code,key_material,key_fingerprint
      ) VALUES(
        '${governanceUuid(11000 + index)}','${authorityCode}',decode('${secret}','hex'),'${keyFingerprint}'
      );
    `), `provision isolated legal hold authority for ${authorityCode}`);
  });
  assert.equal(queryScalar(databaseUrl, "SELECT app.data_legal_hold_authorities_ready();"), "t");
}

function governanceExternalVerifierAttestation(
  databaseUrl,
  tenantId,
  requestId,
  item,
  evidenceKind,
  evidenceFingerprint,
  recoverableExpression,
) {
  const authorityId = governanceAuthorityId(databaseUrl, "external_verifier", item.resourceCode);
  const payload = queryScalar(databaseUrl, `
    SELECT app.sha256_tuple(
      'external-verifier@1','${tenantId}','${requestId}','${item.workItemId}',
      '${item.resourceCode}','${item.operation}','${item.fencingToken}',
      '${item.operationIdentity}','${item.attestationChallengeHmac}',
      '${evidenceKind}','${evidenceFingerprint}',coalesce((${recoverableExpression})::text,'')
    );
  `);
  return {
    authorityId,
    signature: governanceAuthoritySignature("external_verifier", item.resourceCode, payload),
  };
}

function governanceUuid(sequence) {
  return `019f1000-0000-7000-8000-${sequence.toString(16).padStart(12, "0")}`;
}

function governanceEvidence(label) {
  return createHash("sha256").update(`axtro-governance-harness:${label}`, "utf8").digest("hex");
}

function governanceExternalEvidence(
  databaseUrl,
  tenantId,
  requestId,
  item,
  receiptId,
  outcomeCode,
  evidenceKind,
  recoverableExpression,
) {
  return queryScalar(databaseUrl, `
    SELECT app.data_governance_external_evidence_fingerprint(
      '${tenantId}','${requestId}','${item.workItemId}',${item.attemptCount},
      '${receiptId}','${item.operation}',${item.fencingToken},'${outcomeCode}',
      '${evidenceKind}','${item.operationIdentity}','${item.attestationChallengeHmac}',
      ${recoverableExpression}
    );
  `);
}

function assertDataSubjectGovernanceRedaction(databaseUrl) {
  const ids = Object.freeze({
    subject: governanceUuid(1),
    request: governanceUuid(2),
    policyDecision: governanceUuid(3),
    approval: governanceUuid(4),
    transcript: governanceUuid(5),
    betaTranscript: governanceUuid(6),
    hold: governanceUuid(7),
    holdScope: governanceUuid(8),
    holdCreateReceipt: governanceUuid(9),
    holdAuthorization: governanceUuid(10),
    holdReleaseReceipt: governanceUuid(11),
    finalReceipt: governanceUuid(12),
    worker: governanceUuid(13),
    expiringHold: governanceUuid(20),
    expiringHoldScope: governanceUuid(21),
    expiringHoldCreateReceipt: governanceUuid(22),
    expiringHoldAuthorization: governanceUuid(23),
    expiringHoldReceipt: governanceUuid(24),
    dispatchHold: governanceUuid(26),
    dispatchHoldScope: governanceUuid(27),
    dispatchHoldCreateReceipt: governanceUuid(28),
    dispatchHoldAuthorization: governanceUuid(29),
    dispatchHoldReleaseReceipt: governanceUuid(30),
    holdReleaseAuthorization: governanceUuid(31),
    dispatchHoldReleaseAuthorization: governanceUuid(32),
  });
  const releaseAdminUser = "10000000-0000-4000-8000-000000000099";
  const releaseAdminActor = governanceUuid(33);
  const piiCanary = "m6-04-subject-canary-alice@example.invalid";
  const betaCanary = "m6-04-beta-control@example.invalid";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.conversation_transcripts(
      id,tenant_id,agent_id,surface,external_ref,turns,ended_at
    ) VALUES
      ('${ids.transcript}','${fixture.tenantAlpha}','${fixture.agentAlpha}','chat',
       'm6-04-subject-redaction',
       '[{"role":"user","content":"${piiCanary}"},{"role":"assistant","content":"acknowledged"}]'::jsonb,
       clock_timestamp()),
      ('${ids.betaTranscript}','${fixture.tenantBeta}','${fixture.agentBeta}','chat',
       'm6-04-beta-control',
       '[{"role":"user","content":"${betaCanary}"}]'::jsonb,
       clock_timestamp());
    INSERT INTO auth.users(id,email)
    VALUES('${releaseAdminUser}','m6-04-release-admin@example.test');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
    VALUES('${releaseAdminUser}','${fixture.tenantAlpha}','${releaseAdminActor}','tenant_admin');
  `), "seed subject redaction transcript and cross-tenant control");

  const subjectManifest = [];
  const databaseLink = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_register_data_governance_subject_link_service(
      '${fixture.tenantAlpha}','${ids.subject}','hmac-sha256:${"1".repeat(64)}',
      'db_conversation_transcripts',null,'${ids.transcript}'
    );
  `));
  subjectManifest.push({
    resourceCode: "db_conversation_transcripts",
    resourceLocatorHmac: databaseLink.resourceLocatorHmac,
    databaseRowId: ids.transcript,
  });
  const externalResources = queryRows(databaseUrl, `
    SELECT resource_code
    FROM public.data_governance_resource_catalog
    WHERE catalog_generation='external'
    ORDER BY inventory_order;
  `);
  assert.equal(externalResources.length, 7, "subject manifest covers every external surface");
  for (const resourceCode of externalResources) {
    const link = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_register_data_governance_subject_link_service(
        '${fixture.tenantAlpha}','${ids.subject}','hmac-sha256:${"1".repeat(64)}',
        '${resourceCode}',null,null
      );
    `));
    subjectManifest.push({ resourceCode, resourceLocatorHmac: link.resourceLocatorHmac, databaseRowId: null });
  }
  const subjectCoverageResources = queryRows(databaseUrl, `
    SELECT resource_code
    FROM public.data_governance_resource_catalog
    WHERE catalog_generation='pre_v59' AND subject_link_required
    ORDER BY inventory_order;
  `);
  assert.ok(subjectCoverageResources.length > 1, "subject coverage closes every producer-owned resource class");
  const coverageCatalogFingerprint = queryScalar(databaseUrl, "SELECT app.data_governance_catalog_fingerprint();");
  for (const resourceCode of subjectCoverageResources) {
    const linkedCount = subjectManifest.filter((item) => item.resourceCode === resourceCode).length;
    const observationFingerprint = governanceEvidence(`subject-coverage:${resourceCode}:${linkedCount}`);
    const authorityId = governanceAuthorityId(databaseUrl, "coverage_producer", resourceCode);
    const authorityPayload = queryScalar(databaseUrl, `
      SELECT app.sha256_tuple(
        'coverage-producer@1','${fixture.tenantAlpha}','${ids.subject}','${resourceCode}',
        '1.0.0','${linkedCount}','${observationFingerprint}','${coverageCatalogFingerprint}'
      );
    `);
    const authoritySignature = governanceAuthoritySignature("coverage_producer", resourceCode, authorityPayload);
    const coverage = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_attest_data_governance_subject_coverage_service(
        '${fixture.tenantAlpha}','${ids.subject}','${resourceCode}','1.0.0',${linkedCount},
        '${observationFingerprint}','${authorityId}','${authoritySignature}'
      );
    `));
    assert.equal(coverage.resourceCode, resourceCode);
    assert.equal(coverage.linkedCount, linkedCount);
    assert.match(coverage.recordFingerprint, /^hmac-sha256:[0-9a-f]{64}$/);
  }
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_subject_coverage_attestations
    WHERE tenant_id='${fixture.tenantAlpha}' AND subject_id='${ids.subject}';
  `), String(subjectCoverageResources.length), "every subject-bearing database resource has exact linked or zero coverage");

  const fingerprints = queryJson(databaseUrl, `
    WITH canonical AS (
      SELECT
        app.data_governance_catalog_fingerprint() AS inventory_fingerprint,
        app.data_governance_expected_policy_fingerprint(
          '${fixture.tenantAlpha}','data_subject','${ids.subject}','redact','data_subject_request'
        ) AS policy_fingerprint
    )
    SELECT jsonb_build_object(
      'inventoryFingerprint',inventory_fingerprint,
      'policyFingerprint',policy_fingerprint,
      'commandFingerprint',app.data_governance_expected_command_fingerprint(
        '${ids.request}','${fixture.tenantAlpha}','data_subject','${ids.subject}',
        'redact','data_subject_request',policy_fingerprint,inventory_fingerprint
      )
    ) FROM canonical;
  `);
  assert.match(fingerprints.inventoryFingerprint, /^[0-9a-f]{64}$/);
  assert.match(fingerprints.policyFingerprint, /^[0-9a-f]{64}$/);
  assert.match(fingerprints.commandFingerprint, /^[0-9a-f]{64}$/);

  assert.deepEqual(queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_request_data_governance_authenticated(
      '${ids.request}','${ids.policyDecision}','data_subject','${ids.subject}',
      'redact','data_subject_request','1.0.0','${fingerprints.policyFingerprint}',
      '1.0.0','${fingerprints.inventoryFingerprint}','${fingerprints.commandFingerprint}'
    );
  `)), { requestId: ids.request, state: "requested", replayed: false },
  "request admission records intent without deciding policy");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.data_governance_requests WHERE id='${ids.request}';`), "requested");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_authorize_data_governance_request_service(
      '${fixture.tenantAlpha}','${ids.request}'
    );
  `)), "authorization before the separate policy decision is denied", /not approval pending/);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_decide_data_governance_policy_service(
      '${fixture.tenantBeta}','${ids.request}','${ids.policyDecision}','allow','policy_allowed',
      '${fingerprints.policyFingerprint}',clock_timestamp()+interval '1 hour'
    );
  `)), "a service message cannot decide another tenant request", /governance request not found/);
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.data_governance_requests WHERE id='${ids.request}';`), "requested",
  "wrong-tenant policy decision has no state side effect");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_decide_data_governance_policy_service(
      '${fixture.tenantAlpha}','${ids.request}','${ids.policyDecision}','allow','policy_allowed',
      '${fingerprints.policyFingerprint}',clock_timestamp()+interval '1 hour'
    );
  `)).state, "approval_pending");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_approve_data_governance_authenticated(
      '${ids.request}','${ids.approval}','approve','${"f".repeat(64)}'
    );
  `)), "approval cannot substitute a caller-selected command fingerprint", /live policy-bound command required/);
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_approve_data_governance_authenticated(
      '${ids.request}','${ids.approval}','approve','${fingerprints.commandFingerprint}'
    );
  `)).state, "approval_pending");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_authorize_data_governance_request_service(
      '${fixture.tenantBeta}','${ids.request}'
    );
  `)), "a service message cannot authorize another tenant request", /not approval pending/);
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.data_governance_requests WHERE id='${ids.request}';`), "approval_pending",
  "wrong-tenant authorization has no state side effect");
  const authorization = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_authorize_data_governance_request_service(
      '${fixture.tenantAlpha}','${ids.request}'
    );
  `));
  assert.equal(authorization.state, "authorized");
  assert.equal(authorization.tenantId, fixture.tenantAlpha);
  assert.equal(authorization.replayed, false);
  const authorizationReplay = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_authorize_data_governance_request_service(
      '${fixture.tenantAlpha}','${ids.request}'
    );
  `));
  assert.equal(authorizationReplay.state, "authorized");
  assert.equal(authorizationReplay.writeEpoch, authorization.writeEpoch);
  assert.equal(authorizationReplay.replayed, true);

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_inventory_data_governance_request_service(
      '${fixture.tenantBeta}','${ids.request}',null,null,null,null,null,true
    );
  `)), "a subject inventory worker cannot cross a tenant boundary", /request is not inventoryable/);

  let itemSequence = 100;
  for (const item of subjectManifest) {
    const itemId = governanceUuid(itemSequence++);
    item.itemId = itemId;
    const inventory = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_inventory_data_governance_request_service(
        '${fixture.tenantAlpha}','${ids.request}','${itemId}','${item.resourceCode}',
        '${item.resourceLocatorHmac}',${item.databaseRowId === null ? "null" : `'${item.databaseRowId}'`},
        '${ids.subject}',false
      );
    `));
    assert.equal(inventory.state, "inventorying");
  }
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_inventory_data_governance_request_service(
      '${fixture.tenantAlpha}','${ids.request}',null,null,null,null,null,true
    );
  `)).state, "ready", "the exact subject manifest closes inventory");

  assertFailed(runSql(databaseUrl, `
    UPDATE public.conversation_transcripts SET turns='[]'::jsonb
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${ids.transcript}';
  `), "an ordinary writer cannot mutate a subject artifact after inventory", /artifact writes fenced by data-subject governance/);
  assertFailed(runSql(databaseUrl, `
    DELETE FROM public.conversation_transcripts
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${ids.transcript}';
  `), "an ordinary delete cannot bypass the subject artifact fence", /artifact writes fenced by data-subject governance/);
  assertFailed(runSql(databaseUrl, `
    UPDATE public.conversation_transcripts SET id='${governanceUuid(34)}'
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${ids.transcript}';
  `), "changing the artifact primary key cannot escape the subject manifest", /artifact identity relocation is forbidden/);
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.conversation_transcripts SET ended_at=ended_at
    WHERE tenant_id='${fixture.tenantBeta}' AND id='${ids.betaTranscript}';
  `), "the subject fence does not block another tenant's artifact");

  const heldItem = subjectManifest.find((item) => item.resourceCode === "external_cache");
  assert.ok(heldItem, "cache surface is present in the closed external manifest");
  const holdAuthorityCode = "counsel_instruction";
  const holdCreateAuthorityKey = legalHoldAuthorityId(databaseUrl, holdAuthorityCode);
  const holdExpiresAt = queryScalar(databaseUrl, `
    SELECT app.data_governance_canonical_timestamp(clock_timestamp()+interval '1 hour');
  `);
  const holdCreatePayload = queryScalar(databaseUrl, `
    SELECT app.data_legal_hold_create_authority_payload(
      '${fixture.tenantAlpha}','${ids.hold}','${ids.holdScope}',
      'litigation','${holdAuthorityCode}','${ids.holdAuthorization}',
      '${holdExpiresAt}'::timestamptz,'${heldItem.resourceCode}','${ids.subject}',
      '${heldItem.resourceLocatorHmac}','${holdCreateAuthorityKey}'
    );
  `);
  const holdCreateSignature = legalHoldAuthoritySignature(holdAuthorityCode, holdCreatePayload);
  const createHoldSql = (candidateReceiptId) => `
    SELECT public.portal_create_data_legal_hold_authenticated(
      '${ids.hold}','${ids.holdScope}','${candidateReceiptId}',
      'litigation','${holdAuthorityCode}','${ids.holdAuthorization}','${holdExpiresAt}'::timestamptz,
      '${heldItem.resourceCode}','${ids.subject}','${heldItem.resourceLocatorHmac}',
      '${holdCreateAuthorityKey}','${holdCreateSignature}'
    );
  `;
  assert.deepEqual(queryJson(databaseUrl, asRoleSql(
    "authenticated",
    fixture.userAlpha,
    createHoldSql(ids.holdCreateReceipt),
  )), {
    holdId: ids.hold,
    state: "active",
    receiptId: ids.holdCreateReceipt,
    replayed: false,
  });
  assert.deepEqual(queryJson(databaseUrl, asRoleSql(
    "authenticated",
    fixture.userAlpha,
    createHoldSql(governanceUuid(17)),
  )), {
    holdId: ids.hold,
    state: "active",
    receiptId: ids.holdCreateReceipt,
    replayed: true,
  }, "legal hold creation survives an ACK-loss replay without duplicate state");
  const divergentCreatePayload = queryScalar(databaseUrl, `
    SELECT app.data_legal_hold_create_authority_payload(
      '${fixture.tenantAlpha}','${ids.hold}','${ids.holdScope}',
      'tax_audit','${holdAuthorityCode}','${ids.holdAuthorization}',
      '${holdExpiresAt}'::timestamptz,'${heldItem.resourceCode}','${ids.subject}',
      '${heldItem.resourceLocatorHmac}','${holdCreateAuthorityKey}'
    );
  `);
  const divergentCreateSignature = legalHoldAuthoritySignature(holdAuthorityCode, divergentCreatePayload);
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_create_data_legal_hold_authenticated(
      '${ids.hold}','${ids.holdScope}','${ids.holdCreateReceipt}',
      'tax_audit','${holdAuthorityCode}','${ids.holdAuthorization}','${holdExpiresAt}'::timestamptz,
      '${heldItem.resourceCode}','${ids.subject}','${heldItem.resourceLocatorHmac}',
      '${holdCreateAuthorityKey}','${divergentCreateSignature}'
    );
  `)), "a valid authority signature cannot mutate an acknowledged legal hold command", /idempotency conflict/);
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.data_governance_requests WHERE id='${ids.request}';`), "blocked_by_legal_hold");

  const rotatedHoldAuthorityKey = governanceUuid(12000);
  const rotatedHoldAuthoritySecret = legalHoldAuthoritySecret(holdAuthorityCode, "rotated");
  const rotatedHoldAuthorityFingerprint = createHash("sha256")
    .update(Buffer.from(rotatedHoldAuthoritySecret, "hex"))
    .digest("hex");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE app.data_legal_hold_authority_keys
    SET active=false,revoked_at=clock_timestamp()
    WHERE authority_code='${holdAuthorityCode}' AND key_id='${holdCreateAuthorityKey}';
    INSERT INTO app.data_legal_hold_authority_keys(
      key_id,authority_code,key_material,key_fingerprint
    ) VALUES(
      '${rotatedHoldAuthorityKey}','${holdAuthorityCode}',decode('${rotatedHoldAuthoritySecret}','hex'),
      '${rotatedHoldAuthorityFingerprint}'
    );
  `), "rotate the legal hold authority key without losing historical evidence");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql(
    "authenticated",
    fixture.userAlpha,
    createHoldSql(governanceUuid(18)),
  )), {
    holdId: ids.hold,
    state: "active",
    receiptId: ids.holdCreateReceipt,
    replayed: true,
  }, "an exact creation replay remains valid after its historical authority key is revoked");

  const holdReleasePayload = queryScalar(databaseUrl, `
    SELECT app.data_legal_hold_release_authority_payload(
      '${fixture.tenantAlpha}','${ids.hold}',
      '${holdAuthorityCode}','${ids.holdReleaseAuthorization}','${rotatedHoldAuthorityKey}'
    );
  `);
  const holdReleaseSignature = legalHoldAuthoritySignature(
    holdAuthorityCode,
    holdReleasePayload,
    "rotated",
  );
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userBeta, `
    SELECT public.portal_release_data_legal_hold_authenticated(
      '${ids.hold}','${governanceUuid(14)}','${ids.holdReleaseAuthorization}',
      '${rotatedHoldAuthorityKey}','${holdReleaseSignature}'
    );
  `)), "another tenant cannot release a legal hold", /active legal hold not found/);
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_release_data_legal_hold_authenticated(
      '${ids.hold}','${governanceUuid(15)}','${ids.holdReleaseAuthorization}',
      '${rotatedHoldAuthorityKey}','${holdReleaseSignature}'
    );
  `)), "the hold issuer cannot act as the independent release administrator", /independent legal hold release admin required/);
  const releaseHoldSql = (candidateReceiptId) => `
    SELECT public.portal_release_data_legal_hold_authenticated(
      '${ids.hold}','${candidateReceiptId}','${ids.holdReleaseAuthorization}',
      '${rotatedHoldAuthorityKey}','${holdReleaseSignature}'
    );
  `;
  assert.deepEqual(queryJson(databaseUrl, asRoleSql(
    "authenticated",
    releaseAdminUser,
    releaseHoldSql(ids.holdReleaseReceipt),
  )), {
    holdId: ids.hold,
    state: "released",
    receiptId: ids.holdReleaseReceipt,
    replayed: false,
  }, "a current key from the same authority can release a hold created before rotation");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql(
    "authenticated",
    releaseAdminUser,
    releaseHoldSql(governanceUuid(19)),
  )), {
    holdId: ids.hold,
    state: "released",
    receiptId: ids.holdReleaseReceipt,
    replayed: true,
  }, "legal hold release survives an ACK-loss replay");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_legal_hold_receipts
    WHERE tenant_id='${fixture.tenantAlpha}' AND hold_id='${ids.hold}';
  `), "2", "create and release each retain exactly one append-only authority receipt");

  const expiringHoldExpiresAt = queryScalar(databaseUrl, `
    SELECT app.data_governance_canonical_timestamp(clock_timestamp()+interval '1 second');
  `);
  const expiringHoldPayload = queryScalar(databaseUrl, `
    SELECT app.data_legal_hold_create_authority_payload(
      '${fixture.tenantAlpha}','${ids.expiringHold}','${ids.expiringHoldScope}',
      'litigation','${holdAuthorityCode}','${ids.expiringHoldAuthorization}',
      '${expiringHoldExpiresAt}'::timestamptz,'${heldItem.resourceCode}','${ids.subject}',
      '${heldItem.resourceLocatorHmac}','${rotatedHoldAuthorityKey}'
    );
  `);
  const expiringHoldSignature = legalHoldAuthoritySignature(
    holdAuthorityCode,
    expiringHoldPayload,
    "rotated",
  );
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_create_data_legal_hold_authenticated(
      '${ids.expiringHold}','${ids.expiringHoldScope}','${ids.expiringHoldCreateReceipt}',
      'litigation','${holdAuthorityCode}','${ids.expiringHoldAuthorization}',
      '${expiringHoldExpiresAt}'::timestamptz,'${heldItem.resourceCode}','${ids.subject}',
      '${heldItem.resourceLocatorHmac}','${rotatedHoldAuthorityKey}','${expiringHoldSignature}'
    );
  `)), {
    holdId: ids.expiringHold,
    state: "active",
    receiptId: ids.expiringHoldCreateReceipt,
    replayed: false,
  });
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_expire_data_legal_hold_service(
      '${fixture.tenantAlpha}','${ids.expiringHold}','${ids.expiringHoldReceipt}'
    );
  `)), "a legal hold cannot expire before its signed deadline", /not due/);
  assertSucceeded(runSql(databaseUrl, "SELECT pg_sleep(1.1);"), "advance beyond the legal hold expiry");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_expire_data_legal_hold_service(
      '${fixture.tenantAlpha}','${ids.expiringHold}','${ids.expiringHoldReceipt}'
    );
  `)), {
    holdId: ids.expiringHold,
    state: "expired",
    receiptId: ids.expiringHoldReceipt,
    replayed: false,
  });
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_expire_data_legal_hold_service(
      '${fixture.tenantAlpha}','${ids.expiringHold}','${governanceUuid(25)}'
    );
  `)), {
    holdId: ids.expiringHold,
    state: "expired",
    receiptId: ids.expiringHoldReceipt,
    replayed: true,
  }, "legal hold expiry replay returns the original receipt");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_legal_hold_receipts
    WHERE tenant_id='${fixture.tenantAlpha}' AND hold_id='${ids.expiringHold}';
  `), "2", "create and expiry retain one receipt per event");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.data_governance_requests WHERE id='${ids.request}';`), "ready");

  let leaseSequence = 300;
  let receiptSequence = 500;
  let forcedUnknown = false;
  let staleOutcomeRejected = false;
  let predispatchHoldTested = false;
  let retainedAttemptReceipt = null;
  for (let safety = 0; safety < 40; safety += 1) {
    const leaseToken = governanceUuid(leaseSequence++);
    const leased = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_lease_data_governance_work_items_service(
        '${fixture.tenantAlpha}','${ids.request}','${ids.worker}','${leaseToken}',1,60
      );
    `));
    if (leased.length === 0) break;
    assert.equal(leased.length, 1);
    const [item] = leased;
    assert.equal(item.tenantId, fixture.tenantAlpha, "a leased work item carries its tenant fence");
    assert.ok(["database", "object_storage", "cache", "embedding_index", "provider_copy", "auth_identity", "vault_secret", "backup"].includes(item.surface));
    assert.equal(typeof item.resourceClass, "string", "a leased work item carries its closed resource class");
    if (item.resourceCode === "db_conversation_transcripts") {
      const result = queryJson(databaseUrl, asRoleSql("service_role", null, `
        SELECT public.portal_apply_data_governance_database_item_service(
          '${fixture.tenantAlpha}','${ids.request}','${item.workItemId}',
          '${leaseToken}',${item.fencingToken}
        );
      `));
      assert.ok(["verification_pending", "verified"].includes(result.state));
      retainedAttemptReceipt ??= queryScalar(databaseUrl, `
        SELECT id FROM public.data_governance_attempt_receipts
        WHERE tenant_id='${fixture.tenantAlpha}' AND work_item_id='${item.workItemId}'
          AND operation='${item.operation}' AND fencing_token=${item.fencingToken};
      `);
      continue;
    }
    if (!predispatchHoldTested && item.resourceCode === "external_cache" && item.operation === "apply") {
      const dispatchHoldExpiresAt = queryScalar(databaseUrl, `
        SELECT app.data_governance_canonical_timestamp(clock_timestamp()+interval '1 hour');
      `);
      const dispatchHoldPayload = queryScalar(databaseUrl, `
        SELECT app.data_legal_hold_create_authority_payload(
          '${fixture.tenantAlpha}','${ids.dispatchHold}','${ids.dispatchHoldScope}',
          'litigation','${holdAuthorityCode}','${ids.dispatchHoldAuthorization}',
          '${dispatchHoldExpiresAt}'::timestamptz,'${item.resourceCode}','${ids.subject}',
          '${item.resourceLocatorHmac}','${rotatedHoldAuthorityKey}'
        );
      `);
      const dispatchHoldSignature = legalHoldAuthoritySignature(
        holdAuthorityCode,
        dispatchHoldPayload,
        "rotated",
      );
      assert.deepEqual(queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
        SELECT public.portal_create_data_legal_hold_authenticated(
          '${ids.dispatchHold}','${ids.dispatchHoldScope}','${ids.dispatchHoldCreateReceipt}',
          'litigation','${holdAuthorityCode}','${ids.dispatchHoldAuthorization}',
          '${dispatchHoldExpiresAt}'::timestamptz,'${item.resourceCode}','${ids.subject}',
          '${item.resourceLocatorHmac}','${rotatedHoldAuthorityKey}','${dispatchHoldSignature}'
        );
      `)), {
        holdId: ids.dispatchHold,
        state: "active",
        receiptId: ids.dispatchHoldCreateReceipt,
        replayed: false,
      }, "a legal hold can claim a leased item before the external dispatch fence");
      assert.equal(queryScalar(databaseUrl, `
        SELECT state FROM public.data_governance_work_items
        WHERE tenant_id='${fixture.tenantAlpha}' AND id='${item.workItemId}';
      `), "held");
      assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
        SELECT public.portal_begin_data_governance_external_operation_service(
          '${fixture.tenantAlpha}','${ids.request}','${item.workItemId}',
          '${leaseToken}',${item.fencingToken},'${item.operation}'
        );
      `)), "a stale lease cannot dispatch after a pre-dispatch legal hold", /request is not executable/);
      const dispatchReleasePayload = queryScalar(databaseUrl, `
        SELECT app.data_legal_hold_release_authority_payload(
          '${fixture.tenantAlpha}','${ids.dispatchHold}',
          '${holdAuthorityCode}','${ids.dispatchHoldReleaseAuthorization}','${rotatedHoldAuthorityKey}'
        );
      `);
      const dispatchReleaseSignature = legalHoldAuthoritySignature(
        holdAuthorityCode,
        dispatchReleasePayload,
        "rotated",
      );
      assert.deepEqual(queryJson(databaseUrl, asRoleSql("authenticated", releaseAdminUser, `
        SELECT public.portal_release_data_legal_hold_authenticated(
          '${ids.dispatchHold}','${ids.dispatchHoldReleaseReceipt}',
          '${ids.dispatchHoldReleaseAuthorization}','${rotatedHoldAuthorityKey}','${dispatchReleaseSignature}'
        );
      `)), {
        holdId: ids.dispatchHold,
        state: "released",
        receiptId: ids.dispatchHoldReleaseReceipt,
        replayed: false,
      });
      predispatchHoldTested = true;
      continue;
    }
    const dispatch = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_begin_data_governance_external_operation_service(
        '${fixture.tenantAlpha}','${ids.request}','${item.workItemId}',
        '${leaseToken}',${item.fencingToken},'${item.operation}'
      );
    `));
    assert.deepEqual(dispatch, {
      tenantId: fixture.tenantAlpha,
      workItemId: item.workItemId,
      state: "applying",
      operation: item.operation,
      operationIdentity: item.operationIdentity,
      fencingToken: item.fencingToken,
      leaseToken,
      replayed: false,
    }, "the external dispatch fence is established only immediately before the provider port");
    let outcomeCode;
    let evidenceKind;
    if (!forcedUnknown && item.operation === "apply") {
      outcomeCode = "effect_unknown";
      evidenceKind = "transport_unknown";
      forcedUnknown = true;
    } else if (item.operation === "verify") {
      outcomeCode = item.action === "redact" ? "verified_content_free" : "verified_absent";
      evidenceKind = ({
        external_object_storage: "object_absence",
        external_cache: "cache_absence",
        external_embedding_index: "index_absence",
        external_provider_copy: "provider_absence",
        external_auth_identity: "auth_absence",
        external_vault_secret: "vault_absence",
        external_backup: "backup_window_elapsed",
      })[item.resourceCode];
    } else {
      assert.ok(["apply", "reconcile"].includes(item.operation));
      outcomeCode = "applied";
      evidenceKind = "effect_receipt";
    }
    const receiptId = governanceUuid(receiptSequence++);
    const recoverableExpression = item.resourceCode === "external_backup" && item.operation === "verify"
      ? "'2020-01-01T00:00:00Z'::timestamptz"
      : "null::timestamptz";
    const evidenceFingerprint = governanceExternalEvidence(
      databaseUrl,
      fixture.tenantAlpha,
      ids.request,
      item,
      receiptId,
      outcomeCode,
      evidenceKind,
      recoverableExpression,
    );
    const verifier = item.operation === "verify"
      ? governanceExternalVerifierAttestation(
        databaseUrl,
        fixture.tenantAlpha,
        ids.request,
        item,
        evidenceKind,
        evidenceFingerprint,
        recoverableExpression,
      )
      : null;
    const outcomeSql = (candidateReceiptId) => `
      SELECT public.portal_record_data_governance_item_outcome_service(
        '${fixture.tenantAlpha}','${ids.request}','${item.workItemId}',
        '${leaseToken}','${candidateReceiptId}',
        '${item.operation}',${item.fencingToken},'${outcomeCode}','${evidenceKind}',
        '${evidenceFingerprint}',
        ${verifier === null ? "null,null" : `'${verifier.authorityId}','${verifier.signature}'`},
        ${recoverableExpression}
      );
    `;
    const outcome = queryJson(databaseUrl, asRoleSql("service_role", null, outcomeSql(receiptId)));
    const replayedOutcome = queryJson(databaseUrl, asRoleSql(
      "service_role",
      null,
      outcomeSql(receiptId),
    ));
    assert.deepEqual(replayedOutcome, {
      tenantId: fixture.tenantAlpha,
      workItemId: item.workItemId,
      state: outcome.state,
      outcomeCode,
      receiptId,
      replayed: true,
    }, "an external outcome ACK-loss replay returns the original receipt without another reduction");
    if (outcomeCode === "effect_unknown") {
      assert.equal(outcome.state, "effect_unknown");
      assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
        SELECT public.portal_record_data_governance_item_outcome_service(
          '${fixture.tenantAlpha}','${ids.request}','${item.workItemId}',
          '${leaseToken}','${governanceUuid(receiptSequence++)}',
          '${item.operation}',${item.fencingToken},'applied','effect_receipt',
          '${governanceEvidence("stale-subject-outcome")}',null,null,null
        );
      `)), "an acknowledged external attempt cannot be rewritten with a stale outcome", /idempotency conflict/);
      staleOutcomeRejected = true;
    }
    if (item.operation === "reconcile") assert.equal(outcome.state, "verification_pending");
    retainedAttemptReceipt ??= receiptId;
  }
  assert.equal(forcedUnknown, true, "one ambiguous external apply is reconciled before verification");
  assert.equal(staleOutcomeRejected, true, "stale external outcomes are rejected after state reduction");
  assert.equal(predispatchHoldTested, true,
    "a legal hold wins against a leased item until beginExternal establishes the dispatch fence");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_attempt_receipts
    WHERE tenant_id='${fixture.tenantAlpha}' AND request_id='${ids.request}'
      AND operation='reconcile' AND outcome_code='applied';
  `), "1", "effect_unknown deterministically leases reconcile next");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_work_items
    WHERE tenant_id='${fixture.tenantAlpha}' AND request_id='${ids.request}'
      AND state NOT IN ('verified','retained_exception');
  `), "0", "every subject work item reaches independent terminal verification");

  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_data_governance_request_service(
      '${fixture.tenantAlpha}','${ids.request}','${ids.finalReceipt}'
    );
  `)), {
    tenantId: fixture.tenantAlpha,
    requestId: ids.request,
    state: "completed",
    receiptId: ids.finalReceipt,
    replayed: false,
  });
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_data_governance_request_service(
      '${fixture.tenantAlpha}','${ids.request}','${governanceUuid(16)}'
    );
  `)), {
    tenantId: fixture.tenantAlpha,
    requestId: ids.request,
    state: "completed",
    receiptId: ids.finalReceipt,
    replayed: true,
  }, "subject completion replay returns the sole terminal receipt");
  const redacted = queryJson(databaseUrl, `
    SELECT jsonb_build_object('externalRef',external_ref,'turns',turns)
    FROM public.conversation_transcripts
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${ids.transcript}';
  `);
  assert.match(redacted.externalRef, /^redacted-[0-9a-f]{32}$/);
  assert.deepEqual(redacted.turns, [], "subject transcript is projected to the exact content-free shape");
  assert.equal(queryScalar(databaseUrl, `
    SELECT turns->0->>'content' FROM public.conversation_transcripts
    WHERE tenant_id='${fixture.tenantBeta}' AND id='${ids.betaTranscript}';
  `), betaCanary, "another tenant's control transcript is untouched");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_subjects WHERE id='${ids.subject}';
  `), "0");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_subject_artifact_links WHERE subject_id='${ids.subject}';
  `), "0");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_subject_coverage_attestations WHERE subject_id='${ids.subject}';
  `), "0");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_requests
    WHERE id='${ids.request}' AND subject_id IS NULL;
  `), "1");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_work_items
    WHERE request_id='${ids.request}' AND subject_id IS NULL
      AND resource_locator_hmac IS NULL AND database_row_id IS NULL;
  `), String(subjectManifest.length));
  for (const table of [
    "data_governance_requests",
    "data_governance_policy_decisions",
    "data_governance_approvals",
    "data_legal_holds",
    "data_legal_hold_receipts",
    "data_governance_work_items",
    "data_governance_attempt_receipts",
    "data_governance_final_receipts",
  ]) {
    assert.equal(queryScalar(databaseUrl,
      `SELECT count(*) FROM public.${table} WHERE to_jsonb(${table})::text LIKE '%${sqlLiteral(piiCanary)}%';`),
    "0", `${table} retains no subject content canary`);
  }
  assert.ok(retainedAttemptReceipt !== null);
  assertFailed(runSql(databaseUrl, `
    UPDATE public.data_governance_attempt_receipts
    SET outcome_code=outcome_code WHERE id='${retainedAttemptReceipt}';
  `), "retained attempt evidence is immutable", /append-only/);
  assertFailed(runSql(databaseUrl, `
    DELETE FROM public.data_governance_attempt_receipts WHERE id='${retainedAttemptReceipt}';
  `), "retained attempt evidence cannot be deleted", /append-only/);
  assertFailed(runSql(databaseUrl, `
    UPDATE public.data_governance_final_receipts
    SET result_code=result_code WHERE id='${ids.finalReceipt}';
  `), "final disposition evidence is immutable", /append-only/);
  assertFailed(runSql(databaseUrl, `
    DELETE FROM public.data_governance_final_receipts WHERE id='${ids.finalReceipt}';
  `), "final disposition evidence cannot be deleted", /append-only/);
  assertFailed(runSql(databaseUrl, `
    UPDATE public.data_legal_hold_receipts
    SET purpose_code=purpose_code WHERE id='${ids.holdCreateReceipt}';
  `), "legal-hold evidence is immutable", /append-only/);
  assertFailed(runSql(databaseUrl, `
    DELETE FROM public.data_legal_hold_receipts WHERE id='${ids.holdReleaseReceipt}';
  `), "legal-hold evidence cannot be deleted", /append-only/);
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userBeta, `
    SELECT public.portal_data_governance_status_authenticated('${ids.request}');
  `)), "cross-tenant request status is denied", /request not found for tenant/);
}

function assertTenantGovernanceDeletion(databaseUrl) {
  const tenantId = governanceUuid(900);
  const adminOne = "20000000-0000-4000-8000-000000000001";
  const adminTwo = "20000000-0000-4000-8000-000000000002";
  const adminThree = "20000000-0000-4000-8000-000000000004";
  const actorOne = governanceUuid(901);
  const actorTwo = governanceUuid(902);
  const actorThree = governanceUuid(911);
  const usageId = governanceUuid(903);
  const inviteId = "24013b44-df35-4a46-a4d7-09307693aee4";
  const ids = Object.freeze({
    request: governanceUuid(904),
    policyDecision: governanceUuid(905),
    approvalOne: governanceUuid(906),
    approvalTwo: governanceUuid(907),
    selfApproval: governanceUuid(912),
    worker: governanceUuid(908),
    finalReceipt: governanceUuid(909),
  });
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email) VALUES
      ('${adminOne}','m6-04-tenant-admin-one@example.test'),
      ('${adminTwo}','m6-04-tenant-admin-two@example.test'),
      ('${adminThree}','m6-04-tenant-admin-three@example.test');
    INSERT INTO public.tenants(
      id,slug,legal_name,status,home_region,default_language,default_timezone
    ) VALUES(
      '${tenantId}','m6-04-isolated-tenant','M6-04 Isolated Tenant','active','local','en','UTC'
    );
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role) VALUES
      ('${adminOne}','${tenantId}','${actorOne}','tenant_admin'),
      ('${adminTwo}','${tenantId}','${actorTwo}','tenant_admin'),
      ('${adminThree}','${tenantId}','${actorThree}','tenant_admin');
    INSERT INTO public.usage_ledger(
      tenant_id,id,period_start,period_end,metric,quantity,source_event_count
    ) VALUES(
      '${tenantId}','${usageId}',date_trunc('day',clock_timestamp())-interval '1 day',
      date_trunc('day',clock_timestamp()),'m6_04_retain_content_free',12.5,2
    );
    INSERT INTO public.tenant_invites(
      id,tenant_id,email,role,status,invited_by
    ) VALUES(
      '${inviteId}','${tenantId}','m6-04-pending-invite@example.test',
      'tenant_operator','pending','${adminOne}'
    );
  `), "seed an isolated three-admin tenant (requester plus two distinct approvers) with retained-source history");
  const effectIds = Object.fromEntries(["agent","session","presenter","calendarGrant","checkoutGrant","proposal","slot","calendar","checkout"]
    .map((name, index) => [name, governanceUuid(930 + index)]));
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
    VALUES('${tenantId}','${effectIds.agent}','Governance effects fixture','sales','active','default');
    INSERT INTO public.sessions(tenant_id,id,agent_id,role_pack_id,role_pack_version,channel_type,status)
    VALUES('${tenantId}','${effectIds.session}','${effectIds.agent}','sales_closer','1.0.0','native_room','completed');
    INSERT INTO public.session_participants(tenant_id,id,session_id,participant_type)
    VALUES('${tenantId}','${effectIds.presenter}','${effectIds.session}','digital_presenter');
    INSERT INTO public.portal_business_action_grants(id,tenant_id,agent_id,session_id,presenter_id,action_kind,command_fingerprint)
    VALUES('${effectIds.calendarGrant}','${tenantId}','${effectIds.agent}','${effectIds.session}','${effectIds.presenter}','confirm_meeting_slot','${"a".repeat(64)}'),
      ('${effectIds.checkoutGrant}','${tenantId}','${effectIds.agent}','${effectIds.session}','${effectIds.presenter}','request_checkout','${"b".repeat(64)}');
    INSERT INTO public.portal_business_action_proposals(id,tenant_id,agent_id,session_id,presenter_id,grant_id,duration_minutes,timezone)
    VALUES('${effectIds.proposal}','${tenantId}','${effectIds.agent}','${effectIds.session}','${effectIds.presenter}','${effectIds.calendarGrant}',30,'UTC');
    INSERT INTO public.portal_business_action_proposal_slots(id,tenant_id,proposal_id,slot_index,start_at,end_at,timezone)
    VALUES('${effectIds.slot}','${tenantId}','${effectIds.proposal}',0,now()+interval '1 day',now()+interval '1 day 30 minutes','UTC');
    INSERT INTO public.portal_business_action_calendar_reservations(
      id,tenant_id,agent_id,session_id,presenter_id,grant_id,proposal_id,slot_id,contact_email,start_at,end_at,timezone,
      state,google_event_id,google_calendar_id,provider_dispatched_at,committed_at,completed_at)
    VALUES('${effectIds.calendar}','${tenantId}','${effectIds.agent}','${effectIds.session}','${effectIds.presenter}',
      '${effectIds.calendarGrant}','${effectIds.proposal}','${effectIds.slot}','effects@example.test',now()+interval '1 day',now()+interval '1 day 30 minutes','UTC',
      'completed','abcdef0123456789','primary',now(),now(),now());
    INSERT INTO public.portal_business_action_checkout_reservations(
      id,tenant_id,agent_id,session_id,presenter_id,grant_id,product_id,display_name,unit_amount_cents,
      stripe_price_id,stripe_account_id,approval_expires_at,stripe_idempotency_key,state,provider_dispatched_at,committed_at,completed_at)
    VALUES('${effectIds.checkout}','${tenantId}','${effectIds.agent}','${effectIds.session}','${effectIds.presenter}',
      '${effectIds.checkoutGrant}','test_product','Governance fixture',100,'price_GovernanceFixture','acct_GovernanceFixture',
      now()+interval '1 hour','governance-checkout-fixture-0001','payment_completed',now(),now(),now());

    INSERT INTO public.provider_effect_reservations(
      id,tenant_id,agent_id,idempotency_key,provider_id,effect_kind,cap_bucket,state,cost_event_id,
      provider_request_ref,max_duration_seconds,estimated_cost_usd,cost_rate_card_ref,cost_rate_card_as_of,
      released_at,release_evidence)
    VALUES('${governanceUuid(944)}','${tenantId}','${effectIds.agent}','governance-provider-fixture',
      'tavus','tavus_conversation','tavus_video_daily','released','${governanceUuid(945)}',
      'ppr_governancefixture',60,0.37,'governance-fixture@1',now(),now(),'pre_dispatch_cancelled');
    INSERT INTO public.google_calendar_oauth_states(state_hash,tenant_id,actor_id,expires_at)
    VALUES('${"d".repeat(64)}','${tenantId}','${actorOne}',now()+interval '5 minutes');
    INSERT INTO public.portal_business_action_checkout_connections(id,tenant_id,stripe_account_id,connected_by_actor_id)
    VALUES('${governanceUuid(941)}','${tenantId}','acct_GovernanceFixture','${actorOne}');
    INSERT INTO public.portal_business_action_checkout_products(id,tenant_id,product_id,display_name,stripe_price_id,unit_amount_cents,changed_by_actor_id)
    VALUES('${governanceUuid(942)}','${tenantId}','test_product','Governance fixture','price_GovernanceFixture',100,'${actorOne}');
    INSERT INTO public.portal_business_action_checkout_reconcile_approvals(id,tenant_id,reservation_id,evidence_fingerprint,outcome,operator_actor_id)
    VALUES('${governanceUuid(943)}','${tenantId}','${effectIds.checkout}','${"c".repeat(64)}','committed','${actorOne}');
    INSERT INTO public.portal_business_action_checkout_stripe_event_receipts(event_id,event_type,tenant_id,reservation_id,connected_account_id,payload_fingerprint,receipt_state,receipt_applied)
    VALUES('evt_GovernanceFixture','checkout.session.completed','${tenantId}','${effectIds.checkout}',
      'acct_GovernanceFixture','${"e".repeat(64)}','payment_completed',true);
  `), "seed real FK-valid terminal calendar and checkout effects for closing-fence tests");
  const untouchedBeta = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'state',data_governance_state,'status',status,'writeEpoch',data_write_epoch,
      'agentCount',(SELECT count(*) FROM public.agents WHERE tenant_id='${fixture.tenantBeta}')
    ) FROM public.tenants WHERE id='${fixture.tenantBeta}';
  `);
  const initialEpoch = Number(queryScalar(databaseUrl,
    `SELECT data_write_epoch FROM public.tenants WHERE id='${tenantId}';`));
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", adminOne, `
    SELECT public.portal_data_governance_active_request_authenticated();
  `)).requestId, null, "a tenant with no request yet must not surface a stale or fabricated active request");
  const rawFingerprints = queryJson(databaseUrl, `
    WITH canonical AS (
      SELECT
        app.data_governance_catalog_fingerprint() AS inventory_fingerprint,
        app.data_governance_expected_policy_fingerprint(
          '${tenantId}','tenant',null,'irreversible_delete','contract_termination'
        ) AS policy_fingerprint
    )
    SELECT jsonb_build_object(
      'inventoryFingerprint',inventory_fingerprint,
      'policyFingerprint',policy_fingerprint,
      'commandFingerprint',app.data_governance_expected_command_fingerprint(
        '${ids.request}','${tenantId}','tenant',null,'irreversible_delete',
        'contract_termination',policy_fingerprint,inventory_fingerprint
      )
    ) FROM canonical;
  `);
  // A aplicação nunca calcula fingerprint por SQL cru: só tem acesso a
  // `public.portal_prepare_data_governance_request_authenticated` (RPC nova,
  // D-V2-182). Prova que ela é a fonte real que a app usaria, não um SQL de
  // teste equivalente por coincidência.
  const prepared = queryJson(databaseUrl, asRoleSql("authenticated", adminOne, `
    SELECT public.portal_prepare_data_governance_request_authenticated(
      '${ids.request}','tenant',null,'irreversible_delete','contract_termination'
    );
  `));
  assert.equal(prepared.tenantId, tenantId);
  assert.equal(prepared.policyFingerprint, rawFingerprints.policyFingerprint,
    "the preflight RPC's policy fingerprint must match the raw canonical formula the request RPC itself re-validates");
  assert.equal(prepared.inventoryFingerprint, rawFingerprints.inventoryFingerprint);
  assert.equal(prepared.commandFingerprint, rawFingerprints.commandFingerprint);
  assert.equal(prepared.catalogComplete, true);
  assert.equal(prepared.attestationReady, true, "the fake authorities provisioned above must satisfy the tenant-scope (non-subject) readiness check");
  const fingerprints = prepared;
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", adminOne, `
    SELECT public.portal_request_data_governance_authenticated(
      '${ids.request}','${ids.policyDecision}','tenant',null,'irreversible_delete',
      'contract_termination','${prepared.policyVersion}','${prepared.policyFingerprint}',
      '${prepared.inventoryVersion}','${prepared.inventoryFingerprint}','${fingerprints.commandFingerprint}'
    );
  `)).state, "requested");
  for (const userId of [adminOne, adminTwo, adminThree]) {
    assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", userId, `
      SELECT public.portal_data_governance_active_request_authenticated();
    `)).requestId, ids.request, "either tenant_admin must be able to discover the active request, not only the one who opened it");
  }
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_decide_data_governance_policy_service(
      '${tenantId}','${ids.request}','${ids.policyDecision}','allow','policy_allowed',
      '${fingerprints.policyFingerprint}',clock_timestamp()+interval '1 hour'
    );
  `)).state, "approval_pending");
  const statusAfterPolicy = queryJson(databaseUrl, asRoleSql("authenticated", adminOne, `
    SELECT public.portal_data_governance_status_authenticated('${ids.request}');
  `));
  assert.equal(statusAfterPolicy.state, "approval_pending");
  assert.equal(statusAfterPolicy.tenantId, tenantId, "status must expose tenantId so a caller can drive the paired service-role authorize call without a second privileged lookup");
  assert.equal(statusAfterPolicy.commandFingerprint, fingerprints.commandFingerprint);
  assert.equal(statusAfterPolicy.policyFingerprint, fingerprints.policyFingerprint);
  assert.equal(statusAfterPolicy.purposeCode, "contract_termination");
  assert.equal(statusAfterPolicy.subjectId, null);
  assert.equal(statusAfterPolicy.requiredApprovals, 2, "tenant-scope disposition always requires two distinct current tenant_admin approvals");
  assert.equal(statusAfterPolicy.approvedCount, 0);
  assert.equal(statusAfterPolicy.deniedCount, 0);
  // Separation of duties (ADR-046): the admin who opened an irreversible tenant
  // closure can never be one of the two approvers, even though they are a
  // current tenant_admin. The rejection must leave no approval row behind.
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", adminOne, `
    SELECT public.portal_approve_data_governance_authenticated(
      '${ids.request}','${ids.selfApproval}','approve','${fingerprints.commandFingerprint}'
    );
  `)), "the request author cannot approve their own tenant deletion request", /the request author cannot approve their own tenant deletion request/);
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.data_governance_approvals WHERE request_id='${ids.request}';`), "0",
  "a rejected self-approval records nothing");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.data_governance_requests WHERE id='${ids.request}';`), "approval_pending",
  "a rejected self-approval has no state side effect");
  let approvedSoFar = 0;
  for (const [userId, approvalId] of [[adminTwo, ids.approvalOne], [adminThree, ids.approvalTwo]]) {
    assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", userId, `
      SELECT public.portal_approve_data_governance_authenticated(
        '${ids.request}','${approvalId}','approve','${fingerprints.commandFingerprint}'
      );
    `)).state, "approval_pending");
    approvedSoFar += 1;
    assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", adminOne, `
      SELECT public.portal_data_governance_status_authenticated('${ids.request}');
    `)).approvedCount, approvedSoFar, "the status RPC's approval progress must advance with each recorded approval, readable by either admin");
  }
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_authorize_data_governance_request_service('${tenantId}','${ids.request}');
  `)).state, "authorized");

  const inventoryRows = [];
  const catalog = queryRows(databaseUrl, `
    SELECT resource_code||'|'||relation_name||'|'||locator_strategy
    FROM public.data_governance_resource_catalog
    WHERE catalog_generation='pre_v59' AND surface='database'
    ORDER BY inventory_order;
  `).map((row) => {
    const [resourceCode, relationName, locatorStrategy] = row.split("|");
    return { resourceCode, relationName, locatorStrategy };
  });
  assert.equal(catalog.length, 92, "tenant inventory evaluates the complete pre-v59 database catalog");
  for (const entry of catalog) {
    if (entry.relationName === "public.tenants") {
      inventoryRows.push({ ...entry, databaseRowId: tenantId });
      continue;
    }
    const count = Number(queryScalar(databaseUrl,
      `SELECT count(*) FROM ${entry.relationName} WHERE tenant_id='${tenantId}';`));
    if (count === 0) continue;
    if (entry.locatorStrategy === "uuid_id") {
      for (const rowId of queryRows(databaseUrl,
        `SELECT id FROM ${entry.relationName} WHERE tenant_id='${tenantId}' ORDER BY id;`)) {
        inventoryRows.push({ ...entry, databaseRowId: rowId });
      }
    } else {
      assert.ok(["tenant_relation", "tenant_singleton"].includes(entry.locatorStrategy));
      inventoryRows.push({ ...entry, databaseRowId: tenantId });
    }
  }
  for (const resourceCode of queryRows(databaseUrl, `
    SELECT resource_code FROM public.data_governance_resource_catalog
    WHERE catalog_generation='external' ORDER BY inventory_order;
  `)) inventoryRows.push({ resourceCode, relationName: null, locatorStrategy: "external_fixed_target", databaseRowId: null });
  assert.ok(inventoryRows.some((row) => row.resourceCode === "db_usage_ledger"));
  assert.ok(inventoryRows.some((row) => row.resourceCode === "db_tenant_invites" && row.databaseRowId === inviteId),
    "tenant inventory accepts a legacy UUIDv4 row locator");
  assert.ok(inventoryRows.some((row) => row.resourceCode === "db_user_tenant_memberships"));
  assert.ok(inventoryRows.some((row) => row.resourceCode === "db_tenants"));
  assert.equal(inventoryRows.filter((row) => row.relationName === null).length, 7);
  let itemSequence = 1100;
  for (const row of inventoryRows) {
    row.itemId = governanceUuid(itemSequence++);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_inventory_data_governance_request_service(
        '${tenantId}','${ids.request}','${row.itemId}','${row.resourceCode}',null,
        ${row.databaseRowId === null ? "null" : `'${row.databaseRowId}'`},null,false
      );
    `)).state, "inventorying");
  }
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_inventory_data_governance_request_service(
      '${tenantId}','${ids.request}',null,null,null,null,null,true
    );
  `)).state, "ready", "dynamic full-graph inventory closes without catalog omissions");
  assert.equal(Number(queryScalar(databaseUrl,
    `SELECT inventory_item_count FROM public.data_governance_requests WHERE id='${ids.request}';`)),
  inventoryRows.length);

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_lease_data_governance_work_items_service(
      '${fixture.tenantAlpha}','${ids.request}','${ids.worker}','${governanceUuid(1299)}',1,60
    );
  `)), "a tenant-scoped worker cannot lease another tenant request", /request is not executable/);
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.data_governance_requests WHERE id='${ids.request}';`), "ready",
  "a cross-tenant lease attempt has no state or fence side effect");

  const leaseProbe = `SELECT public.portal_lease_data_governance_work_items_service(
    '${tenantId}','${ids.request}','${ids.worker}','${governanceUuid(1298)}',1,60);`;
  for (const state of ["reserved","provider_in_flight","unknown","cleanup_pending","committed"]) {
    assertFailed(runSql(databaseUrl, `BEGIN;
      UPDATE public.portal_business_action_calendar_reservations
      SET state='${state}',completed_at=null,
        provider_dispatched_at=${state === "reserved" ? "null" : "now()"},
        committed_at=${state === "committed" ? "now()" : "null"}
      WHERE id='${effectIds.calendar}'; ${asRoleSql("service_role", null, leaseProbe)}
    `), `calendar ${state} blocks the tenant fence`, /tenant has unsettled provider effects/);
  }
  assertFailed(runSql(databaseUrl, `BEGIN;
    UPDATE public.portal_business_action_calendar_reservations SET completed_at=null
      WHERE id='${effectIds.calendar}'; ${asRoleSql("service_role", null, leaseProbe)}
  `), "calendar completed without terminal timestamp blocks closing", /tenant has unsettled provider effects/);
  for (const state of ["pending_approval","reserved","provider_in_flight","unknown","committed"]) {
    assertFailed(runSql(databaseUrl, `BEGIN;
      UPDATE public.portal_business_action_checkout_reservations
      SET state='${state}',completed_at=null,
        provider_dispatched_at=${["pending_approval", "reserved"].includes(state) ? "null" : "now()"},
        committed_at=${state === "committed" ? "now()" : "null"}
      WHERE id='${effectIds.checkout}'; ${asRoleSql("service_role", null, leaseProbe)}
    `), `checkout ${state} blocks the tenant fence`, /tenant has unsettled provider effects/);
  }
  for (const [state, completedAt] of [["committed", "null"], ["completed", "null"], ["completed", "now()"],
    ["unknown", "now()"], ["cleanup_pending", "now()"]]) {
    assertFailed(runSql(databaseUrl, `BEGIN;
      UPDATE public.provider_effect_reservations
      SET state='${state}',completed_at=${completedAt},provider_ref='governance-provider-test-ref',
        provider_dispatched_at=now(),committed_at=now(),failure_code='cleanup_unknown'
      WHERE id='${governanceUuid(944)}'; ${asRoleSql("service_role", null, leaseProbe)}
    `), `provider ${state} cannot turn cleanup_unknown into terminal evidence`, /tenant has unsettled provider effects/);
  }
  assert.equal(queryScalar(databaseUrl,
    `SELECT data_governance_state FROM public.tenants WHERE id='${tenantId}';`), "open",
  "every denied effect probe rolls back without installing the tenant fence");

  let leaseSequence = 1300;
  let receiptSequence = 1500;
  let firstLease = true;
  let rootApplied = false;
  let retainedAttemptReceipt = null;
  for (let safety = 0; safety < 100; safety += 1) {
    const leaseToken = governanceUuid(leaseSequence++);
    const leaseLimit = firstLease ? 50 : 1;
    const leased = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_lease_data_governance_work_items_service(
        '${tenantId}','${ids.request}','${ids.worker}','${leaseToken}',${leaseLimit},60
      );
    `));
    if (leased.length === 0) break;
    if (firstLease) {
      firstLease = false;
      for (const table of ["google_calendar_oauth_states","portal_business_action_checkout_connections",
        "portal_business_action_checkout_products","portal_business_action_checkout_reservations",
        "portal_business_action_checkout_reconcile_approvals","portal_business_action_checkout_stripe_event_receipts"]) {
        assertFailed(runSql(databaseUrl, `
          INSERT INTO public.${table} SELECT (jsonb_populate_record(null::public.${table},
            jsonb_build_object('tenant_id','${tenantId}','id','${governanceUuid(950)}'))).*;
        `), `${table} rejects INSERT after the tenant fence`, /tenant writes fenced by data governance/);
        assertFailed(runSql(databaseUrl, `
          UPDATE public.${table} SET tenant_id=tenant_id WHERE tenant_id='${tenantId}';
        `), `${table} rejects UPDATE after the tenant fence`, /tenant writes fenced by data governance/);
        assertFailed(runSql(databaseUrl, `DELETE FROM public.${table} WHERE tenant_id='${tenantId}';`),
          `${table} rejects DELETE after the tenant fence`, /tenant writes fenced by data governance/);


      }

      assert.equal(leased.length, 7, "the first broad lease claims every external surface");
      assert.ok(leased.every((item) => item.surface !== "database"),
        "p_limit=50 cannot mix external cleanup with database deletion");
      assert.deepEqual(queryJson(databaseUrl, `
        SELECT jsonb_build_object(
          'state',data_governance_state,'status',status,'writeEpoch',data_write_epoch
        ) FROM public.tenants WHERE id='${tenantId}';
      `), { state: "fenced", status: "closing", writeEpoch: initialEpoch + 1 },
      "the first irreversible lease establishes the tenant fence exactly once");
      assertFailed(runSql(databaseUrl, `
        INSERT INTO public.usage_ledger(
          tenant_id,id,period_start,period_end,metric,quantity,source_event_count
        ) VALUES(
          '${tenantId}','${governanceUuid(1600)}',clock_timestamp()-interval '1 hour',
          clock_timestamp(),'write_after_fence',1,1
        );
      `), "product data cannot be written after the tenant closing fence", /tenant writes fenced/);
      assertFailed(runSql(databaseUrl, `
        UPDATE public.usage_ledger
        SET tenant_id='${fixture.tenantAlpha}'
        WHERE tenant_id='${tenantId}' AND id='${usageId}';
      `), "a fenced row cannot escape by changing tenant identity", /tenant relocation is forbidden/);
    }
    for (const item of leased) {
      assert.equal(item.tenantId, tenantId, "a tenant disposition lease remains tenant-bound");
      assert.equal(typeof item.surface, "string");
      assert.equal(typeof item.resourceClass, "string");
      if (item.surface === "database") {
        const result = queryJson(databaseUrl, asRoleSql("service_role", null, `
          SELECT public.portal_apply_data_governance_database_item_service(
            '${tenantId}','${ids.request}','${item.workItemId}',
            '${leaseToken}',${item.fencingToken}
          );
        `));
        if (item.resourceCode === "db_tenants" && item.operation === "apply") {
          assert.equal(result.state, "verification_pending");
          rootApplied = true;
        } else {
          assert.ok(["verification_pending", "verified", "retained_exception"].includes(result.state));
        }
        retainedAttemptReceipt ??= queryScalar(databaseUrl, `
          SELECT id FROM public.data_governance_attempt_receipts
          WHERE tenant_id='${tenantId}' AND work_item_id='${item.workItemId}'
            AND operation='${item.operation}' AND fencing_token=${item.fencingToken};
        `);
        continue;
      }
      const dispatch = queryJson(databaseUrl, asRoleSql("service_role", null, `
        SELECT public.portal_begin_data_governance_external_operation_service(
          '${tenantId}','${ids.request}','${item.workItemId}',
          '${leaseToken}',${item.fencingToken},'${item.operation}'
        );
      `));
      assert.equal(dispatch.tenantId, tenantId);
      assert.equal(dispatch.state, "applying");
      assert.equal(dispatch.replayed, false);
      const verifying = item.operation === "verify";
      const outcomeCode = verifying ? "verified_absent" : "applied";
      const evidenceKind = verifying ? ({
        external_object_storage: "object_absence",
        external_cache: "cache_absence",
        external_embedding_index: "index_absence",
        external_provider_copy: "provider_absence",
        external_auth_identity: "auth_absence",
        external_vault_secret: "vault_absence",
        external_backup: "backup_window_elapsed",
      })[item.resourceCode] : "effect_receipt";
      const receiptId = governanceUuid(receiptSequence++);
      const recoverableExpression = item.resourceCode === "external_backup" && verifying
        ? "'2020-01-01T00:00:00Z'::timestamptz"
        : "null::timestamptz";
      const evidenceFingerprint = governanceExternalEvidence(
        databaseUrl,
        tenantId,
        ids.request,
        item,
        receiptId,
        outcomeCode,
        evidenceKind,
        recoverableExpression,
      );
      const verifier = verifying
        ? governanceExternalVerifierAttestation(
          databaseUrl,
          tenantId,
          ids.request,
          item,
          evidenceKind,
          evidenceFingerprint,
          recoverableExpression,
        )
        : null;
      assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
        SELECT public.portal_record_data_governance_item_outcome_service(
          '${tenantId}','${ids.request}','${item.workItemId}','${leaseToken}','${receiptId}',
          '${item.operation}',${item.fencingToken},'${outcomeCode}','${evidenceKind}',
          '${evidenceFingerprint}',
          ${verifier === null ? "null,null" : `'${verifier.authorityId}','${verifier.signature}'`},
          ${recoverableExpression}
        );
      `)).state, verifying ? "verified" : "verification_pending");
      retainedAttemptReceipt ??= receiptId;
    }
  }
  assert.equal(firstLease, false);
  assert.equal(rootApplied, true, "tenant root is applied but reserved for completion verification");
  assert.equal(queryScalar(databaseUrl,
    `SELECT data_write_epoch FROM public.tenants WHERE id='${tenantId}';`), String(initialEpoch + 1),
  "subsequent leases do not advance the fence generation");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_work_items i
    JOIN public.data_governance_resource_catalog c ON c.resource_code=i.resource_code
    WHERE i.request_id='${ids.request}'
      AND (i.state NOT IN ('verified','retained_exception','verification_pending')
        OR (i.state='verification_pending' AND c.relation_name<>'public.tenants'));
  `), "0", "only the root completion projection remains");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_data_governance_request_service(
      '${fixture.tenantAlpha}','${ids.request}','${governanceUuid(9090)}'
    );
  `)), "a worker cannot complete another tenant request", /request is not completable/);
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_final_receipts
    WHERE tenant_id='${tenantId}' AND request_id='${ids.request}';
  `), "0", "cross-tenant completion creates no receipt or tombstone");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_data_governance_request_service(
      '${tenantId}','${ids.request}','${ids.finalReceipt}'
    );
  `)), {
    tenantId,
    requestId: ids.request,
    state: "completed",
    receiptId: ids.finalReceipt,
    replayed: false,
  });
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_data_governance_request_service(
      '${tenantId}','${ids.request}','${governanceUuid(910)}'
    );
  `)), {
    tenantId,
    requestId: ids.request,
    state: "completed",
    receiptId: ids.finalReceipt,
    replayed: true,
  }, "tenant completion replay cannot duplicate the tombstone or terminal receipt");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'state',data_governance_state,'status',status,'slug',slug,'legalName',legal_name,
      'writeEpoch',data_write_epoch,'requestId',tombstone_request_id
    ) FROM public.tenants WHERE id='${tenantId}';
  `), {
    state: "tombstoned",
    status: "deleted",
    slug: `deleted-${ids.request.replaceAll("-", "")}`,
    legalName: "Deleted tenant",
    writeEpoch: initialEpoch + 1,
    requestId: ids.request,
  }, "tenant completion retains only the opaque root tombstone");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.usage_ledger WHERE tenant_id='${tenantId}';`), "0",
  "retain_content_free removes the content-bearing source row");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.user_tenant_memberships WHERE tenant_id='${tenantId}';`), "0");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.tenant_invites WHERE tenant_id='${tenantId}';`), "0",
  "tenant deletion removes UUIDv4 invite rows");
  assert.deepEqual(queryRows(databaseUrl, `
    SELECT resource_code FROM public.data_governance_work_items
    WHERE request_id='${ids.request}' AND state='retained_exception'
    ORDER BY resource_code;
  `), ["db_portal_business_action_checkout_reconcile_approvals",
    "db_portal_business_action_checkout_stripe_event_receipts",
    "db_provider_effect_reservations", "db_usage_ledger"],
  "each seeded retain_content_free source leaves its exact closed exception projection");
  assert.ok(Number(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.data_governance_attempt_receipts WHERE request_id='${ids.request}';
  `)) >= inventoryRows.length * 2 - 1, "apply and verify attempts leave bounded content-free evidence");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'state',data_governance_state,'status',status,'writeEpoch',data_write_epoch,
      'agentCount',(SELECT count(*) FROM public.agents WHERE tenant_id='${fixture.tenantBeta}')
    ) FROM public.tenants WHERE id='${fixture.tenantBeta}';
  `), untouchedBeta, "tenant closure cannot mutate another tenant");
  assert.ok(retainedAttemptReceipt !== null);
  assertFailed(runSql(databaseUrl, `
    UPDATE public.data_governance_attempt_receipts
    SET result_fingerprint=result_fingerprint WHERE id='${retainedAttemptReceipt}';
  `), "tenant attempt evidence is immutable", /append-only/);
  assertFailed(runSql(databaseUrl, `
    DELETE FROM public.data_governance_final_receipts WHERE id='${ids.finalReceipt}';
  `), "tenant completion evidence is immutable", /append-only/);
}

/**
 * `assertTenantGovernanceDeletion` acima nunca cancela -- ela dirige o
 * pedido até `completed`, que tombstona o tenant e remove todo
 * `user_tenant_memberships` (o próprio admin perde a autoridade
 * `tenant_admin` que a checagem "ativo->nulo" precisaria pra ler de novo).
 * `portal_cancel_data_governance_request_authenticated` nunca é exercitada
 * em lugar nenhum do harness antes desta função; sem isto, um bug real na
 * RPC de cancelamento (ou no filtro de estado de
 * `portal_data_governance_active_request_authenticated`, achado da mesma
 * onda de aplicação, D-V2-182) passaria despercebido.
 */
function assertDataGovernanceActiveRequestCancelLifecycle(databaseUrl) {
  const tenantId = governanceUuid(950);
  const admin = "20000000-0000-4000-8000-000000000003";
  const actorId = governanceUuid(951);
  const ids = Object.freeze({
    request: governanceUuid(952),
    policyDecision: governanceUuid(953),
    receipt: governanceUuid(954),
  });
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email) VALUES ('${admin}','m6-04-cancel-admin@example.test');
    INSERT INTO public.tenants(
      id,slug,legal_name,status,home_region,default_language,default_timezone
    ) VALUES(
      '${tenantId}','m6-04-cancel-tenant','M6-04 Cancel Tenant','active','local','en','UTC'
    );
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role) VALUES
      ('${admin}','${tenantId}','${actorId}','tenant_admin');
  `), "seed a single-admin tenant for the cancel lifecycle");
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_data_governance_active_request_authenticated();
  `)).requestId, null);
  const prepared = queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_prepare_data_governance_request_authenticated(
      '${ids.request}','tenant',null,'irreversible_delete','contract_termination'
    );
  `));
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_request_data_governance_authenticated(
      '${ids.request}','${ids.policyDecision}','tenant',null,'irreversible_delete',
      'contract_termination','${prepared.policyVersion}','${prepared.policyFingerprint}',
      '${prepared.inventoryVersion}','${prepared.inventoryFingerprint}','${prepared.commandFingerprint}'
    );
  `)).state, "requested");
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_data_governance_active_request_authenticated();
  `)).requestId, ids.request, "a request in the earliest 'requested' state, before any policy decision, is still active");
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_cancel_data_governance_request_authenticated('${ids.request}','${ids.receipt}');
  `)).state, "cancelled");
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_data_governance_active_request_authenticated();
  `)).requestId, null, "a cancelled request must never be surfaced as the tenant's active request again");
  assert.equal(queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_data_governance_status_authenticated('${ids.request}');
  `)).state, "cancelled", "status remains readable by request id after cancellation, just no longer 'active'");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("authenticated", admin, `
    SELECT public.portal_cancel_data_governance_request_authenticated('${ids.request}','${governanceUuid(955)}');
  `)), { tenantId, requestId: ids.request, state: "cancelled", receiptId: ids.receipt, replayed: true },
  "replaying cancel after it already succeeded returns the original receipt, never a second one");
}

function assertProductionIntegrityMigrationRollback(databaseUrl) {
  assertSucceeded(runSql(databaseUrl, "CREATE TABLE public.billing_usage_outbox (rollback_sentinel boolean NOT NULL);"),
    "0040 mid-migration failure sentinel");
  assertFailed(runFile(databaseUrl, join(supabaseMigrationDirectory, "0040_production_integrity_hardening.sql")),
    "0040 injected mid-migration conflict");
  assert.equal(queryScalar(databaseUrl, "SELECT to_regclass('public.provider_effect_reservations') IS NULL;"), "t",
    "0040 transaction rolls back objects created before the injected failure");
  assert.equal(queryScalar(databaseUrl, "SELECT to_regclass('public.ai_usage_reservations') IS NULL;"), "t",
    "0040 transaction does not leak objects created after the injected failure");
  assert.equal(queryScalar(databaseUrl, "SELECT to_regclass('public.billing_checkout_intents') IS NULL;"), "t",
    "0040 transaction does not leak checkout financial evidence");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.axtro_supabase_test_migrations;"), "39",
    "failed 0040 never receives a migration receipt");
  assertSucceeded(runSql(databaseUrl, "DROP TABLE public.billing_usage_outbox;"), "remove 0040 failure sentinel");
}

function assertExpandPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 40, "0040 is an explicit additive expand capability");
  assert.equal(capabilities.authenticatedProviderTranscriptPreclaimBlocked, undefined);
  assert.equal(capabilities.authenticatedMeetingBotPreclaimBlocked, undefined);
  assert.equal(capabilities.billingCheckoutIntents, true);
  assert.equal(capabilities.strictSubscriptionIdentity, true);
  assert.equal(capabilities.legacySubscriptionWriterRevoked, false);
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.user_tenant_memberships (user_id, tenant_id, actor_id, role)
    VALUES ('${fixture.userAlpha}', '${fixture.tenantAlpha}', '${fixture.actorAlpha}', 'tenant_admin');
  `), "expand-phase authenticated membership fixture");
  assertSucceeded(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_upsert_conversation_transcript(
      '019f0000-0000-7000-8000-000000001090', '${fixture.agentAlpha}', 'video', 'expand-provider-preclaim', '[]'::jsonb, null
    );
  `)), "0040 preserves the legacy authenticated provider transcript writer");
  assertSucceeded(runSql(databaseUrl, `SELECT app.validate_transcript_turns('[{"role":"user","content":"hello","legacy_timestamp":"2026-08-13T00:00:00Z"}]'::jsonb);`),
    "0040 preserves the historical transcript extra-key compatibility");
}

function assertContractPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 41, "0041 closes the provider transcript contract");
  assert.equal(capabilities.authenticatedProviderTranscriptPreclaimBlocked, true);
  assert.equal(capabilities.authenticatedMeetingBotPreclaimBlocked, true);
  assert.equal(capabilities.billingCheckoutIntents, true);
  assert.equal(capabilities.strictSubscriptionIdentity, true);
  assert.equal(capabilities.legacySubscriptionWriterRevoked, true);
  assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('service_role',
    'public.portal_upsert_tenant_subscription_service(app.uuid_v7,app.uuid_v7,text,text,text,text,timestamp with time zone,timestamp with time zone,timestamp with time zone)','EXECUTE');`), "f");
  assertFailed(runSql(databaseUrl, `SELECT app.validate_transcript_turns('[{"role":"user","content":"hello","legacy_timestamp":"2026-08-13T00:00:00Z"}]'::jsonb);`),
    "0041 activates the strict exact transcript contract");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_upsert_conversation_transcript(
      '019f0000-0000-7000-8000-000000001091', '${fixture.agentAlpha}', 'video', 'contract-provider-preclaim', '[]'::jsonb, null
    );
  `)), "0041 rejects authenticated provider transcript preclaim");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_record_meeting_bot_session(
      '019f0000-0000-7000-8000-000000001092', '${fixture.agentAlpha}',
      '11111111-1111-4111-8111-111111111111', 'https://meet.example.test/private', null
    );
  `)), "0041 rejects authenticated meeting-bot provider-ref preclaim");
  assert.equal(queryScalar(databaseUrl, `SELECT coalesce(bool_and(not has_function_privilege('authenticated',p.oid,'EXECUTE')),false)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='portal_record_meeting_bot_session';`), "t");
}

function assertLedgerContractPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 42, "0042 closes the direct legacy cost-writer contract");
  assert.equal(capabilities.costEventSchemaVersion, true);
  assert.equal(capabilities.legacyCostWritersRevoked, true);
  assert.equal(queryScalar(databaseUrl, `SELECT column_default IS NOT NULL AND is_nullable = 'NO'
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='cost_events' AND column_name='schema_version';`), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT exists(
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.cost_events'::regclass
      AND conname='cost_events_schema_version_check'
      AND contype='c'
  );`), "t");

  const legacyWriters = [
    {
      label: "legacy authenticated AI ledger writer",
      signature: "public.portal_log_ai_usage(app.uuid_v7,text,integer,integer,numeric)",
      invocation: "SELECT public.portal_log_ai_usage('019f0000-0000-7000-8000-000000009421','portal.legacy.ai',1,1,null);",
      costEventId: "019f0000-0000-7000-8000-000000009421",
    },
    {
      label: "legacy service AI ledger writer",
      signature: "public.portal_log_ai_usage_service(app.uuid_v7,app.uuid_v7,integer,integer)",
      invocation: `SELECT public.portal_log_ai_usage_service('${fixture.tenantAlpha}','019f0000-0000-7000-8000-000000009424',1,1);`,
      costEventId: "019f0000-0000-7000-8000-000000009424",
    },
    {
      label: "legacy authenticated video ledger writer",
      signature: "public.portal_log_video_usage(app.uuid_v7)",
      invocation: "SELECT public.portal_log_video_usage('019f0000-0000-7000-8000-000000009422');",
      costEventId: "019f0000-0000-7000-8000-000000009422",
    },
    {
      label: "legacy service video ledger writer",
      signature: "public.portal_log_video_usage_service(app.uuid_v7,app.uuid_v7)",
      invocation: `SELECT public.portal_log_video_usage_service('${fixture.tenantAlpha}','019f0000-0000-7000-8000-000000009423');`,
      costEventId: "019f0000-0000-7000-8000-000000009423",
    },
  ];
  for (const writer of legacyWriters) {
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('${role}','${writer.signature}','EXECUTE');`), "f",
        `${writer.label} is revoked for ${role}`);
    }
    assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, writer.invocation)),
      `${writer.label} cannot write under authenticated`);
    assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, writer.invocation)),
      `${writer.label} cannot write under service_role`);
    assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.cost_events WHERE id='${writer.costEventId}';`), "0",
      `${writer.label} failure writes no cost event`);
  }
}

function assertRuntimeBridgeContractPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 43, "0043 enables the runtime bridge contract");
  for (const capability of ["runtimeChannelAdmission", "runtimeChannelGrantFences", "runtimeProviderBindingReceipts", "runtimeSceneReceipts", "runtimeKillSwitches", "runtimeDualOperatorReconciliation"]) {
    assert.equal(capabilities[capability], true, capability);
  }
}

function assertRuntimeBridgeIntegrityRepairPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 44, "0044 enables the runtime bridge receipt-integrity contract");
  assert.equal(capabilities.runtimeBridgeReceiptIntegrity, true);
}

function assertBusinessActionBridgeContractPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 51, "0051 enables the ADR-039 wave 1a business action admission contract");
  for (const capability of ["businessActionKillSwitches", "businessActionGrants", "businessActionReceipts", "businessActionLeads"]) {
    assert.equal(capabilities[capability], true, capability);
  }
}

function assertBusinessActionCalendarSchedulingPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 52, "0052 enables the ADR-039 wave 1b calendar scheduling contract");
  for (const capability of ["businessActionProposals", "businessActionCalendarReservations", "businessActionCalendarConnections"]) {
    assert.equal(capabilities[capability], true, capability);
  }
}

function assertBusinessActionCalendarCredentialReadPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 53, "0053 enables the ADR-039 wave 1b-iii decrypted refresh token read contract");
  assert.equal(capabilities.businessActionCalendarCredentialRead, true);
}

function assertBusinessActionLiveCallContextPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 54, "0054 enables the ADR-041 live-call-context read contract");
  assert.equal(capabilities.businessActionLiveCallContext, true);
  assert.equal(queryScalar(databaseUrl,
    "SELECT to_regprocedure('public.portal_business_action_call_context_service(app.uuid_v7,app.uuid_v7,text)') IS NOT NULL;"), "t");
}

function assertMeetingStatusOverloadRepairPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 45, "0045 drops the ambiguous 2-arg meeting status overload");
  assert.equal(capabilities.meetingBotStatusUpdateUnambiguous, true);
  // Reproduces the exact production failure (42725: function ... is not
  // unique) found 2026-08-18 while investigating the media-boundary P0: the
  // PostgREST calling convention for a non-terminal status omits
  // p_delivery_id/p_claim_token entirely, which was ambiguous between the
  // 0021 2-arg overload and the 0040 4-arg-with-defaults overload before
  // 0045. Asserting the call now succeeds (not just that the capability flag
  // says so) is the only way this regression would be caught again.
  assert.equal(
    queryJson(databaseUrl, asRoleSql("service_role", null,
      "SELECT public.portal_update_meeting_bot_session_status_service(p_recall_bot_id => 'nonexistent-diagnostic-probe', p_status => 'joining');")).found,
    false,
    "the 2-arg calling convention must resolve unambiguously to the surviving 4-arg overload",
  );
}

async function assertPreV48TavusStageTimestampRegression(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 47, "the pre-v48 fixture must execute the legacy settlement function");
  const tenantId = "019f0000-0000-7000-8000-000000000009";
  const agentId = "019f0000-0000-7000-8000-000000000109";
  const userId = "10000000-0000-4000-8000-000000000007";
  const actorId = "019f0000-0000-7000-8000-000000000210";
  const reservationId = "019f0000-0000-7000-8000-000000004800";
  const costEventId = "019f0000-0000-7000-8000-000000004801";
  const subscriptionId = "019f0000-0000-7000-8000-000000004802";
  const receiptId = "019f0000-0000-7000-8000-000000004803";
  const leaseToken = "019f0000-0000-7000-8000-000000004804";
  const stageTokenHash = "d".repeat(64);
  const raceBarrierLockId = 48_047;

  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email) VALUES ('${userId}','v48-pre-race@example.test');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${tenantId}','v48-pre-race','V48 Pre Race','active','local','en','UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${tenantId}','${agentId}','V48 Pre Race Agent','sales','active','default');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
      VALUES ('${userId}','${tenantId}','${actorId}','tenant_admin');
    INSERT INTO public.tenant_subscriptions(
    id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end
  ) VALUES ('${subscriptionId}','${tenantId}','cus_V48PreRace','sub_V48PreRace','piloto','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');`),
  "pre-v48 Tavus stage race subscription");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tenantId, agentId, "v48-pre-stage-race", reservationId, costEventId, "tavus",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','tavus-v48-pre-race-ref','https://tavus.daily.co/v48-pre-race',null);`)).committed, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_provider_effect_termination_service(
      '${receiptId}','${leaseToken}','${tenantId}','${userId}','${actorId}','${agentId}',
      'v48-pre-stage-race','tavus',60
    );
  `)).outcome, "dispatch_granted");

  const legacySettle = runSqlAsync(databaseUrl, asRoleSql("service_role", null, `
    BEGIN;
    SELECT pg_advisory_xact_lock(${raceBarrierLockId});
    DO $barrier$
    DECLARE deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='stage-before-v48');
        IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'pre-v48 stage barrier timeout'; END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    SELECT public.portal_settle_provider_effect_termination_service('${tenantId}','${receiptId}','${leaseToken}','provider_accepted');
    COMMIT;
  `));
  // The settlement must have an older transaction timestamp, yet run after
  // creation commits. A sleep cannot establish either fact on a busy host.
  let creator;
  try {
    await waitForAdvisoryLockHolder(databaseUrl, raceBarrierLockId);
    creator = await runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_create_tavus_stage_capability_service('${tenantId}','${agentId}','${reservationId}','${stageTokenHash}','https://tavus.daily.co/v48-pre-race');`));
  } finally {
    assertSucceeded(runSql(databaseUrl, "INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('stage-before-v48');"), "release pre-v48 stage");
    await legacySettle;
    assertSucceeded(runSql(databaseUrl, "DELETE FROM public.axtro_supabase_test_barriers WHERE name='stage-before-v48';"), "clear pre-v48 stage");
  }
  assertSucceeded(creator, "pre-v48 stage creator after the settle transaction has started");
  assert.equal(parseLastJson(creator.stdout).created, true);
  assertFailed(await legacySettle, "pre-v48 settle must fail the expiry constraint under the observed transaction ordering", /tavus_stage_expiry_chk/);
  assert.equal(queryScalar(databaseUrl, `SELECT expires_at<=updated_at+interval '45 minutes' FROM public.tavus_stage_capabilities WHERE reservation_id='${reservationId}';`), "t",
    "the legacy failure preserves the existing constraint instead of weakening it");
  assertSucceeded(runSql(databaseUrl, `
    DELETE FROM public.tavus_stage_capabilities WHERE reservation_id='${reservationId}';
    DELETE FROM public.provider_effect_termination_receipts WHERE reservation_id='${reservationId}';
    DELETE FROM public.provider_effect_reservations WHERE id='${reservationId}';
    DELETE FROM public.tenant_subscriptions WHERE id='${subscriptionId}';
  `), "isolate the pre-v48 regression fixture without deleting append-only cost evidence");
}

async function assertTerminationFencePhase(databaseUrl, { expectedSchemaVersion, expectTimestampFence }) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, expectedSchemaVersion, "the termination fence phase must observe its explicit migration version");
  assert.equal(capabilities.providerEffectTerminationFence, true);
  assert.equal(queryScalar(databaseUrl, "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.provider_effect_termination_receipts'::regclass;"), "t");
  assert.equal(queryScalar(databaseUrl, "SELECT has_function_privilege('authenticated','public.portal_begin_provider_effect_termination_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,uuid,app.uuid_v7,app.uuid_v7,text,text,integer)','EXECUTE');"), "f");

  // tenantAlpha/userAlpha/actorAlpha already has a tenant_admin membership
  // from the base prelude (line ~178): reusing it avoids inventing a new
  // membership fixture just for this phase. This phase runs immediately
  // after migrations, before any other test has given a tenant a
  // subscription. portal_begin_provider_effect_service returns
  // outcome:"capped"/bucket:"billing_status" for a tenant with none (0040
  // line ~856), identical in shape to a cap-bucket exhaustion. The
  // subscription/reservation fixtures are deleted at the end of this
  // function, same isolation pattern already used at the end of
  // assertBillingCheckoutContract.
  const tenantId = fixture.tenantAlpha;
  const agentId = fixture.agentAlpha;
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenant_subscriptions
      (id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
    VALUES ('019f0000-0000-7000-8000-000000004602','${tenantId}','cus_HarnessAlphaTermination','sub_HarnessAlphaTermination','piloto','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
  `), "termination-fence subscription fixture");

  const reservationId = "019f0000-0000-7000-8000-000000004600";
  const idempotencyKey = "termination-fence-fixture";
  assert.equal(
    queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
      tenantId, agentId, idempotencyKey, reservationId, "019f0000-0000-7000-8000-000000004601", "recall",
    ))).outcome,
    "reserved",
  );
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');`)).acquired, true);
  const providerRef = "recall-bot-termination-fixture";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','${providerRef}',null,null);`)).committed, true,
  "the fence only ever begins termination for a committed reservation with a real provider ref");

  const beginTerminationSql = (receiptId, leaseToken, overrides = {}) => `
    SELECT public.portal_begin_provider_effect_termination_service(
      '${receiptId}','${leaseToken}','${overrides.tenantId ?? tenantId}','${overrides.userId ?? fixture.userAlpha}',
      '${overrides.actorId ?? fixture.actorAlpha}','${overrides.agentId ?? agentId}','${overrides.idempotencyKey ?? idempotencyKey}',
      '${overrides.provider ?? "recall"}'${overrides.leaseSeconds ? `,${overrides.leaseSeconds}` : ""}
    );
  `;
  const beginTermination = (receiptId, leaseToken, overrides = {}) => queryJson(databaseUrl, asRoleSql("service_role", null,
    beginTerminationSql(receiptId, leaseToken, overrides)));

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_provider_effect_termination_service(
      '019f0000-0000-7000-8000-000000004603','019f0000-0000-7000-8000-000000004604','${tenantId}','${fixture.userBeta}',
      '${fixture.actorBeta}','${agentId}','${idempotencyKey}','recall'
    );`)),
  "termination requires the CALLER's actor to hold a tenant_admin membership on the target tenant: a foreign actor cannot even attempt it", /tenant admin membership required/);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    beginTerminationSql("019f0000-0000-7000-8000-000000004615", "019f0000-0000-7000-8000-000000004616", { actorId: fixture.actorBeta }))),
  "a user-to-actor mismatch is rejected with the same tenant-admin boundary", /tenant admin membership required/);
  for (const [overrides, expected] of [
    [{ agentId: fixture.agentBeta }, "not_stoppable"],
    [{ provider: "tavus" }, "not_stoppable"],
    [{ idempotencyKey: "wrong-termination-key" }, "not_started"],
  ]) {
    const result = beginTermination("019f0000-0000-7000-8000-000000004617", "019f0000-0000-7000-8000-000000004618", overrides);
    assert.deepEqual(result, { outcome: expected }, "wrong/missing target remains ref-free");
  }

  const firstReceiptId = "019f0000-0000-7000-8000-000000004605";
  const firstLeaseToken = "019f0000-0000-7000-8000-000000004606";
  const contenderReceiptId = "019f0000-0000-7000-8000-000000004607";
  const contenderLeaseToken = "019f0000-0000-7000-8000-000000004608";
  const concurrentBegins = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, beginTerminationSql(firstReceiptId, firstLeaseToken))),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, beginTerminationSql(contenderReceiptId, contenderLeaseToken))),
  ]);
  for (const result of concurrentBegins) assertSucceeded(result, "concurrent termination begin");
  const concurrentOutcomes = concurrentBegins.map((result) => parseLastJson(result.stdout));
  assert.equal(concurrentOutcomes.filter((result) => result.outcome === "dispatch_granted").length, 1, "two database connections yield exactly one dispatch lease");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.provider_effect_termination_receipts WHERE reservation_id='${reservationId}';`), "1", "one concurrent receipt row");
  const grantedIndex = concurrentOutcomes.findIndex((result) => result.outcome === "dispatch_granted");
  const granted = concurrentOutcomes[grantedIndex];
  assert.equal(granted.providerRef, providerRef, "the fence hands back the exact provider ref only to the winning server process");
  const winningReceiptId = grantedIndex === 0 ? firstReceiptId : contenderReceiptId;
  const winningLeaseToken = grantedIndex === 0 ? firstLeaseToken : contenderLeaseToken;

  const failedSettle = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_settle_provider_effect_termination_service('${tenantId}','${winningReceiptId}','${winningLeaseToken}','retryable_failure','provider_unavailable');
  `));
  assert.equal(failedSettle.outcome, "retry_after");
  assert.equal(
    beginTermination("019f0000-0000-7000-8000-000000004609", "019f0000-0000-7000-8000-000000004610").outcome,
    "retry_after",
    "a begin attempt inside the exponential backoff window must not dispatch a second provider call",
  );
  assert.equal(queryScalar(databaseUrl, `SELECT retry_after > now() FROM public.provider_effect_termination_receipts WHERE id='${winningReceiptId}';`), "t");

  const staleSettle = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_settle_provider_effect_termination_service('${tenantId}','${winningReceiptId}','${winningLeaseToken}','provider_accepted');
  `));
  assert.equal(staleSettle.outcome, "stale", "a lease already settled by the retryable-failure branch cannot be re-settled with a stale token");

  assertSucceeded(runSql(databaseUrl, `UPDATE public.provider_effect_termination_receipts SET retry_after=now()-interval '1 second' WHERE id='${winningReceiptId}';`),
    "fast-forward past the backoff window to exercise the accepted path without a real 15s wait");
  const secondReceiptId = "019f0000-0000-7000-8000-000000004611";
  const secondLeaseToken = "019f0000-0000-7000-8000-000000004612";
  const secondAttempt = beginTermination(secondReceiptId, secondLeaseToken);
  assert.equal(secondAttempt.outcome, "dispatch_granted");
  const accepted = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_settle_provider_effect_termination_service('${tenantId}','${secondReceiptId}','${secondLeaseToken}','provider_accepted');
  `));
  assert.equal(accepted.outcome, "accepted");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "completed",
    "a provider-accepted termination is the only path that marks the reservation completed");
  assert.match(
    queryScalar(databaseUrl, `SELECT provider_receipt_ref FROM public.provider_effect_termination_receipts WHERE id='${secondReceiptId}';`),
    /^termination:recall:sha256:[0-9a-f]{64}$/,
  );

  assert.equal(beginTermination("019f0000-0000-7000-8000-000000004613", "019f0000-0000-7000-8000-000000004614").outcome, "accepted",
    "a replayed begin after acceptance is idempotent, never a second dispatch");

  const expiredReservationId = "019f0000-0000-7000-8000-000000004626";
  const expiredKey = "termination-expired-lease";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tenantId, agentId, expiredKey, expiredReservationId, "019f0000-0000-7000-8000-000000004627", "recall",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${expiredReservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${expiredReservationId}','recall-expired-lease-ref',null,null);`)).committed, true);
  const expiredBegin = (receiptId, leaseToken) => beginTermination(receiptId, leaseToken, { idempotencyKey: expiredKey });
  const expiredFirstId = "019f0000-0000-7000-8000-000000004628";
  const expiredFirstLease = "019f0000-0000-7000-8000-000000004629";
  assert.equal(expiredBegin(expiredFirstId, expiredFirstLease).outcome, "dispatch_granted");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.provider_effect_termination_receipts SET lease_until=now()-interval '1 second' WHERE id='${expiredFirstId}';`), "expire live termination lease");
  const expiredSecondId = "019f0000-0000-7000-8000-000000004630";
  assert.equal(expiredBegin(expiredSecondId, "019f0000-0000-7000-8000-000000004631").outcome, "dispatch_granted", "an expired live lease creates attempt 2");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.provider_effect_termination_receipts WHERE reservation_id='${expiredReservationId}';`), "2");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_settle_provider_effect_termination_service('${tenantId}','${expiredFirstId}','${expiredFirstLease}','provider_accepted');`)).outcome, "stale",
  "stale settle after a replaced lease cannot mutate the reservation");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${expiredReservationId}';`), "committed");

  const tavusReservationId = "019f0000-0000-7000-8000-000000004632";
  const tavusTokenHash = "a".repeat(64);
  const tavusTenantId = expectTimestampFence
    ? "019f0000-0000-7000-8000-000000000008"
    : "019f0000-0000-7000-8000-000000000007";
  const tavusAgentId = expectTimestampFence
    ? "019f0000-0000-7000-8000-000000000108"
    : "019f0000-0000-7000-8000-000000000107";
  const tavusUserId = expectTimestampFence
    ? "10000000-0000-4000-8000-000000000006"
    : "10000000-0000-4000-8000-000000000005";
  const tavusActorId = expectTimestampFence
    ? "019f0000-0000-7000-8000-000000000209"
    : "019f0000-0000-7000-8000-000000000208";
  const tavusSlug = expectTimestampFence ? "termination-stage-v48" : "termination-stage-v47";
  const tavusEmail = expectTimestampFence ? "termination-stage-v48@example.test" : "termination-stage-v47@example.test";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email) VALUES ('${tavusUserId}','${tavusEmail}');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${tavusTenantId}','${tavusSlug}','Termination Stage Harness','active','local','en','UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${tavusTenantId}','${tavusAgentId}','Termination Stage Agent','sales','active','default');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role) VALUES ('${tavusUserId}','${tavusTenantId}','${tavusActorId}','tenant_admin');
    INSERT INTO public.tenant_subscriptions(id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
      VALUES ('019f0000-0000-7000-8000-000000004636','${tavusTenantId}','cus_TerminationStage','sub_TerminationStage','piloto','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
  `), "isolated Tavus termination fixture tenant");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tavusTenantId, tavusAgentId, "termination-tavus-stage", tavusReservationId, "019f0000-0000-7000-8000-000000004633", "tavus",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${tavusReservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${tavusReservationId}','tavus-termination-stage-ref','https://tavus.daily.co/termination-stage',null);`)).committed, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_create_tavus_stage_capability_service('${tavusTenantId}','${tavusAgentId}','${tavusReservationId}','${tavusTokenHash}','https://tavus.daily.co/termination-stage');`)).created, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_resolve_tavus_stage_capability_service('${tavusTokenHash}');`)).found, true);
  if (expectTimestampFence) {
    const resolverExpiryLockId = 48_049;
    assertSucceeded(runSql(databaseUrl, `UPDATE public.tavus_stage_capabilities
      SET expires_at=clock_timestamp()+interval '120 milliseconds',updated_at=clock_timestamp()
      WHERE reservation_id='${tavusReservationId}';`), "make a live stage capability expire while its row is locked");
    const resolverLocker = runSqlAsync(databaseUrl, `
      BEGIN;
      SELECT 1 FROM public.tavus_stage_capabilities WHERE reservation_id='${tavusReservationId}' FOR UPDATE;
      SELECT pg_advisory_xact_lock(${resolverExpiryLockId});
      SELECT pg_sleep(0.3);
      COMMIT;
    `);
    await waitForAdvisoryLockHolder(databaseUrl, resolverExpiryLockId);
    const delayedResolver = runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_resolve_tavus_stage_capability_service('${tavusTokenHash}');`));
    assertSucceeded(await resolverLocker, "release the stage row after its wall-clock expiry");
    assertSucceeded(await delayedResolver, "resolver waits safely for the expired stage row");
    assert.deepEqual(parseLastJson((await delayedResolver).stdout), { found: false },
      "a resolver that waited past expiry never returns a room URL based on transaction-start now()");
  }
  const tavusTermination = beginTermination("019f0000-0000-7000-8000-000000004634", "019f0000-0000-7000-8000-000000004635", { tenantId: tavusTenantId, userId: tavusUserId, actorId: tavusActorId, agentId: tavusAgentId, idempotencyKey: "termination-tavus-stage", provider: "tavus" });
  assert.equal(tavusTermination.outcome, "dispatch_granted");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_settle_provider_effect_termination_service('${tavusTenantId}','019f0000-0000-7000-8000-000000004634','019f0000-0000-7000-8000-000000004635','provider_accepted');`)).outcome, "accepted");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_resolve_tavus_stage_capability_service('${tavusTokenHash}');`)), { found: false }, "accepted Tavus termination never returns a room URL");
  assert.equal(queryScalar(databaseUrl, `SELECT revoked_at is not null FROM public.tavus_stage_capabilities WHERE reservation_id='${tavusReservationId}';`), "t");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_create_tavus_stage_capability_service('${tavusTenantId}','${tavusAgentId}','${tavusReservationId}','${"b".repeat(64)}','https://tavus.daily.co/termination-stage');`)),
  "a completed terminated Tavus reservation cannot re-open a stage capability");

  const naturalReservationId = "019f0000-0000-7000-8000-000000004637";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tavusTenantId, tavusAgentId, "termination-natural-complete", naturalReservationId, "019f0000-0000-7000-8000-000000004638", "tavus",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_mark_provider_effect_in_flight_service('${naturalReservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_commit_provider_effect_service('${naturalReservationId}','tavus-natural-complete-ref','https://tavus.daily.co/natural-complete',null);`)).committed, true);
  const naturalReceiptId = "019f0000-0000-7000-8000-000000004639";
  const naturalLeaseToken = "019f0000-0000-7000-8000-000000004640";
  assert.equal(beginTermination(naturalReceiptId, naturalLeaseToken, { tenantId: tavusTenantId, userId: tavusUserId, actorId: tavusActorId, agentId: tavusAgentId, idempotencyKey: "termination-natural-complete", provider: "tavus" }).outcome, "dispatch_granted");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.provider_effect_reservations SET state='completed',completed_at=now() WHERE id='${naturalReservationId}';`), "natural completion before termination settle");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_settle_provider_effect_termination_service('${tavusTenantId}','${naturalReceiptId}','${naturalLeaseToken}','provider_accepted');`)).outcome, "accepted", "natural completion settles the already-dispatched receipt without another provider call");

  const raceReservationId = "019f0000-0000-7000-8000-000000004641";
  const raceTokenHash = "c".repeat(64);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tavusTenantId, tavusAgentId, "termination-stage-race", raceReservationId, "019f0000-0000-7000-8000-000000004642", "tavus",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_mark_provider_effect_in_flight_service('${raceReservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_commit_provider_effect_service('${raceReservationId}','tavus-stage-race-ref','https://tavus.daily.co/stage-race',null);`)).committed, true);
  const raceReceiptId = "019f0000-0000-7000-8000-000000004643";
  const raceLeaseToken = "019f0000-0000-7000-8000-000000004644";
  assert.equal(beginTermination(raceReceiptId, raceLeaseToken, { tenantId: tavusTenantId, userId: tavusUserId, actorId: tavusActorId, agentId: tavusAgentId, idempotencyKey: "termination-stage-race", provider: "tavus" }).outcome, "dispatch_granted");
  const raceBarrierLockId = 48_048;
  const raceBarrierName = expectTimestampFence ? "stage-race-v48-created" : "stage-race-v47-created";
  const raceSettlePromise = runSqlAsync(databaseUrl, asRoleSql("service_role", null, `
    BEGIN;
    SELECT pg_advisory_xact_lock(${raceBarrierLockId});
    DO $barrier$
    DECLARE
      deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (
          SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${raceBarrierName}'
        );
        IF clock_timestamp() >= deadline THEN
          RAISE EXCEPTION 'stage race barrier timeout';
        END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    SELECT public.portal_settle_provider_effect_termination_service('${tavusTenantId}','${raceReceiptId}','${raceLeaseToken}','provider_accepted');
    COMMIT;
  `));
  await waitForAdvisoryLockHolder(databaseUrl, raceBarrierLockId);
  let raceCreate;
  try {
    raceCreate = await runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_create_tavus_stage_capability_service('${tavusTenantId}','${tavusAgentId}','${raceReservationId}','${raceTokenHash}','https://tavus.daily.co/stage-race');`));
  } finally {
    assertSucceeded(runSql(databaseUrl,
      `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${raceBarrierName}') ON CONFLICT DO NOTHING;`),
    "release Tavus stage race barrier");
  }
  const raceSettle = await raceSettlePromise;
  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${raceBarrierName}';`),
  "clear Tavus stage race barrier");
  assertSucceeded(raceCreate, "Tavus stage creator after the settle transaction has started");
  assert.equal(parseLastJson(raceCreate.stdout).created, true);
  if (!expectTimestampFence) {
    assertFailed(raceSettle, "pre-v48 Tavus stage/termination race must expose the expiry constraint failure", /tavus_stage_expiry_chk/);
  } else {
    assertSucceeded(raceSettle, "Tavus stage/termination settle with a transaction-start timestamp older than the stage");
    assert.equal(parseLastJson(raceSettle.stdout).outcome, "accepted");
    assert.equal(queryScalar(databaseUrl, `SELECT expires_at<=updated_at+interval '45 minutes' FROM public.tavus_stage_capabilities WHERE reservation_id='${raceReservationId}';`), "t",
      "the deterministic older-settle/newer-stage ordering preserves tavus_stage_expiry_chk without extending expiry");
    assert.equal(queryScalar(databaseUrl, `SELECT revoked_at is not null FROM public.tavus_stage_capabilities WHERE reservation_id='${raceReservationId}';`), "t");
    assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_resolve_tavus_stage_capability_service('${raceTokenHash}');`)), { found: false }, "the create/settle race cannot leave a live stage URL");
  }

  assertSucceeded(runSql(databaseUrl, `
    DELETE FROM public.provider_effect_termination_receipts WHERE reservation_id='${reservationId}';
    DELETE FROM public.provider_effect_termination_receipts WHERE reservation_id='${expiredReservationId}';
    DELETE FROM public.provider_effect_reservations WHERE id='${reservationId}';
    DELETE FROM public.provider_effect_reservations WHERE id='${expiredReservationId}';
    DELETE FROM public.tavus_stage_capabilities WHERE reservation_id='${tavusReservationId}';
    DELETE FROM public.provider_effect_termination_receipts WHERE reservation_id='${tavusReservationId}';
    DELETE FROM public.provider_effect_reservations WHERE id='${tavusReservationId}';
    DELETE FROM public.provider_effect_termination_receipts WHERE reservation_id='${naturalReservationId}';
    DELETE FROM public.provider_effect_reservations WHERE id='${naturalReservationId}';
    DELETE FROM public.tavus_stage_capabilities WHERE reservation_id='${raceReservationId}';
    DELETE FROM public.provider_effect_termination_receipts WHERE reservation_id='${raceReservationId}';
    DELETE FROM public.provider_effect_reservations WHERE id='${raceReservationId}';
    DELETE FROM public.tenant_subscriptions WHERE tenant_id='${tenantId}';
  `), "isolate termination-fence fixtures from later provider-budget scenarios");
}

function appSchemaPrivilegeSnapshot(databaseUrl) {
  const roles = ["anon", "authenticated", "service_role"];
  return Object.fromEntries(roles.map((role) => [role, Object.freeze({
    schemaUsage: queryScalar(databaseUrl, `SELECT has_schema_privilege('${role}','app','USAGE');`),
    uuidV7Usage: queryScalar(databaseUrl, `SELECT has_type_privilege('${role}','app.uuid_v7','USAGE');`),
    tableGrants: queryRows(databaseUrl, `
      SELECT grantee || ':' || table_name || ':' || privilege_type
      FROM information_schema.role_table_grants
      WHERE grantee='${role}' AND table_schema='app'
      ORDER BY 1;
    `),
    functionGrants: queryRows(databaseUrl, `
      SELECT grantee || ':' || routine_name || ':' || privilege_type
      FROM information_schema.role_routine_grants
      WHERE grantee='${role}' AND routine_schema='app'
      ORDER BY 1;
    `),
  })]));
}

function assertServiceRoleAppSchemaUsagePhase(databaseUrl, before) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 47, "0047 makes the service-role app schema/type grant an explicit capability");
  assert.equal(capabilities.serviceRoleAppSchemaUsage, true);
  assert.equal(queryScalar(databaseUrl, "SELECT has_schema_privilege('service_role','app','USAGE');"), "t");
  assert.equal(queryScalar(databaseUrl, "SELECT has_type_privilege('service_role','app.uuid_v7','USAGE');"), "t");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_runtime_channel_status_service(
      '${fixture.tenantAlpha}'::app.uuid_v7,'${fixture.agentAlpha}'::app.uuid_v7,'bootstrap_probe','bootstrap_probe'
    );
  `)), { enabled: false }, "the typed, inert service RPC becomes callable after only the schema/type grant");
  assert.equal(queryScalar(databaseUrl, "SELECT has_function_privilege('service_role','public.portal_record_worker_heartbeat_service(text,app.uuid_v7,text,text,text,text,jsonb)','EXECUTE');"), "t",
    "service_role retains the heartbeat RPC boundary without a direct table grant");

  const after = appSchemaPrivilegeSnapshot(databaseUrl);
  for (const role of ["anon", "authenticated"]) {
    assert.deepEqual(after[role], before[role], `0047 does not alter app schema, type, table, or function privileges for ${role}`);
  }
  assert.deepEqual(after.service_role.tableGrants, before.service_role.tableGrants,
    "0047 grants no service-role table privilege in app");
  assert.deepEqual(after.service_role.functionGrants, before.service_role.functionGrants,
    "0047 grants no service-role function privilege in app");
}

function assertTavusStageSettlementTimestampPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 48, "0048 makes the Tavus settle timestamp fence an explicit capability");
  assert.equal(capabilities.tavusStageExpiryConcurrencyFence, true);
  for (const signature of [
    "public.portal_settle_provider_effect_termination_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text)",
    "public.portal_resolve_tavus_stage_capability_service(text)",
    "public.portal_revoke_tavus_stage_capability_service(app.uuid_v7)",
  ]) {
    const definition = queryRows(databaseUrl, "SELECT regexp_replace(pg_get_functiondef('" + signature + "'::regprocedure), '\\s+', '', 'g');").join("");
    assert.match(definition, /v_stage_mutation_at:=clock_timestamp\(\)/,
      `${signature} captures a wall-clock timestamp after its locks`);
    assert.match(definition, /updated_at=greatest\(updated_at,v_stage_mutation_at,expires_at-interval'45minutes'\)/,
      `${signature} retains the 45-minute expiry bound while preventing a stale transaction timestamp from moving updated_at backwards`);
    if (signature === "public.portal_resolve_tavus_stage_capability_service(text)") {
      assert.match(definition, /c\.expires_at<=v_stage_mutation_at/,
        "the resolver compares expiry to wall time captured after acquiring its row lock");
    }
  }
}

function assertPortalTextPreviewCapabilityPhase(databaseUrl) {
  const serverVersionNum = Number(queryScalar(databaseUrl,
    "SELECT current_setting('server_version_num');"));
  assert.ok(Number.isInteger(serverVersionNum)
      && serverVersionNum >= 170000 && serverVersionNum < 180000,
  `canonical-envelope fingerprint requires PostgreSQL 17, received ${serverVersionNum}`);
  assert.equal(queryScalar(databaseUrl, `
    SELECT md5(regexp_replace(lower(pg_get_constraintdef(oid)),'\\s+','','g'))
    FROM pg_constraint
    WHERE conrelid='public.events_outbox'::regclass
      AND conname='events_outbox_event_document_canonical_check';
  `), "d9b3dba3ee3f690c55df3d1001446d9b",
  "PostgreSQL exposes the exact normalized canonical-envelope constraint fingerprint");
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 49, "0049 publishes the Portal text preview capability version");
  assert.equal(capabilities.portalTextPreviewAdmission, true);
  assert.equal(capabilities.portalTextPreviewTurnFence, true);
  assert.equal(capabilities.portalTextTranscriptOptIn, true);
  assert.equal(capabilities.portalTextPreviewCleanup, true);
  assert.equal(capabilities.portalTextPreviewCanonicalOutbox, true);
  assert.equal(capabilities.portalTextPreviewSecurityBoundary, true);
  assert.equal(capabilities.portalTextPreviewEgressAuthorization, true);
  assert.equal(capabilities.portalTextPreviewProviderFailureReceipt, true);
  assert.equal(capabilities.legacyAuthenticatedChatTranscriptWriterAvailable, true);
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM (VALUES
      ('public.portal_begin_ai_usage_reservation_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,integer,integer,numeric)'::regprocedure),
      ('public.portal_mark_ai_usage_in_flight_service(app.uuid_v7)'::regprocedure),
      ('public.portal_commit_ai_usage_service(app.uuid_v7,integer,integer,numeric)'::regprocedure),
      ('public.portal_release_ai_usage_service(app.uuid_v7,text)'::regprocedure),
      ('public.portal_mark_ai_usage_unknown_service(app.uuid_v7,text)'::regprocedure)
    ) AS expected(oid)
    JOIN pg_proc p ON p.oid=expected.oid
    WHERE coalesce(p.proconfig,'{}'::text[])
      @> ARRAY['lock_timeout=2s','statement_timeout=15s'];
  `), "5", "all AI ledger mutation RPCs publish bounded server-side timeouts");
  for (const table of [
    "portal_text_preview_privacy_policies",
    "portal_text_preview_admissions",
    "portal_text_preview_turn_claims",
    "portal_text_preview_egress_authorizations",
    "portal_text_preview_transcript_writes",
  ]) {
    assert.equal(queryScalar(databaseUrl,
      `SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.${table}'::regclass;`), "t",
    `${table} must enforce RLS before the runtime can use it`);
  }
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    ALTER TABLE public.portal_text_preview_admissions NO FORCE ROW LEVEL SECURITY;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewSecurityBoundary, false, "RLS mutation closes the capability");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    GRANT EXECUTE ON FUNCTION public.portal_complete_text_preview_turn_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,integer,text,text,text,text,text) TO authenticated;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewSecurityBoundary, false, "execute-grant mutation closes the capability");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    GRANT SELECT ON TABLE public.portal_text_preview_admissions TO authenticated;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewSecurityBoundary, false, "direct-table-grant mutation closes the capability");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    DROP INDEX public.portal_text_preview_turn_claims_generation_fence_uidx;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewTurnFence, false, "generation-fence mutation closes the capability");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    ALTER TABLE public.events_outbox DROP CONSTRAINT events_outbox_event_document_canonical_check;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewCanonicalOutbox, false, "canonical-envelope mutation closes the capability");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    ALTER TABLE public.events_outbox DROP CONSTRAINT events_outbox_event_document_canonical_check;
    ALTER TABLE public.events_outbox
      ADD CONSTRAINT events_outbox_event_document_canonical_check CHECK (true);
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewCanonicalOutbox, false, "CHECK(true) cannot impersonate the canonical-envelope capability");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    DO $mutation$
    DECLARE v_definition text;
    BEGIN
      SELECT pg_get_constraintdef(oid) INTO v_definition
      FROM pg_constraint
      WHERE conrelid='public.events_outbox'::regclass
        AND conname='events_outbox_event_document_canonical_check';
      ALTER TABLE public.events_outbox DROP CONSTRAINT events_outbox_event_document_canonical_check;
      EXECUTE 'ALTER TABLE public.events_outbox ADD CONSTRAINT events_outbox_event_document_canonical_check '
        ||v_definition||' NOT VALID';
    END
    $mutation$;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewCanonicalOutbox, false, "an exact but unvalidated CHECK cannot publish readiness");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    GRANT EXECUTE ON FUNCTION app.portal_enqueue_text_preview_event(
      app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,bigint,text,
      app.uuid_v7,app.uuid_v7,jsonb,timestamptz
    ) TO service_role;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewCanonicalOutbox, false, "direct event-writer grant closes the capability");
  assert.equal(queryScalar(databaseUrl,
    "SELECT has_function_privilege('authenticated','public.portal_upsert_conversation_transcript(app.uuid_v7,app.uuid_v7,text,text,jsonb,timestamp with time zone)','EXECUTE');"), "t",
  "v49 preserves the exact authenticated v48 transcript writer for expand/contract rollback");
  assert.equal(queryScalar(databaseUrl,
    "SELECT has_function_privilege('anon','public.portal_upsert_conversation_transcript(app.uuid_v7,app.uuid_v7,text,text,jsonb,timestamp with time zone)','EXECUTE') OR has_function_privilege('service_role','public.portal_upsert_conversation_transcript(app.uuid_v7,app.uuid_v7,text,text,jsonb,timestamp with time zone)','EXECUTE');"), "f",
  "v49 does not broaden the legacy writer beyond its authenticated caller");
  assert.deepEqual(queryRows(databaseUrl, `
    SELECT jsonb_typeof((event_document->>'payload_json')::jsonb)
    FROM public.events_outbox
    WHERE id in (
      '019f0000-0000-7000-8000-000000009480',
      '019f0000-0000-7000-8000-000000009484'
    )
    ORDER BY id;
  `), ["array", "number"], "v49 keeps valid historical scalar and array payload envelopes");
  assertFailed(runSql(databaseUrl, `
    INSERT INTO public.events_outbox(
      tenant_id,id,event_id,aggregate_type,aggregate_id,aggregate_version,
      event_type,event_version,event_document,status,attempts,available_at,created_at
    )
    SELECT tenant_id,'019f0000-0000-7000-8000-000000009488',
      '019f0000-0000-7000-8000-00000000abcd',aggregate_type,aggregate_id,
      aggregate_version,event_type,event_version,
      event_document||jsonb_build_object(
        'event_id',upper('019f0000-0000-7000-8000-00000000abcd')
      ),status,attempts,available_at,created_at
    FROM public.events_outbox WHERE id='019f0000-0000-7000-8000-000000009480';
  `), "uppercase UUID strings are rejected for new outbox rows",
  /events_outbox_event_document_canonical_check/);
  assertFailed(runSql(databaseUrl, `
    INSERT INTO public.events_outbox(
      tenant_id,id,event_id,aggregate_type,aggregate_id,aggregate_version,
      event_type,event_version,event_document,status,attempts,available_at,created_at
    )
    SELECT tenant_id,'019f0000-0000-7000-8000-000000009489',
      '019f0000-0000-7000-8000-00000000abce',aggregate_type,aggregate_id,
      aggregate_version,event_type,event_version,
      event_document||jsonb_build_object(
        'event_id','019f0000-0000-7000-8000-00000000abce',
        'occurred_at','2026-08-25'
      ),status,attempts,available_at,created_at
    FROM public.events_outbox WHERE id='019f0000-0000-7000-8000-000000009480';
  `), "date-only timestamps are rejected for new outbox rows",
  /events_outbox_event_document_canonical_check/);
  assertFailed(runSql(databaseUrl, `
    INSERT INTO public.events_outbox(
      tenant_id,id,event_id,aggregate_type,aggregate_id,aggregate_version,
      event_type,event_version,event_document,status,attempts,available_at,created_at
    )
    SELECT tenant_id,'019f0000-0000-7000-8000-00000000948a',
      '019f0000-0000-7000-8000-00000000abcf','888',aggregate_id,
      aggregate_version,'777',event_version,
      event_document||jsonb_build_object(
        'schema_version',2,
        'event_id','019f0000-0000-7000-8000-00000000abcf',
        'event_type',777,
        'event_version',event_version::text,
        'aggregate_type',888,
        'aggregate_version',aggregate_version::text
      ),status,attempts,available_at,created_at
    FROM public.events_outbox WHERE id='019f0000-0000-7000-8000-000000009480';
  `), "matching SQL columns cannot mask incompatible JSON scalar types",
  /events_outbox_event_document_canonical_check/);
}

function seedPreV58PortalTextPreviewOrphanReference(databaseUrl) {
  const ids = Object.freeze({
    policy: "019f0000-0000-7000-8000-0000000097b0",
    admission: "019f0000-0000-7000-8000-0000000097b1",
    session: "019f0000-0000-7000-8000-0000000097b2",
    presenter: "019f0000-0000-7000-8000-0000000097b3",
    identity: "019f0000-0000-7000-8000-0000000097b4",
    dataUse: "019f0000-0000-7000-8000-0000000097b5",
    essential: "019f0000-0000-7000-8000-0000000097b6",
    transcriptConsent: "019f0000-0000-7000-8000-0000000097b7",
    transcript: "019f0000-0000-7000-8000-0000000097b8",
    claim: "019f0000-0000-7000-8000-0000000097b9",
    attempt: "019e0000-0000-7000-8000-0000000097b9",
    outcomeEvent: "019f0000-0000-7000-8000-0000000097ba",
    outcomeOutbox: "019f0000-0000-7000-8000-0000000097bb",
  });
  const eventIds = Array.from({ length: 12 }, (_, index) => (
    `019f0000-0000-7000-8000-${(0x97c0 + index).toString(16).padStart(12, "0")}`
  ));
  const profileFingerprint = "sha256:5062dd979ac79778052389f27069a16dfa8f33fb175d38181774415b1ff585b8";
  const providerFingerprint = "sha256:70e60ec32d8a29d0f6264a0545e2ea1d215d02fe164d90dadaa63e99e59472de";
  const commandFingerprint = "7".repeat(64);
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT public.portal_provision_text_preview_privacy_policy_service(
      '${ids.policy}','${fixture.tenantAlpha}','US-FL','1.0.0','sha256:${"8".repeat(64)}',
      clock_timestamp()-interval '1 minute',clock_timestamp()+interval '30 days'
    );
  `), { outcome: "provisioned", policyId: ids.policy });
  const admission = queryJson(databaseUrl, `
    SELECT public.portal_admit_text_preview_service(
      '${ids.admission}','${fixture.userAlpha}','${fixture.agentAlpha}','${ids.session}','${ids.presenter}',
      '${"6".repeat(64)}','openrouter_portal_text_persisted_v1','1.0.0','${profileFingerprint}',
      '${providerFingerprint}','${commandFingerprint}','${ids.identity}','portal-text-preview-v1','${"4".repeat(64)}',
      '${ids.dataUse}','portal-text-preview-v1','${"5".repeat(64)}','${ids.essential}',
      '${ids.transcriptConsent}','${ids.transcript}',true,false,
      '0123456789abcdef0123456789abcdef','${ids.admission}',
      ${eventIds.map((id) => `'${id}'`).join(",")}
    );
  `);
  assert.equal(admission.persistent_transcript, true);
  assert.equal(queryJson(databaseUrl, `
    SELECT public.portal_acquire_text_preview_turn_service(
      '${ids.claim}','${ids.attempt}','${ids.admission}','${"9".repeat(64)}','${commandFingerprint}',0,
      '${ids.outcomeEvent}','${ids.outcomeOutbox}'
    );
  `).outcome, "acquired");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT public.portal_complete_text_preview_turn_service(
      '${ids.admission}','${ids.claim}','${ids.attempt}',0,'${commandFingerprint}',
      'hmac-sha256:${"a".repeat(64)}',null,'legacy orphan user turn','legacy orphan assistant turn'
    );
  `), { outcome: "succeeded", persistence: "saved", providerRequestId: null });
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT public.portal_delete_conversation_transcript_service(
      '${fixture.tenantAlpha}','${ids.transcript}'
    );
  `), { ok: true, id: ids.transcript });
  assert.equal(queryScalar(databaseUrl, `
    SELECT (a.transcript_id='${ids.transcript}') AND (w.transcript_id='${ids.transcript}')
      AND NOT EXISTS(
        SELECT 1 FROM public.conversation_transcripts t
        WHERE t.tenant_id=a.tenant_id AND t.id=a.transcript_id
      )
    FROM public.portal_text_preview_admissions a
    JOIN public.portal_text_preview_transcript_writes w
      ON w.tenant_id=a.tenant_id AND w.admission_id=a.id
    WHERE a.id='${ids.admission}' AND w.claim_id='${ids.claim}';
  `), "t", "v57 permits a valid content-free receipt to retain an orphan transcript identifier");
  return Object.freeze({ ...ids, commandFingerprint, eventIds });
}

function assertPortalTextPreviewGenerationPreflightRollback(databaseUrl, preV58) {
  const generationTenClaim = "019f0000-0000-7000-8000-0000000097d0";
  assertSucceeded(runSql(databaseUrl, `
    WITH observed AS (SELECT clock_timestamp() AS at)
    INSERT INTO public.portal_text_preview_turn_claims(
      id,attempt_id,tenant_id,admission_id,actor_id,agent_id,generation,
      command_ref_hash,command_fingerprint,outcome_event_id,outcome_outbox_id,
      state,reason_code,acquired_at,lease_expires_at,finished_at
    )
    SELECT '${generationTenClaim}','019e0000-0000-7000-8000-0000000097d0',
      a.tenant_id,a.id,a.actor_id,a.agent_id,10,
      '${"b".repeat(64)}','${"c".repeat(64)}',
      '019f0000-0000-7000-8000-0000000097d1','019f0000-0000-7000-8000-0000000097d2',
      'failed','generation_failed',observed.at,observed.at+interval '90 seconds',observed.at
    FROM public.portal_text_preview_admissions a CROSS JOIN observed
    WHERE a.id='${preV58.admission}';
  `), "seed a synthetic v57 generation-10 receipt for migration rollback proof");
  assertFailed(runFile(databaseUrl, join(supabaseMigrationDirectory,
    "0058_portal_text_preview_authority_repair.sql")),
  "v58 refuses historical generation 10 without rewriting evidence",
  /historical generation outside 0\.\.9 requires operator reconciliation/);
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_turn_claims WHERE id='${generationTenClaim}';`), "1",
  "failed preflight preserves the historical row that blocked migration");
  assert.equal(queryScalar(databaseUrl,
    "SELECT to_regprocedure('public.portal_admit_text_preview_authenticated(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,app.uuid_v7,text,text,app.uuid_v7,text,text,app.uuid_v7,app.uuid_v7,app.uuid_v7,boolean,boolean,text,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7)') IS NULL;"),
  "t", "failed preflight leaves no partial admission wrapper");
  assert.equal(queryScalar(databaseUrl,
    "SELECT to_regprocedure('app.portal_acquire_text_preview_turn_v49(app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,integer,app.uuid_v7,app.uuid_v7)') IS NULL;"),
  "t", "failed preflight leaves no partial function move");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();")).version, 57,
  "failed preflight preserves the complete v57 capability document");
  assert.equal(queryScalar(databaseUrl, `
    SELECT has_function_privilege('service_role',p.oid,'EXECUTE')
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='portal_admit_text_preview_service';
  `), "t", "failed preflight rolls back the historical admission revoke");
  assert.equal(queryScalar(databaseUrl, `
    SELECT regexp_replace(lower(pg_get_constraintdef(oid)),'[\\s()]','','g')
    FROM pg_constraint
    WHERE conrelid='public.portal_text_preview_turn_claims'::regclass
      AND conname='portal_text_preview_turn_claims_generation_chk';
  `), "checkgeneration>=0andgeneration<=10000000",
  "failed preflight preserves the v49 generation constraint exactly");
  assert.equal(queryScalar(databaseUrl,
    "SELECT count(*) FROM public.axtro_supabase_test_migrations;"), "57",
  "failed preflight receives no migration receipt");
  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.portal_text_preview_turn_claims WHERE id='${generationTenClaim}';`),
  "remove only the synthetic generation-10 test fixture before the real migration");
}

function assertPortalTextPreviewAuthorityRepairPhase(databaseUrl, v57Capabilities, preV58) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 58);
  assert.equal(capabilities.portalTextPreviewAdmission, true);
  assert.equal(capabilities.portalTextPreviewAuthorityRepair, true);
  assert.equal(capabilities.portalTextPreviewSecurityBoundary, true);
  assert.equal(capabilities.portalTextTranscriptOptIn, true);

  const v58Overrides = new Set([
    "version",
    "portalTextPreviewAdmission",
    "portalTextPreviewSecurityBoundary",
    "portalTextTranscriptOptIn",
  ]);
  for (const [key, value] of Object.entries(v57Capabilities)) {
    if (!v58Overrides.has(key)) {
      assert.deepEqual(capabilities[key], value, `v58 preserves the v57 capability union member ${key}`);
    }
  }

  assert.equal(queryScalar(databaseUrl, `
    SELECT p.proargnames::text
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='portal_admit_text_preview_authenticated';
  `), "{p_admission_id,p_agent_id,p_session_id,p_presenter_id,p_client_session_ref_hash,p_profile_id,p_profile_version,p_profile_fingerprint,p_provider_configuration_fingerprint,p_command_fingerprint,p_identity_disclosure_id,p_identity_disclosure_version,p_identity_disclosure_hash,p_data_use_disclosure_id,p_data_use_disclosure_version,p_data_use_disclosure_hash,p_essential_consent_id,p_transcript_consent_id,p_transcript_id,p_persistent_transcript,p_expect_existing,p_trace_id,p_correlation_id,p_session_created_event_id,p_session_created_outbox_id,p_session_prepared_event_id,p_session_prepared_outbox_id,p_disclosure_event_id,p_disclosure_outbox_id,p_consent_event_id,p_consent_outbox_id,p_activated_event_id,p_activated_outbox_id,p_cleanup_event_id,p_cleanup_outbox_id}",
  "the PostgREST admission boundary exposes no user_id or tenant_id argument");

  for (const functionName of [
    "portal_admit_text_preview_authenticated",
    "portal_admit_text_preview_service",
  ]) {
    assert.equal(queryScalar(databaseUrl, `
      SELECT NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
        AND NOT EXISTS(
          SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
          WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE'
        )
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname='${functionName}';
    `), "t", `${functionName} remains owner-only through M6-02`);
  }
  assert.equal(queryScalar(databaseUrl, `
    SELECT position('ifp_persistent_transcriptistrue' in normalized)>0
      AND position('ifp_persistent_transcriptistrue' in normalized)
        < position('returnpublic.portal_admit_text_preview_service' in normalized)
    FROM (
      SELECT regexp_replace(lower(pg_get_functiondef(p.oid)),'\\s+','','g') normalized
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname='portal_admit_text_preview_authenticated'
    ) definition;
  `), "t", "persistent admission is rejected before the historical owner-only primitive");

  for (const [table, constraint] of [
    ["portal_text_preview_turn_claims", "portal_text_preview_turn_claims_generation_chk"],
    ["portal_text_preview_egress_authorizations", "portal_text_preview_egress_generation_chk"],
    ["portal_text_preview_transcript_writes", "portal_text_preview_transcript_writes_generation_chk"],
  ]) {
    assert.equal(queryScalar(databaseUrl, `
      SELECT convalidated
        AND regexp_replace(lower(pg_get_constraintdef(oid)),'[\\s()]','','g')='checkgeneration>=0andgeneration<=9'
      FROM pg_constraint
      WHERE conrelid='public.${table}'::regclass AND conname='${constraint}';
    `), "t", `${table} enforces the zero-through-nine exchange fence`);
  }

  for (const functionName of [
    "portal_acquire_text_preview_turn_service",
    "portal_authorize_text_preview_egress_service",
    "portal_complete_text_preview_turn_service",
    "portal_reconcile_text_preview_provider_response_service",
    "portal_fail_text_preview_turn_service",
  ]) {
    assert.equal(queryScalar(databaseUrl, `
      SELECT position('notbetween0and9' in regexp_replace(lower(pg_get_functiondef(p.oid)),'[\\s()]','','g'))>0
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname='${functionName}';
    `), "t", `${functionName} rejects generation 10 before entering its v49 implementation`);
  }

  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM pg_constraint c
    WHERE c.conname in (
      'portal_text_preview_admissions_transcript_fkey',
      'portal_text_preview_writes_transcript_fkey'
    )
      AND c.contype='f'
      AND c.convalidated
      AND c.confrelid='public.conversation_transcripts'::regclass
      AND c.confdeltype='n';
  `), "2", "both preview transcript references are validated, tenant-composite and deletion-safe");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM pg_trigger
    WHERE tgname in (
      'portal_text_preview_admissions_append_only',
      'portal_text_preview_transcript_writes_append_only'
    )
      AND NOT tgisinternal
      AND tgenabled in ('O','A')
      AND tgfoid='app.prevent_text_preview_reference_mutation()'::regprocedure;
  `), "2", "append-only evidence permits only FK-driven transcript unlinking");
  assert.equal(queryScalar(databaseUrl, `
    SELECT (a.transcript_id is null) AND (w.transcript_id is null)
      AND NOT EXISTS(
        SELECT 1 FROM public.conversation_transcripts t
        WHERE t.tenant_id=a.tenant_id AND t.id='${preV58.transcript}'
      )
    FROM public.portal_text_preview_admissions a
    JOIN public.portal_text_preview_transcript_writes w
      ON w.tenant_id=a.tenant_id AND w.admission_id=a.id
    WHERE a.id='${preV58.admission}' AND w.claim_id='${preV58.claim}';
  `), "t", "v58 normalizes only the orphan identifiers and preserves both evidence rows");

  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    GRANT EXECUTE ON FUNCTION public.portal_admit_text_preview_authenticated(
      app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,
      app.uuid_v7,text,text,app.uuid_v7,text,text,app.uuid_v7,app.uuid_v7,app.uuid_v7,
      boolean,boolean,text,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,
      app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7
    ) TO authenticated;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewAdmission, false,
  "capability closes if the future admission boundary receives an early grant");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    GRANT EXECUTE ON FUNCTION public.portal_admit_text_preview_service(
      app.uuid_v7,uuid,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,
      app.uuid_v7,text,text,app.uuid_v7,text,text,app.uuid_v7,app.uuid_v7,app.uuid_v7,
      boolean,boolean,text,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,
      app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7
    ) TO service_role;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextPreviewAuthorityRepair, false,
  "capability closes if the arbitrary-user historical admission regains a grant");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    ALTER TABLE public.portal_text_preview_transcript_writes
      DROP CONSTRAINT portal_text_preview_writes_transcript_fkey;
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextTranscriptOptIn, false,
  "capability closes if either exact tenant-composite transcript reference drifts");
  assert.equal(queryJson(databaseUrl, `
    BEGIN;
    DROP TRIGGER portal_text_preview_transcript_writes_append_only
      ON public.portal_text_preview_transcript_writes;
    CREATE TRIGGER portal_text_preview_transcript_writes_append_only
      BEFORE UPDATE OR DELETE ON public.portal_text_preview_transcript_writes
      FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();
    SELECT public.portal_schema_capabilities_service();
    ROLLBACK;
  `).portalTextTranscriptOptIn, false,
  "capability closes if the narrow orphan-unlink trigger drifts");
}

function seedPreV49CanonicalOutboxPayloadShapes(databaseUrl) {
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.events_outbox(
      tenant_id,id,event_id,aggregate_type,aggregate_id,aggregate_version,
      event_type,event_version,event_document,status,attempts,available_at,created_at
    ) VALUES
    (
      '${fixture.tenantAlpha}','019f0000-0000-7000-8000-000000009480',
      '019f0000-0000-7000-8000-000000009481','legacy_fixture',
      '019f0000-0000-7000-8000-000000009482',1,'legacy.shape',1,
      jsonb_build_object(
        'schema_version','2.0.0','event_id','019f0000-0000-7000-8000-000000009481',
        'event_type','legacy.shape','event_version',1,'aggregate_type','legacy_fixture',
        'aggregate_id','019f0000-0000-7000-8000-000000009482','aggregate_version',1,
        'tenant_id','${fixture.tenantAlpha}','session_id',null,'producer','portal.v48.fixture',
        'trace_id','0123456789abcdef0123456789abcdef',
        'correlation_id','019f0000-0000-7000-8000-000000009483','causation_id',null,
        'data_classification','internal','payload_json','[]',
        'occurred_at','2026-08-25T12:00:00.000Z'
      ),'pending',0,'2026-08-25T12:00:00.000Z','2026-08-25T12:00:00.000Z'
    ),
    (
      '${fixture.tenantAlpha}','019f0000-0000-7000-8000-000000009484',
      '019f0000-0000-7000-8000-000000009485','legacy_fixture',
      '019f0000-0000-7000-8000-000000009486',1,'legacy.shape',1,
      jsonb_build_object(
        'schema_version','2.0.0','event_id','019f0000-0000-7000-8000-000000009485',
        'event_type','legacy.shape','event_version',1,'aggregate_type','legacy_fixture',
        'aggregate_id','019f0000-0000-7000-8000-000000009486','aggregate_version',1,
        'tenant_id','${fixture.tenantAlpha}','session_id',null,'producer','portal.v48.fixture',
        'trace_id','fedcba9876543210fedcba9876543210',
        'correlation_id','019f0000-0000-7000-8000-000000009487','causation_id',null,
        'data_classification','internal','payload_json','42',
        'occurred_at','2026-08-25T12:00:01.000Z'
      ),'pending',0,'2026-08-25T12:00:01.000Z','2026-08-25T12:00:01.000Z'
    );
  `), "seed valid v48 array and scalar outbox envelopes before the v49 global constraint");
}

function assertMigrationCapabilities(databaseUrl) {
  assert.equal(queryScalar(databaseUrl, "SELECT to_regprocedure('public.portal_schema_capabilities_service()') IS NOT NULL;"), "t");
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 58);
  assert.equal(capabilities.providerEffectReservations, true);
  assert.equal(capabilities.billingUsageOutbox, true);
  assert.equal(capabilities.recallWebhookDedupe, true);
  assert.equal(capabilities.tavusWebhookCapabilities, true);
  assert.equal(capabilities.tavusWebhookCapabilityLifecycle, true);
  assert.equal(capabilities.providerEffectReconciliation, true);
  assert.equal(capabilities.aiUsageReservations, true);
  assert.equal(capabilities.aiUsageReconciliation, true);
  assert.equal(capabilities.tavusCustomerDeliveryReceipts, true);
  assert.equal(capabilities.tavusStageCapabilities, true);
  assert.equal(capabilities.recallTenantBinding, true);
  assert.equal(capabilities.workerHeartbeats, true);
  assert.equal(capabilities.providerTranscriptService, true);
  assert.equal(capabilities.billingCheckoutIntents, true);
  assert.equal(capabilities.strictSubscriptionIdentity, true);
  assert.equal(capabilities.legacySubscriptionWriterRevoked, true);
  assert.equal(capabilities.costEventSchemaVersion, true);
  assert.equal(capabilities.legacyCostWritersRevoked, true);
  assert.equal(capabilities.authenticatedProviderTranscriptPreclaimBlocked, true);
  assert.equal(capabilities.authenticatedMeetingBotPreclaimBlocked, true);
  assert.equal(capabilities.runtimeChannelAdmission, true);
  assert.equal(capabilities.runtimeChannelGrantFences, true);
  assert.equal(capabilities.runtimeProviderBindingReceipts, true);
  assert.equal(capabilities.runtimeSceneReceipts, true);
  assert.equal(capabilities.runtimeKillSwitches, true);
  assert.equal(capabilities.runtimeDualOperatorReconciliation, true);
  assert.equal(capabilities.runtimeBridgeReceiptIntegrity, true);
  assert.equal(capabilities.meetingBotStatusUpdateUnambiguous, true);
  assert.equal(capabilities.providerEffectTerminationFence, true);
  assert.equal(capabilities.serviceRoleAppSchemaUsage, true);
  assert.equal(capabilities.tavusStageExpiryConcurrencyFence, true);
  assert.equal(capabilities.businessActionKillSwitches, true);
  assert.equal(capabilities.businessActionGrants, true);
  assert.equal(capabilities.businessActionReceipts, true);
  assert.equal(capabilities.businessActionLeads, true);
  assert.equal(capabilities.businessActionProposals, true);
  assert.equal(capabilities.businessActionCalendarReservations, true);
  assert.equal(capabilities.businessActionCalendarConnections, true);
  assert.equal(capabilities.businessActionCalendarCredentialRead, true);
  assert.equal(capabilities.meetingTerminalNotificationOutbox, true);
  assert.equal(capabilities.meetingTerminalNotificationAtomicEnqueue, true);
  assert.equal(capabilities.meetingTerminalNotificationLegacyClaimDisabled, true);
  assert.equal(capabilities.meetingTerminalNotificationBoundedUnknown, true);
  assert.equal(capabilities.meetingTerminalNotificationWorkerHeartbeat, true);
  assert.equal(capabilities.businessActionLiveCallContext, true);
  assert.equal(capabilities.businessActionEmailLengthBound, true);
  assert.equal(capabilities.portalTextPreviewAdmission, true);
  assert.equal(capabilities.portalTextPreviewTurnFence, true);
  assert.equal(capabilities.portalTextPreviewEgressAuthorization, true);
  assert.equal(capabilities.portalTextPreviewProviderFailureReceipt, true);
  assert.equal(capabilities.portalTextTranscriptOptIn, true);
  assert.equal(capabilities.portalTextPreviewCleanup, true);
  assert.equal(capabilities.portalTextPreviewCanonicalOutbox, true);
  assert.equal(capabilities.portalTextPreviewSecurityBoundary, true);
  assert.equal(capabilities.legacyAuthenticatedChatTranscriptWriterAvailable, true);
  assert.equal(capabilities.meetingTerminalNotificationClaim, false);
  assertBusinessActionCapabilityAclDrift(databaseUrl);
  assert.equal(queryScalar(databaseUrl, "SELECT to_regclass('public.provider_effect_reservations') IS NOT NULL;"), "t");
  assert.equal(queryScalar(databaseUrl, "SELECT to_regclass('public.billing_usage_outbox') IS NOT NULL;"), "t");
  for (const signature of [
    "public.portal_begin_billing_checkout_intent_service(app.uuid_v7,app.uuid_v7,uuid,text,text,text,boolean,integer,integer,text,text,text,text,timestamp with time zone)",
    "public.portal_mark_billing_checkout_dispatched_service(app.uuid_v7)",
    "public.portal_bind_billing_checkout_session_service(app.uuid_v7,text,text,timestamp with time zone)",
    "public.portal_release_billing_checkout_intent_service(app.uuid_v7,text)",
    "public.portal_apply_billing_checkout_event_service(text,text,timestamp with time zone,app.uuid_v7,text,app.uuid_v7,text,text,text,text)",
    "public.portal_apply_tenant_subscription_event_service(text,text,timestamp with time zone,app.uuid_v7,text,text,text,text,timestamp with time zone,timestamp with time zone,app.uuid_v7)",
  ]) assert.equal(queryScalar(databaseUrl, `SELECT to_regprocedure('${signature}') IS NOT NULL;`), "t", `${signature} capability procedure`);
  assertSucceeded(runSql(databaseUrl, "DROP INDEX public.billing_checkout_intents_subscription_uidx;"),
    "strict subscription capability live-computation fixture");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();")).strictSubscriptionIdentity, false,
  "strict subscription capability reflects a missing ownership index instead of a migration constant");
  assertSucceeded(runSql(databaseUrl, `CREATE UNIQUE INDEX billing_checkout_intents_subscription_uidx
    ON public.billing_checkout_intents(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;`),
  "restore strict subscription ownership index");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();")).strictSubscriptionIdentity, true);
}

async function assertMeetingTerminalNotificationClaimPhase(databaseUrl) {
  const pendingBotId = "40000000-0000-4000-8000-000000000050";
  const terminalBotId = "40000000-0000-4000-8000-000000000051";
  const concurrentBotId = "40000000-0000-4000-8000-000000000052";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.meeting_bot_sessions
      (id,tenant_id,agent_id,recall_bot_id,meeting_url,status)
    VALUES
      ('019f0000-0000-7000-8000-000000005050','${fixture.tenantAlpha}','${fixture.agentAlpha}','${pendingBotId}','https://meet.example.test/pending','in_call'),
      ('019f0000-0000-7000-8000-000000005051','${fixture.tenantAlpha}','${fixture.agentAlpha}','${terminalBotId}','https://meet.example.test/terminal','ended'),
      ('019f0000-0000-7000-8000-000000005052','${fixture.tenantAlpha}','${fixture.agentAlpha}','${concurrentBotId}','https://meet.example.test/concurrent','failed');
  `), "meeting terminal notification claim fixtures");

  const claim = (botId) => queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_meeting_terminal_notification_service('${botId}');`));
  assert.equal(claim("40000000-0000-4000-8000-000000000099"), "f",
    "an unknown Recall bot cannot claim a notification");
  assert.equal(claim(pendingBotId), "f",
    "a nonterminal meeting cannot claim a terminal notification");
  assert.equal(claim(terminalBotId), "t",
    "the first terminal claim atomically consumes the notification slot");
  assert.equal(claim(terminalBotId), "f",
    "a replay cannot claim the same terminal notification twice");
  assert.equal(queryScalar(databaseUrl,
    `SELECT terminal_notification_claimed_at IS NOT NULL FROM public.meeting_bot_sessions WHERE recall_bot_id='${terminalBotId}';`), "t");

  const concurrentBarrierName = "terminal-notification-claim-v50";
  const concurrentClaimSql = (lockId) => asRoleSql("service_role", null, `
    BEGIN;
    SELECT pg_advisory_xact_lock(${lockId});
    DO $barrier$
    DECLARE
      deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (
          SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${concurrentBarrierName}'
        );
        IF clock_timestamp() >= deadline THEN
          RAISE EXCEPTION 'terminal notification claim barrier timeout';
        END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    SELECT public.portal_claim_meeting_terminal_notification_service('${concurrentBotId}');
    COMMIT;
  `);
  const concurrentClaimPromises = [
    runSqlAsync(databaseUrl, concurrentClaimSql(50_050)),
    runSqlAsync(databaseUrl, concurrentClaimSql(50_051)),
  ];
  let concurrentClaims;
  try {
    await Promise.all([
      waitForAdvisoryLockHolder(databaseUrl, 50_050),
      waitForAdvisoryLockHolder(databaseUrl, 50_051),
    ]);
    assertSucceeded(runSql(databaseUrl,
      `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${concurrentBarrierName}') ON CONFLICT DO NOTHING;`),
    "release terminal notification claim barrier");
    concurrentClaims = await Promise.all(concurrentClaimPromises);
  } finally {
    runSql(databaseUrl,
      `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${concurrentBarrierName}') ON CONFLICT DO NOTHING;`);
    await Promise.allSettled(concurrentClaimPromises);
    runSql(databaseUrl,
      `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${concurrentBarrierName}';`);
  }
  for (const result of concurrentClaims) {
    assertSucceeded(result, "concurrent terminal notification claim");
  }
  const concurrentOutcomes = concurrentClaims.map((result) => (
    result.stdout.trim().split("\n").filter((line) => line === "t" || line === "f").at(-1)
  )).sort();
  assert.deepEqual(concurrentOutcomes, ["f", "t"],
    "two concurrent connections produce exactly one terminal notification claim winner");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.meeting_bot_sessions WHERE recall_bot_id='${concurrentBotId}' AND terminal_notification_claimed_at IS NOT NULL;`), "1");

  for (const role of ["anon", "authenticated"]) {
    assertFailed(runSql(databaseUrl, asRoleSql(role, null,
      `SELECT public.portal_claim_meeting_terminal_notification_service('${terminalBotId}');`)),
    `${role} cannot claim a terminal notification`, /permission denied for function portal_claim_meeting_terminal_notification_service/);
  }
}

function seedPreV57MeetingState(databaseUrl) {
  const historicalSessionId = "019f0000-0000-7000-8000-000000005799";
  const mismatch = Object.freeze({
    sessionId: "019f0000-0000-7000-8000-000000005798",
    reservationId: "019f0000-0000-7000-8000-000000002798",
    sessionBotId: "40000000-0000-4000-8000-000000005798",
    reservationBotId: "40000000-0000-4000-8000-000000005797",
    deliveryId: "webhook-pre-v57-reservation-mismatch",
    deliveryToken: "019f0000-0000-7000-8000-000000006798",
  });
  assert.equal(queryScalar(databaseUrl,
    "SELECT to_regclass('public.meeting_terminal_notification_outbox') is null;"), "t");
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.provider_effect_reservations(
      id,tenant_id,agent_id,idempotency_key,provider_id,effect_kind,cap_bucket,state,
      cost_event_id,provider_request_ref,provider_ref,max_duration_seconds,
      estimated_cost_usd,cost_rate_card_ref,cost_rate_card_as_of,committed_at
    ) VALUES (
      '${mismatch.reservationId}','${fixture.tenantAlpha}','${fixture.agentAlpha}',
      'pre-v57-recall-mismatch-5798','recall','recall_bot','recall_bot_active','committed',
      '019f0000-0000-7000-8000-000000003798','ppr_prev57mismatch5798',
      '${mismatch.reservationBotId}',600,0.01,'harness.recall',now(),now()
    );
    INSERT INTO public.meeting_bot_sessions
      (id,tenant_id,agent_id,recall_bot_id,meeting_url,status,ended_at)
    VALUES
      ('${historicalSessionId}','${fixture.tenantAlpha}','${fixture.agentAlpha}',
       '40000000-0000-4000-8000-000000005799',
       'https://meet.example.test/historical-v57','ended',now()-interval '1 hour');
    INSERT INTO public.meeting_bot_sessions(
      id,tenant_id,agent_id,recall_bot_id,meeting_url,status,recall_reservation_id
    ) VALUES (
      '${mismatch.sessionId}','${fixture.tenantAlpha}','${fixture.agentAlpha}',
      '${mismatch.sessionBotId}','https://meet.example.test/pre-v57-mismatch','in_call',
      '${mismatch.reservationId}'
    );
  `), "pre-v57 terminal and mismatched reservation fixtures");
  assert.equal(queryScalar(databaseUrl, `
    SELECT terminal_notification_claimed_at is null
    FROM public.meeting_bot_sessions WHERE id='${historicalSessionId}';
  `), "t");
  return Object.freeze({ historicalSessionId, mismatch });
}

function assertPreV57HistoricalTerminalWasNotBackfilled(databaseUrl, sessionId) {
  assert.equal(queryScalar(databaseUrl, `
    SELECT terminal_notification_claimed_at is not null
    FROM public.meeting_bot_sessions WHERE id='${sessionId}';
  `), "t", "pre-v57 terminal history is fenced as an unknown legacy delivery");
  for (const table of [
    "meeting_terminal_notification_outbox",
    "meeting_terminal_notification_payloads",
    "meeting_terminal_notification_attempt_receipts",
  ]) {
    assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.${table};`), "0",
      `${table} receives no historical backfill`);
  }
}

function assertPreV57ReservationMismatchIsQuarantined(databaseUrl, mismatch) {
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_claim_recall_webhook_service(
      '${mismatch.deliveryId}','${"9".repeat(64)}','${mismatch.deliveryToken}'
    );
  `)).outcome, "claimed");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_update_meeting_bot_session_status_service(
      '${mismatch.sessionBotId}','ended','${mismatch.deliveryId}','${mismatch.deliveryToken}'
    );
  `)), {
    found: false,
    applied: false,
    terminalRetained: true,
    notificationOutboxEnqueued: false,
    terminalFinalized: true,
  }, "a pre-v57 session with a foreign Recall provider_ref is quarantined before terminal mutation");
  assert.equal(queryScalar(databaseUrl, `
    SELECT status FROM public.meeting_bot_sessions WHERE id='${mismatch.sessionId}';
  `), "in_call", "reservation mismatch cannot terminalize the historical session");
  assert.equal(queryScalar(databaseUrl, `
    SELECT (tenant_id is null)::text||':'||terminal_resolution
    FROM public.recall_webhook_deliveries WHERE delivery_id='${mismatch.deliveryId}';
  `), "true:reservation_mismatch");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.meeting_terminal_notification_outbox
    WHERE meeting_session_id='${mismatch.sessionId}';
  `), "0", "reservation mismatch creates no notification command");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_recall_webhook_service(
      '${mismatch.deliveryId}','${mismatch.deliveryToken}'
    );
  `)), "t");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.provider_effect_reservations SET
      state='completed',completed_at=now(),customer_delivery_state='voided',
      customer_voided_at=now(),customer_delivery_receipt_kind='provider_terminal',
      customer_delivery_receipt_ref='recall:quarantined:${mismatch.sessionBotId}',
      customer_delivery_receipt_at=now(),updated_at=now()
    WHERE id='${mismatch.reservationId}';
  `), "close the isolated mismatch fixture after proving quarantine");
}

async function assertMeetingTerminalNotificationOutboxPhase(databaseUrl) {
  const enqueueTerminalFixture = ({ sessionId, botId, deliveryId, deliveryToken, status = "ended" }) => {
    const suffix = Number(sessionId.slice(-6));
    const reservationId = `019f0000-0000-7000-8000-${String(270000 + suffix).padStart(12, "0")}`;
    const costEventId = `019f0000-0000-7000-8000-${String(370000 + suffix).padStart(12, "0")}`;
    assertSucceeded(runSql(databaseUrl, `
      INSERT INTO public.provider_effect_reservations(
        id,tenant_id,agent_id,idempotency_key,provider_id,effect_kind,cap_bucket,state,
        cost_event_id,provider_request_ref,provider_ref,max_duration_seconds,
        estimated_cost_usd,cost_rate_card_ref,cost_rate_card_as_of,committed_at
      ) VALUES (
        '${reservationId}','${fixture.tenantAlpha}','${fixture.agentAlpha}',
        'meeting-notification-${sessionId.slice(-6)}','recall','recall_bot','recall_bot_active','committed',
        '${costEventId}','ppr_notification${sessionId.slice(-6)}','${botId}',
        600,0.01,'harness.recall',now(),now()
      );
      INSERT INTO public.meeting_bot_sessions
        (id,tenant_id,agent_id,recall_bot_id,meeting_url,status,recall_reservation_id)
      VALUES
        ('${sessionId}','${fixture.tenantAlpha}','${fixture.agentAlpha}','${botId}',
         'https://meet.example.test/${sessionId.slice(-6)}','in_call','${reservationId}');
    `), `meeting notification session fixture ${sessionId}`);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_claim_recall_webhook_service(
        '${deliveryId}','${"7".repeat(64)}','${deliveryToken}'
      );
    `)).outcome, "claimed");
    const receipt = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_update_meeting_bot_session_status_service(
        '${botId}','${status}','${deliveryId}','${deliveryToken}'
      );
    `));
    assert.equal(receipt.found, true);
    assert.equal(receipt.notificationOutboxEnqueued, true);
    assert.equal(receipt.terminalFinalized, true);
    assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_complete_recall_webhook_service('${deliveryId}','${deliveryToken}');
    `)), "t");
    return receipt;
  };

  const leaseOne = (leaseToken) => {
    const commands = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_lease_meeting_terminal_notifications_service('${leaseToken}',1,60);
    `));
    assert.equal(commands.length, 1, `lease ${leaseToken} must acquire exactly one command`);
    return commands[0];
  };

  const beginDispatch = (command, leaseToken, subject, html) => {
    const fingerprint = meetingNotificationPayloadFingerprint(
      command.recipient_emails,subject,html,command.provider_idempotency_key,
    );
    assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_begin_meeting_terminal_notification_dispatch_service(
        '${command.tenant_id}','${command.command_id}','${leaseToken}',
        '${sqlLiteral(subject)}','${sqlLiteral(html)}','${fingerprint}'
      );
    `)), { begun: true, terminal: false, failureCode: null });
    return fingerprint;
  };

  const mainSessionId = "019f0000-0000-7000-8000-000000005700";
  const mainBotId = "40000000-0000-4000-8000-000000005700";
  const mainDeliveryId = "webhook-meeting-notification-main-v57";
  const mainDeliveryToken = "019f0000-0000-7000-8000-000000006700";
  enqueueTerminalFixture({
    sessionId: mainSessionId,
    botId: mainBotId,
    deliveryId: mainDeliveryId,
    deliveryToken: mainDeliveryToken,
  });
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||terminal_status||':'||provider_idempotency_key
    FROM public.meeting_terminal_notification_outbox WHERE id='${mainSessionId}';
  `), `pending:ended:meeting-terminal:v1:${mainSessionId}`);
  assert.equal(queryScalar(databaseUrl, `
    SELECT terminal_resolution||':'||(terminal_resolved_at is not null)::text
    FROM public.recall_webhook_deliveries WHERE delivery_id='${mainDeliveryId}';
  `), "matched_session:true");
  assert.equal(queryScalar(databaseUrl, `
    SELECT recipient_emails::text||':'||workspace_name||':'||agent_name
    FROM public.meeting_terminal_notification_payloads WHERE notification_id='${mainSessionId}';
  `), "{alpha@example.test}:Portal Harness Alpha:Harness Agent Alpha");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_claim_meeting_terminal_notification_service('${mainBotId}');
  `)), "f", "the v57 compatibility claim is permanently inert");

  assertFailed(runSql(databaseUrl, `
    UPDATE public.meeting_terminal_notification_payloads
    SET recipient_emails=ARRAY['alpha@example.test',NULL]::text[]
    WHERE notification_id='${mainSessionId}';
  `), "notification payload rejects null recipient elements", /meeting_terminal_notification_payload_email_chk/);

  const leaseTokens = [
    "019f0000-0000-7000-8000-000000006701",
    "019f0000-0000-7000-8000-000000006702",
  ];
  const leaseResults = await runConcurrentSqlBehindBarrier(databaseUrl, leaseTokens.map((leaseToken, index) => ({
    lockId: 57_100 + index,
    sql: asRoleSql("service_role", null, `
      SELECT public.portal_lease_meeting_terminal_notifications_service('${leaseToken}',1,60);
    `),
  })), "meeting-notification-lease-v57");
  leaseResults.forEach((result) => assertSucceeded(result, "concurrent meeting notification lease"));
  const leasedCommands = leaseResults.map((result) => parseLastJson(result.stdout));
  assert.deepEqual(leasedCommands.map((commands) => commands.length).sort(), [0, 1]);
  const winnerIndex = leasedCommands.findIndex((commands) => commands.length === 1);
  const command = leasedCommands[winnerIndex][0];
  const winningLeaseToken = leaseTokens[winnerIndex];
  assert.equal(command.command_id, mainSessionId);
  assert.equal(command.payload_frozen, false);
  assert.deepEqual(command.recipient_emails, ["alpha@example.test"]);

  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_meeting_terminal_notification_dispatch_service(
      '${fixture.tenantBeta}','${mainSessionId}','${winningLeaseToken}',
      'wrong tenant','<p>wrong tenant</p>','${"0".repeat(64)}'
    );
  `)), { begun: false, terminal: false, failureCode: null },
  "cross-tenant begin cannot acquire another tenant's command");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_meeting_terminal_notification_dispatch_service(
      '${fixture.tenantAlpha}','${mainSessionId}','${winningLeaseToken}',
      'Meeting terminal harness','<p>Harness notification</p>','${"0".repeat(64)}'
    );
  `)), "invalid meeting notification fingerprint", /provider payload fingerprint mismatch/);
  assert.equal(queryScalar(databaseUrl, `
    SELECT frozen_at is null FROM public.meeting_terminal_notification_payloads
    WHERE notification_id='${mainSessionId}';
  `), "t", "a rejected fingerprint cannot freeze payload data");

  const subject = "Meeting terminal harness";
  const html = "<p>Harness notification</p>";
  const fingerprint = beginDispatch(command, winningLeaseToken, subject, html);
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_meeting_terminal_notification_dispatch_service(
      '${fixture.tenantAlpha}','${mainSessionId}','${winningLeaseToken}',
      '${subject}','${html}','${fingerprint}'
    );
  `)), { begun: true, terminal: false, failureCode: null },
  "an exact begin replay preserves the frozen payload");
  const alteredSubject = `${subject} changed`;
  const alteredFingerprint = meetingNotificationPayloadFingerprint(
    command.recipient_emails,alteredSubject,html,command.provider_idempotency_key,
  );
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_meeting_terminal_notification_dispatch_service(
      '${fixture.tenantAlpha}','${mainSessionId}','${winningLeaseToken}',
      '${alteredSubject}','${html}','${alteredFingerprint}'
    );
  `)), "frozen meeting notification conflict", /frozen provider payload conflict/);
  assertFailed(runSql(databaseUrl, `
    UPDATE public.meeting_terminal_notification_payloads SET workspace_name='mutated'
    WHERE notification_id='${mainSessionId}';
  `), "frozen meeting notification direct mutation", /frozen meeting notification payload is immutable/);

  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_fail_meeting_terminal_notification_service(
      '${fixture.tenantBeta}','${mainSessionId}','${winningLeaseToken}','provider_unavailable',5
    );
  `)), { settled: false }, "cross-tenant fail cannot settle another tenant's command");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantBeta}','${mainSessionId}','${winningLeaseToken}','${"b".repeat(64)}',false
    );
  `)), "f");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${mainSessionId}','019f0000-0000-7000-8000-000000006799','${"b".repeat(64)}',false
    );
  `)), "f");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${mainSessionId}','${winningLeaseToken}','${"b".repeat(64)}',NULL::boolean
    );
  `)), "NULL simulation flag is rejected before acknowledgement mutation", /invalid provider receipt digest/);
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||count(r.*)::text
    FROM public.meeting_terminal_notification_outbox o
    LEFT JOIN public.meeting_terminal_notification_attempt_receipts r
      ON r.tenant_id=o.tenant_id AND r.notification_id=o.id
    WHERE o.id='${mainSessionId}' GROUP BY o.status;
  `), "delivering:0", "rejected acknowledgement cannot mutate outbox or receipt state");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${mainSessionId}','${winningLeaseToken}','${"b".repeat(64)}',false
    );
  `)), "t");
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||attempts::text||':'||(lease_token is null)::text||':'||provider_receipt_digest
    FROM public.meeting_terminal_notification_outbox WHERE id='${mainSessionId}';
  `), `provider_accepted:1:true:${"b".repeat(64)}`);
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.meeting_terminal_notification_attempt_receipts
    WHERE notification_id='${mainSessionId}' AND outcome='provider_accepted';
  `), "1");
  const receiptColumns = queryRows(databaseUrl, `
    SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='meeting_terminal_notification_attempt_receipts'
    ORDER BY ordinal_position;
  `);
  for (const forbidden of ["recipient_emails", "workspace_name", "agent_name", "subject", "html", "provider_response"]) {
    assert.equal(receiptColumns.includes(forbidden), false, `attempt receipts cannot retain ${forbidden}`);
  }
  const receiptJson = queryJson(databaseUrl, `
    SELECT row_to_json(r) FROM public.meeting_terminal_notification_attempt_receipts r
    WHERE notification_id='${mainSessionId}';
  `);
  assert.deepEqual(Object.keys(receiptJson).sort(), [
    "attempt", "data_classification", "failure_code", "meeting_session_id", "notification_id",
    "observed_at", "outcome", "provider_receipt_digest", "recipient_count", "schema_version", "tenant_id",
  ]);
  assert.equal(receiptJson.schema_version, "2.0.0");
  assert.equal(receiptJson.notification_id, receiptJson.meeting_session_id);
  assert.equal(receiptJson.attempt, 1);
  assert.equal(receiptJson.recipient_count, 1);
  assert.equal(receiptJson.outcome, "provider_accepted");
  assert.equal(receiptJson.failure_code, null);
  assert.match(receiptJson.provider_receipt_digest, /^[0-9a-f]{64}$/);
  assert.equal(receiptJson.data_classification, "internal");
  const serializedReceipt = JSON.stringify(receiptJson);
  for (const forbiddenValue of ["alpha@example.test", subject, html, "Portal Harness Alpha", "Harness Agent Alpha"]) {
    assert.equal(serializedReceipt.includes(forbiddenValue), false, "attempt receipt JSON must remain PII-free");
  }
  assertFailed(runSql(databaseUrl, `
    UPDATE public.meeting_terminal_notification_attempt_receipts SET observed_at=observed_at
    WHERE notification_id='${mainSessionId}';
  `), "attempt receipt update is forbidden", /append-only/);
  assertFailed(runSql(databaseUrl, `
    DELETE FROM public.meeting_terminal_notification_attempt_receipts
    WHERE notification_id='${mainSessionId}';
  `), "attempt receipt delete is forbidden", /append-only/);
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_cleanup_meeting_terminal_notifications_service(1);
  `)), { deletedPayloads: 0 }, "payload is retained before its purge deadline");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.meeting_terminal_notification_payloads SET purge_after=now()-interval '1 second'
    WHERE notification_id='${mainSessionId}';
  `), "age accepted notification payload for cleanup");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_cleanup_meeting_terminal_notifications_service(1);
  `)), { deletedPayloads: 1 });
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.meeting_terminal_notification_payloads
    WHERE notification_id='${mainSessionId}';
  `), "0");
  assert.equal(queryScalar(databaseUrl, `
    SELECT (SELECT count(*) FROM public.meeting_terminal_notification_outbox WHERE id='${mainSessionId}')::text
      ||':'||(SELECT count(*) FROM public.meeting_terminal_notification_attempt_receipts WHERE notification_id='${mainSessionId}')::text;
  `), "1:1", "cleanup preserves content-free outbox and receipt evidence");

  const preFenceSessionId = "019f0000-0000-7000-8000-000000005704";
  enqueueTerminalFixture({
    sessionId: preFenceSessionId,
    botId: "40000000-0000-4000-8000-000000005704",
    deliveryId: "webhook-meeting-notification-pre-fence-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006730",
  });
  const preFenceLeaseOne = "019f0000-0000-7000-8000-000000006731";
  const preFenceCommandOne = leaseOne(preFenceLeaseOne);
  assert.equal(preFenceCommandOne.payload_frozen, false);
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.meeting_terminal_notification_outbox SET lease_until=now()-interval '1 second'
    WHERE id='${preFenceSessionId}';
  `), "expire notification lease before provider fence");
  const preFenceLeaseTwo = "019f0000-0000-7000-8000-000000006732";
  const preFenceCommandTwo = leaseOne(preFenceLeaseTwo);
  assert.equal(preFenceCommandTwo.command_id, preFenceSessionId);
  assert.equal(preFenceCommandTwo.attempt, 2);
  assert.equal(preFenceCommandTwo.payload_frozen, false);
  assert.equal(preFenceCommandTwo.subject, null);
  assert.equal(preFenceCommandTwo.html, null);
  assert.equal(preFenceCommandTwo.payload_fingerprint, null);
  assert.equal(preFenceCommandTwo.provider_idempotency_key, preFenceCommandOne.provider_idempotency_key);
  assert.equal(queryScalar(databaseUrl, `
    SELECT outcome||':'||failure_code FROM public.meeting_terminal_notification_attempt_receipts
    WHERE notification_id='${preFenceSessionId}' AND attempt=1;
  `), "lease_expired:lease_expired");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${preFenceSessionId}','${preFenceLeaseOne}','${"c".repeat(64)}',false
    );
  `)), "f");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_fail_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${preFenceSessionId}','${preFenceLeaseOne}','provider_unavailable',5
    );
  `)), { settled: false });
  beginDispatch(preFenceCommandTwo, preFenceLeaseTwo, "Recovered before fence", "<p>Recovered before fence</p>");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${preFenceSessionId}','${preFenceLeaseTwo}','${"c".repeat(64)}',false
    );
  `)), "t");

  const revokedPreFenceSessionId = "019f0000-0000-7000-8000-000000005708";
  enqueueTerminalFixture({
    sessionId: revokedPreFenceSessionId,
    botId: "40000000-0000-4000-8000-000000005708",
    deliveryId: "webhook-meeting-notification-revoked-pre-fence-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006741",
  });
  const revokedPreFenceLeaseOne = "019f0000-0000-7000-8000-000000006742";
  const revokedPreFenceCommandOne = leaseOne(revokedPreFenceLeaseOne);
  assert.equal(revokedPreFenceCommandOne.attempt, 1);
  assert.equal(revokedPreFenceCommandOne.payload_frozen, false);
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.meeting_terminal_notification_outbox SET lease_until=now()-interval '1 second'
    WHERE id='${revokedPreFenceSessionId}';
    UPDATE public.user_tenant_memberships SET role='tenant_operator'
    WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';
  `), "expire pre-fence lease and revoke the last notification recipient");
  const revokedPreFenceLeaseTwo = "019f0000-0000-7000-8000-000000006743";
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_lease_meeting_terminal_notifications_service('${revokedPreFenceLeaseTwo}',1,60);
  `)), [], "a retry with no current recipients is durably suppressed without poisoning the batch");
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||attempts::text||':'||recipient_count::text||':'||last_failure_code
    FROM public.meeting_terminal_notification_outbox WHERE id='${revokedPreFenceSessionId}';
  `), "suppressed:2:0:no_recipients");
  assert.equal(queryScalar(databaseUrl, `
    SELECT string_agg(attempt::text||':'||outcome||':'||failure_code,',' ORDER BY attempt)
    FROM public.meeting_terminal_notification_attempt_receipts
    WHERE notification_id='${revokedPreFenceSessionId}';
  `), "1:lease_expired:lease_expired,2:suppressed:no_recipients");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.user_tenant_memberships SET role='tenant_admin'
    WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';
  `), "restore notification recipient authority after pre-fence suppression test");

  const postFenceSessionId = "019f0000-0000-7000-8000-000000005705";
  enqueueTerminalFixture({
    sessionId: postFenceSessionId,
    botId: "40000000-0000-4000-8000-000000005705",
    deliveryId: "webhook-meeting-notification-post-fence-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006733",
  });
  const postFenceLeaseOne = "019f0000-0000-7000-8000-000000006734";
  const postFenceCommandOne = leaseOne(postFenceLeaseOne);
  const postFenceSubject = "Accepted before ACK persistence";
  const postFenceHtml = "<p>Provider accepted before local ACK persistence</p>";
  const postFenceFingerprint = beginDispatch(
    postFenceCommandOne,postFenceLeaseOne,postFenceSubject,postFenceHtml,
  );
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.meeting_terminal_notification_outbox SET lease_until=now()-interval '1 second'
    WHERE id='${postFenceSessionId}';
  `), "expire notification lease after provider fence");
  const postFenceLeaseTwo = "019f0000-0000-7000-8000-000000006735";
  const postFenceCommandTwo = leaseOne(postFenceLeaseTwo);
  assert.equal(postFenceCommandTwo.command_id, postFenceSessionId);
  assert.equal(postFenceCommandTwo.attempt, 2);
  assert.equal(postFenceCommandTwo.payload_frozen, true);
  assert.deepEqual(postFenceCommandTwo.recipient_emails, postFenceCommandOne.recipient_emails);
  assert.equal(postFenceCommandTwo.subject, postFenceSubject);
  assert.equal(postFenceCommandTwo.html, postFenceHtml);
  assert.equal(postFenceCommandTwo.payload_fingerprint, postFenceFingerprint);
  assert.equal(postFenceCommandTwo.provider_idempotency_key, postFenceCommandOne.provider_idempotency_key);
  assert.equal(postFenceCommandTwo.dispatch_deadline_at, postFenceCommandOne.dispatch_deadline_at);
  assert.equal(queryScalar(databaseUrl, `
    SELECT outcome||':'||failure_code FROM public.meeting_terminal_notification_attempt_receipts
    WHERE notification_id='${postFenceSessionId}' AND attempt=1;
  `), "ambiguous:transport_unknown");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${postFenceSessionId}','${postFenceLeaseOne}','${"d".repeat(64)}',false
    );
  `)), "f");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_fail_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${postFenceSessionId}','${postFenceLeaseOne}','provider_unavailable',5
    );
  `)), { settled: false });
  assert.equal(beginDispatch(
    postFenceCommandTwo,postFenceLeaseTwo,postFenceSubject,postFenceHtml,
  ), postFenceFingerprint);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_ack_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${postFenceSessionId}','${postFenceLeaseTwo}','${"d".repeat(64)}',false
    );
  `)), "t");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)||':'||count(*) filter(where outcome='ambiguous')||':'
      ||count(*) filter(where outcome='provider_accepted')
    FROM public.meeting_terminal_notification_attempt_receipts
    WHERE notification_id='${postFenceSessionId}';
  `), "2:1:1", "ACK recovery preserves one logical effect across the stable provider key");

  const authoritySessionId = "019f0000-0000-7000-8000-000000005706";
  enqueueTerminalFixture({
    sessionId: authoritySessionId,
    botId: "40000000-0000-4000-8000-000000005706",
    deliveryId: "webhook-meeting-notification-authority-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006736",
  });
  const authorityLeaseOne = "019f0000-0000-7000-8000-000000006737";
  const authorityCommand = leaseOne(authorityLeaseOne);
  beginDispatch(authorityCommand,authorityLeaseOne,"Authority revalidation","<p>Authority revalidation</p>");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_fail_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${authoritySessionId}','${authorityLeaseOne}','provider_unavailable',0
    );
  `)), { settled: true, status: "retry_wait", terminal: false });
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.user_tenant_memberships SET role='tenant_operator'
    WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';
  `), "revoke notification recipient authority before retry");
  const authorityLeaseTwo = "019f0000-0000-7000-8000-000000006738";
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_lease_meeting_terminal_notifications_service('${authorityLeaseTwo}',1,60);
  `)), [], "recipient authority drift blocks retry before any provider call");
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||attempts::text||':'||recipient_count::text||':'||last_failure_code
    FROM public.meeting_terminal_notification_outbox WHERE id='${authoritySessionId}';
  `), "dead_letter:2:0:recipient_authority_changed");
  assert.equal(queryScalar(databaseUrl, `
    SELECT outcome||':'||failure_code||':'||recipient_count::text
    FROM public.meeting_terminal_notification_attempt_receipts
    WHERE notification_id='${authoritySessionId}' AND attempt=2;
  `), "dead_lettered:recipient_authority_changed:0");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.user_tenant_memberships SET role='tenant_admin'
    WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';
  `), "restore notification recipient authority after retry test");

  const fenceAuthoritySessionId = "019f0000-0000-7000-8000-000000005707";
  enqueueTerminalFixture({
    sessionId: fenceAuthoritySessionId,
    botId: "40000000-0000-4000-8000-000000005707",
    deliveryId: "webhook-meeting-notification-fence-authority-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006739",
  });
  const fenceAuthorityLease = "019f0000-0000-7000-8000-000000006740";
  const fenceAuthorityCommand = leaseOne(fenceAuthorityLease);
  const fenceAuthoritySubject = "Fence authority revalidation";
  const fenceAuthorityHtml = "<p>Fence authority revalidation</p>";
  const fenceAuthorityFingerprint = meetingNotificationPayloadFingerprint(
    fenceAuthorityCommand.recipient_emails,fenceAuthoritySubject,fenceAuthorityHtml,
    fenceAuthorityCommand.provider_idempotency_key,
  );
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.user_tenant_memberships SET role='tenant_operator'
    WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';
  `), "revoke notification recipient authority between lease and fence");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_meeting_terminal_notification_dispatch_service(
      '${fixture.tenantAlpha}','${fenceAuthoritySessionId}','${fenceAuthorityLease}',
      '${fenceAuthoritySubject}','${fenceAuthorityHtml}','${fenceAuthorityFingerprint}'
    );
  `)), { begun: false, terminal: true, failureCode: "recipient_authority_changed" });
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||recipient_count::text||':'||last_failure_code
    FROM public.meeting_terminal_notification_outbox WHERE id='${fenceAuthoritySessionId}';
  `), "dead_letter:0:recipient_authority_changed");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.user_tenant_memberships SET role='tenant_admin'
    WHERE tenant_id='${fixture.tenantAlpha}' AND user_id='${fixture.userAlpha}';
  `), "restore notification recipient authority after fence test");

  const configSessionId = "019f0000-0000-7000-8000-000000005701";
  enqueueTerminalFixture({
    sessionId: configSessionId,
    botId: "40000000-0000-4000-8000-000000005701",
    deliveryId: "webhook-meeting-notification-config-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006703",
  });
  const configLeaseToken = "019f0000-0000-7000-8000-000000006704";
  const configCommand = leaseOne(configLeaseToken);
  beginDispatch(configCommand, configLeaseToken, "Provider config retry", "<p>Retry after config repair</p>");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_fail_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${configSessionId}','${configLeaseToken}','provider_not_configured',60
    );
  `)), { settled: true, status: "retry_wait", terminal: false });

  const retrySessionId = "019f0000-0000-7000-8000-000000005702";
  enqueueTerminalFixture({
    sessionId: retrySessionId,
    botId: "40000000-0000-4000-8000-000000005702",
    deliveryId: "webhook-meeting-notification-retry-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006705",
  });
  const retrySubject = "Bounded retry harness";
  const retryHtml = "<p>Bounded retry harness</p>";
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const leaseToken = `019f0000-0000-7000-8000-00000000672${attempt}`;
    const retryCommand = leaseOne(leaseToken);
    assert.equal(retryCommand.command_id, retrySessionId);
    assert.equal(retryCommand.attempt, attempt);
    beginDispatch(retryCommand, leaseToken, retrySubject, retryHtml);
    const failure = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_fail_meeting_terminal_notification_service(
        '${fixture.tenantAlpha}','${retrySessionId}','${leaseToken}','provider_unavailable',0
      );
    `));
    assert.equal(failure.status, attempt === 8 ? "dead_letter" : "retry_wait");
    assert.equal(failure.terminal, attempt === 8);
  }
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||attempts::text||':'||last_failure_code
    FROM public.meeting_terminal_notification_outbox WHERE id='${retrySessionId}';
  `), "dead_letter:8:attempt_budget_exhausted");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)||':'||count(*) filter(where outcome='retry_scheduled')||':'||count(*) filter(where outcome='dead_lettered')
    FROM public.meeting_terminal_notification_attempt_receipts WHERE notification_id='${retrySessionId}';
  `), "8:7:1");

  const ambiguousSessionId = "019f0000-0000-7000-8000-000000005703";
  enqueueTerminalFixture({
    sessionId: ambiguousSessionId,
    botId: "40000000-0000-4000-8000-000000005703",
    deliveryId: "webhook-meeting-notification-ambiguous-v57",
    deliveryToken: "019f0000-0000-7000-8000-000000006706",
  });
  const ambiguousLeaseToken = "019f0000-0000-7000-8000-000000006707";
  const ambiguousCommand = leaseOne(ambiguousLeaseToken);
  beginDispatch(ambiguousCommand, ambiguousLeaseToken, "Ambiguous harness", "<p>Transport unknown</p>");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_fail_meeting_terminal_notification_service(
      '${fixture.tenantAlpha}','${ambiguousSessionId}','${ambiguousLeaseToken}','provider_timeout',5
    );
  `)), { settled: true, status: "ambiguous", terminal: false });
  assert.equal(queryScalar(databaseUrl, `
    SELECT status||':'||last_failure_code||':'||(ambiguous_at is not null)::text
    FROM public.meeting_terminal_notification_outbox WHERE id='${ambiguousSessionId}';
  `), "ambiguous:provider_timeout:true");

  const orphanBotId = "40000000-0000-4000-8000-000000005710";
  const orphanDeliveryId = "webhook-meeting-notification-orphan-v57";
  const orphanDigest = "e".repeat(64);
  for (let index = 0; index < 8; index += 1) {
    const claimToken = `019f0000-0000-7000-8000-00000000671${index}`;
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_claim_recall_webhook_service(
        '${orphanDeliveryId}','${orphanDigest}','${claimToken}'
      );
    `)).outcome, "claimed");
    const terminalReceipt = queryJson(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_update_meeting_bot_session_status_service(
        '${orphanBotId}','ended','${orphanDeliveryId}','${claimToken}'
      );
    `));
    assert.equal(terminalReceipt.found, false);
    assert.equal(terminalReceipt.terminalFinalized, index === 7);
    if (index < 7) {
      assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
        SELECT public.portal_release_recall_webhook_service(
          '${orphanDeliveryId}','${orphanDigest}','${claimToken}'
        );
      `)), "t");
    } else {
      assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
        SELECT public.portal_complete_recall_webhook_service('${orphanDeliveryId}','${claimToken}');
      `)), "t");
    }
  }
  assert.equal(queryScalar(databaseUrl, `
    SELECT terminal_resolution||':'||attempts::text FROM public.recall_webhook_deliveries
    WHERE delivery_id='${orphanDeliveryId}';
  `), "orphaned_deadline:8");

  const agedOrphanBotId = "40000000-0000-4000-8000-000000005711";
  const agedOrphanDeliveryId = "webhook-meeting-notification-aged-orphan-v57";
  const agedOrphanToken = "019f0000-0000-7000-8000-000000006719";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_claim_recall_webhook_service(
      '${agedOrphanDeliveryId}','${"a".repeat(64)}','${agedOrphanToken}'
    );
  `)).outcome, "claimed");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.recall_webhook_deliveries SET created_at=now()-interval '16 minutes'
    WHERE delivery_id='${agedOrphanDeliveryId}';
  `), "age an unknown Recall bot past the bounded resolution deadline");
  const agedOrphanReceipt = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_update_meeting_bot_session_status_service(
      '${agedOrphanBotId}','ended','${agedOrphanDeliveryId}','${agedOrphanToken}'
    );
  `));
  assert.equal(agedOrphanReceipt.found, false);
  assert.equal(agedOrphanReceipt.terminalFinalized, true);
  assert.equal(queryScalar(databaseUrl, `
    SELECT terminal_resolution||':'||attempts::text FROM public.recall_webhook_deliveries
    WHERE delivery_id='${agedOrphanDeliveryId}';
  `), "orphaned_deadline:1");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_recall_webhook_service('${agedOrphanDeliveryId}','${agedOrphanToken}');
  `)), "t");

  const lateSessionId = "019f0000-0000-7000-8000-000000005710";
  const lateMeetingRef = `meeting:${"f".repeat(64)}`;
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.meeting_bot_sessions
      (id,tenant_id,agent_id,recall_bot_id,meeting_ref,status)
    VALUES
      ('${lateSessionId}','${fixture.tenantAlpha}','${fixture.agentAlpha}','${orphanBotId}','${lateMeetingRef}','ended');
  `), "late terminal meeting materialization fixture");
  const lateRecord = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_record_meeting_bot_session_service(
      '${lateSessionId}','${fixture.tenantAlpha}','${fixture.agentAlpha}','${orphanBotId}',
      '${lateMeetingRef}',null,null,null
    );
  `));
  assert.equal(lateRecord.replayed, true);
  assert.equal(lateRecord.notificationOutboxEnqueued, true);
  const lateResolution = queryScalar(databaseUrl, `
    SELECT terminal_resolution||':'||terminal_resolved_at::text
    FROM public.recall_webhook_deliveries WHERE delivery_id='${orphanDeliveryId}';
  `);
  assert.match(lateResolution, /^matched_late:/);
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.meeting_terminal_notification_outbox WHERE id='${lateSessionId}';
  `), "1");
  const lateReplay = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_record_meeting_bot_session_service(
      '${lateSessionId}','${fixture.tenantAlpha}','${fixture.agentAlpha}','${orphanBotId}',
      '${lateMeetingRef}',null,null,null
    );
  `));
  assert.equal(lateReplay.notificationOutboxEnqueued, false);
  assert.equal(queryScalar(databaseUrl, `
    SELECT terminal_resolution||':'||terminal_resolved_at::text
    FROM public.recall_webhook_deliveries WHERE delivery_id='${orphanDeliveryId}';
  `), lateResolution, "late replay preserves matched_late evidence and its first resolution timestamp");

  assertSucceeded(runSql(databaseUrl, `
    DROP TRIGGER meeting_terminal_notification_payload_immutable
      ON public.meeting_terminal_notification_payloads;
  `), "remove payload immutability trigger capability fixture");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();")).meetingTerminalNotificationOutbox, false,
  "outbox capability detects a missing payload freeze trigger");
  assertSucceeded(runSql(databaseUrl, `
    CREATE TRIGGER meeting_terminal_notification_payload_immutable
      BEFORE UPDATE ON public.meeting_terminal_notification_payloads
      FOR EACH ROW EXECUTE FUNCTION app.prevent_frozen_meeting_notification_payload_mutation();
  `), "restore payload immutability trigger");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();")).meetingTerminalNotificationOutbox, true);

  assertSucceeded(runSql(databaseUrl, `
    DROP TRIGGER meeting_terminal_notification_receipt_append_only
      ON public.meeting_terminal_notification_attempt_receipts;
  `), "remove receipt append-only trigger capability fixture");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();")).meetingTerminalNotificationOutbox, false,
  "outbox capability detects a missing receipt mutation trigger");
  assertSucceeded(runSql(databaseUrl, `
    CREATE TRIGGER meeting_terminal_notification_receipt_append_only
      BEFORE UPDATE OR DELETE ON public.meeting_terminal_notification_attempt_receipts
      FOR EACH ROW EXECUTE FUNCTION app.prevent_meeting_notification_receipt_mutation();
  `), "restore receipt append-only trigger");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_schema_capabilities_service();")).meetingTerminalNotificationOutbox, true);
}

function assertBusinessActionCapabilityAclDrift(databaseUrl) {
  const probes = [
    ["businessActionKillSwitches", "public.portal_business_action_status_service(app.uuid_v7,app.uuid_v7,text)"],
    ["businessActionGrants", "public.portal_admit_business_action_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,integer)"],
    ["businessActionLeads", "public.portal_register_business_lead_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text)"],
    ["businessActionProposals", "public.portal_propose_business_meeting_slots_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,integer,text,jsonb,text,text)"],
    ["businessActionCalendarReservations", "public.portal_reserve_business_meeting_slot_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text)"],
    ["businessActionCalendarConnections", "public.portal_connect_google_calendar_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text)"],
    ["businessActionCalendarCredentialRead", "public.portal_google_calendar_decrypted_refresh_token_service(app.uuid_v7)"],
    ["businessActionLiveCallContext", "public.portal_business_action_call_context_service(app.uuid_v7,app.uuid_v7,text)"],
  ];
  for (const [capability, signature] of probes) {
    for (const role of ["anon", "authenticated"]) {
      assertSucceeded(runSql(databaseUrl, `GRANT EXECUTE ON FUNCTION ${signature} TO ${role};`), `${capability} ${role} ACL drift fixture`);
      const drifted = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
      assert.equal(drifted[capability], false, `${capability} detects an accidental ${role} grant`);
      assertSucceeded(runSql(databaseUrl, `REVOKE EXECUTE ON FUNCTION ${signature} FROM ${role};`), `${capability} ${role} ACL restore`);
      const restored = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
      assert.equal(restored[capability], true, `${capability} recovers after ${role} grant removal`);
    }
  }
  assertSucceeded(runSql(databaseUrl, "GRANT SELECT ON TABLE public.portal_business_action_receipts TO authenticated;"), "businessActionReceipts table ACL drift fixture");
  const tableDrifted = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(tableDrifted.businessActionReceipts, false, "businessActionReceipts detects an accidental authenticated table grant");
  assertSucceeded(runSql(databaseUrl, "REVOKE SELECT ON TABLE public.portal_business_action_receipts FROM authenticated;"), "businessActionReceipts table ACL restore");
  const tableRestored = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(tableRestored.businessActionReceipts, true, "businessActionReceipts recovers after table grant removal");
}

function assertLeastPrivilege(databaseUrl) {
  const revokedLegacyServiceFunctions = new Set([
    "portal_upsert_tenant_subscription_service(",
    "portal_log_ai_usage_service(",
    "portal_log_video_usage_service(",
    "portal_admit_text_preview_service(",
  ]);
  const serviceFunctions = queryRows(databaseUrl, `
    SELECT p.oid::regprocedure::text
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.proname LIKE 'portal\\_%\\_service' ESCAPE '\\'
    ORDER BY 1;
  `);
  assert.ok(serviceFunctions.length >= 40, "every SECURITY DEFINER service boundary is discovered from the catalog");
  for (const signature of serviceFunctions) {
    if ([...revokedLegacyServiceFunctions].some((prefix) => signature.startsWith(prefix))) {
      assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('service_role', '${sqlLiteral(signature)}', 'EXECUTE');`), "f", `${signature} legacy service revoke`);
      continue;
    }
    assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('service_role', '${sqlLiteral(signature)}', 'EXECUTE');`), "t", `${signature} service grant`);
    assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('authenticated', '${sqlLiteral(signature)}', 'EXECUTE');`), "f", `${signature} authenticated revoke`);
    assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('anon', '${sqlLiteral(signature)}', 'EXECUTE');`), "f", `${signature} anon revoke`);
  }

  const m5Tables = [
    "provider_effect_reservations",
    "provider_effect_termination_receipts",
    "provider_effect_reconciliation_receipts",
    "billing_usage_outbox",
    "recall_webhook_deliveries",
    "tavus_webhook_deliveries",
    "tavus_customer_delivery_receipts",
    "tavus_stage_capabilities",
    "worker_heartbeats",
    "ai_usage_reservations",
    "ai_usage_reconciliation_receipts",
    "billing_checkout_intents",
    "billing_stripe_event_receipts",
    "tenant_subscriptions",
    "portal_runtime_kill_switches",
    "portal_runtime_kill_switch_events",
    "portal_runtime_channel_bindings",
    "portal_runtime_channel_dispatches",
    "portal_runtime_provider_channel_receipts",
    "portal_runtime_scene_execution_receipts",
    "portal_runtime_operator_approvals",
    "portal_runtime_operator_reconciliation_receipts",
    "portal_business_action_kill_switches",
    "portal_business_action_kill_switch_events",
    "portal_business_action_agent_settings",
    "portal_business_action_grants",
    "portal_business_action_receipts",
    "portal_business_action_leads",
    "portal_text_preview_privacy_policies",
    "portal_text_preview_admissions",
    "portal_text_preview_turn_claims",
    "portal_text_preview_egress_authorizations",
    "portal_text_preview_transcript_writes",
    "meeting_terminal_notification_outbox",
    "meeting_terminal_notification_payloads",
    "meeting_terminal_notification_attempt_receipts",
  ];
  for (const table of [...m5Tables, "conversation_transcripts", "meeting_bot_sessions"]) {
    assert.equal(queryScalar(databaseUrl, `SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.${table}'::regclass;`), "t");
    assert.equal(queryScalar(databaseUrl, `SELECT has_table_privilege('authenticated', 'public.${table}', 'SELECT');`), "f");
    assert.equal(queryScalar(databaseUrl, `SELECT has_table_privilege('anon', 'public.${table}', 'SELECT');`), "f");
  }

  for (const table of m5Tables) {
    for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
      assert.equal(queryScalar(databaseUrl, `SELECT has_table_privilege('service_role', 'public.${table}', '${privilege}');`), "f",
        `${table} must be reachable by service_role only through SECURITY DEFINER RPCs (${privilege})`);
    }
  }
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    "UPDATE public.provider_effect_reservations SET updated_at=updated_at;")),
  "service_role cannot bypass provider state transitions with direct DML");

  assert.equal(queryScalar(databaseUrl, "SELECT has_function_privilege('authenticated', 'public.portal_schema_capabilities_service()', 'EXECUTE');"), "f");
  assert.equal(queryScalar(databaseUrl, "SELECT has_function_privilege('service_role', 'public.portal_schema_capabilities_service()', 'EXECUTE');"), "t");

  assertSucceeded(runSql(databaseUrl, `CREATE ROLE portal_runtime_probe LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
    GRANT CONNECT ON DATABASE ${quoteIdentifier(testDatabaseName)} TO portal_runtime_probe;
    GRANT USAGE ON SCHEMA public TO portal_runtime_probe;
    GRANT SELECT ON TABLE ${m5Tables.map((table) => `public.${table}`).join(", ")} TO portal_runtime_probe;`), "least-privilege direct table probe role");
  const probeUrl = databaseUrlWithUser(databaseUrl, "portal_runtime_probe");
  for (const table of m5Tables) {
    assert.equal(queryScalar(probeUrl, `SELECT count(*) FROM public.${table};`), "0", `forced RLS hides ${table} from a direct non-bypass role`);
  }
}

function assertCostEventSchemaVersion(databaseUrl) {
  const m5CostEventId = "019f0000-0000-7000-8000-000000003892";
  assert.equal(queryScalar(databaseUrl, `SELECT schema_version FROM public.cost_events WHERE id='${m5CostEventId}';`), "2.1.0",
    "a reservation-backed M5 cost event receives the immutable contract version");

  const legacyFixtureId = "019f0000-0000-7000-8000-000000009424";
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.cost_events
    (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
    VALUES ('${fixture.tenantAlpha}','${legacyFixtureId}','legacy','legacy.fixture','flat',1,0,0,'estimated',now());`),
  "historical ledger fixture receives the v2.1.0 default");
  assert.equal(queryScalar(databaseUrl, `SELECT schema_version FROM public.cost_events WHERE id='${legacyFixtureId}';`), "2.1.0",
    "a historical ledger fixture receives the immutable contract version");
  assertFailed(runSql(databaseUrl, `INSERT INTO public.cost_events
    (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at,schema_version)
    VALUES ('${fixture.tenantAlpha}','019f0000-0000-7000-8000-000000009425','legacy','legacy.invalid-version','flat',1,0,0,'estimated',now(),'2.0.0');`),
  "cost event contract version rejects an unsupported schema");
}

async function assertRuntimeChannelBridge(databaseUrl) {
  const bindingId = "019f0000-0000-7000-8000-000000008001";
  const sessionId = "019f0000-0000-7000-8000-000000008002";
  const presenterId = "019f0000-0000-7000-8000-000000008003";
  const disclosureId = "019f0000-0000-7000-8000-000000008004";
  const consentId = "019f0000-0000-7000-8000-000000008005";
  const commandFingerprint = "a".repeat(64);
  const evidenceHash = "b".repeat(64);
  const disclosureHash = "c".repeat(64);
  const essential = JSON.stringify({
    id: consentId,
    subjectRef: "runtime-operator-confirmation",
    jurisdiction: "BR",
    evidenceHash,
    method: "click",
  });
  const admission = () => queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_admit_runtime_channel_service(
      '${bindingId}','${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentAlpha}',
      '${sessionId}','${presenterId}','recall_meeting',array['scene_presentation'],'${commandFingerprint}',0,
      '${disclosureId}','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(essential)}'::jsonb,'[]'::jsonb
    );
  `));
  const raceSessionId = "019f0000-0000-7000-8000-000000008050";
  const raceInputs = [
    {
      bindingId: "019f0000-0000-7000-8000-000000008051",
      presenterId: "019f0000-0000-7000-8000-000000008052",
      disclosureId: "019f0000-0000-7000-8000-000000008053",
      consentId: "019f0000-0000-7000-8000-000000008054",
      fingerprint: "2".repeat(64),
    },
    {
      bindingId: "019f0000-0000-7000-8000-000000008055",
      presenterId: "019f0000-0000-7000-8000-000000008056",
      disclosureId: "019f0000-0000-7000-8000-000000008057",
      consentId: "019f0000-0000-7000-8000-000000008058",
      fingerprint: "3".repeat(64),
    },
  ];
  const raceAdmissionSql = (input) => asRoleSql("service_role", null, `
    SELECT public.portal_admit_runtime_channel_service(
      '${input.bindingId}','${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentAlpha}',
      '${raceSessionId}','${input.presenterId}','recall_meeting',array['scene_presentation'],'${input.fingerprint}',0,
      '${input.disclosureId}','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(JSON.stringify({ id: input.consentId, subjectRef: "runtime-race-operator", jurisdiction: "BR", evidenceHash, method: "click" }))}'::jsonb,'[]'::jsonb
    );
  `);
  const raceResults = await Promise.all(raceInputs.map((input) => runSqlAsync(databaseUrl, raceAdmissionSql(input))));
  for (const result of raceResults) assertSucceeded(result, "parallel runtime admission contender");
  const raceOutcomes = raceResults.map((result) => parseLastJson(result.stdout));
  assert.deepEqual(raceOutcomes.map((outcome) => outcome.outcome).sort(), ["issued", "one_mouth_conflict"],
    "two real database connections serialize distinct presenters to one issued admission and one one-mouth conflict");
  const raceWinner = raceOutcomes.find((outcome) => outcome.outcome === "issued");
  assert.ok(raceWinner, "parallel admission has exactly one winner");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.sessions WHERE tenant_id='${fixture.tenantAlpha}' AND id='${raceSessionId}';`), "1",
    "parallel admission creates one durable session");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_channel_bindings WHERE tenant_id='${fixture.tenantAlpha}' AND session_id='${raceSessionId}';`), "1",
    "parallel admission creates only the winner binding");
  assert.equal(queryScalar(databaseUrl, `SELECT active_presenter_id::text FROM public.sessions WHERE tenant_id='${fixture.tenantAlpha}' AND id='${raceSessionId}';`), raceWinner.grantId === raceInputs[0].bindingId ? raceInputs[0].presenterId : raceInputs[1].presenterId,
    "the session floor belongs to the issued presenter");
  const raceLoser = raceInputs.find((input) => input.bindingId !== raceWinner.grantId);
  assert.ok(raceLoser, "parallel admission identifies the losing presenter");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_channel_dispatches WHERE tenant_id='${fixture.tenantAlpha}' AND binding_id='${raceLoser.bindingId}';`), "0",
    "the losing presenter has no provider or scene dispatch");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_provider_channel_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND binding_id='${raceLoser.bindingId}';`), "0",
    "the losing presenter has no provider receipt");
  const crossTenantActorAdmission = runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_admit_runtime_channel_service(
      '019f0000-0000-7000-8000-000000008012','${fixture.tenantAlpha}','${fixture.actorBeta}','${fixture.agentAlpha}',
      '019f0000-0000-7000-8000-000000008013','019f0000-0000-7000-8000-000000008014','recall_meeting',array['scene_presentation'],'${"e".repeat(64)}',0,
      '019f0000-0000-7000-8000-000000008015','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(JSON.stringify({ id: "019f0000-0000-7000-8000-000000008016", subjectRef: "runtime-operator-confirmation", jurisdiction: "BR", evidenceHash, method: "click" }))}'::jsonb,'[]'::jsonb
    );
  `));
  assertFailed(crossTenantActorAdmission, "runtime admission rejects a beta actor for tenant alpha (42501)");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_runtime_channel_bindings WHERE id='019f0000-0000-7000-8000-000000008012';"), "0");
  const crossTenantAgentAdmission = runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_admit_runtime_channel_service(
      '019f0000-0000-7000-8000-000000008017','${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentBeta}',
      '019f0000-0000-7000-8000-000000008018','019f0000-0000-7000-8000-000000008019','recall_meeting',array['scene_presentation'],'${"f".repeat(64)}',0,
      '019f0000-0000-7000-8000-000000008020','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(JSON.stringify({ id: "019f0000-0000-7000-8000-000000008021", subjectRef: "runtime-operator-confirmation", jurisdiction: "BR", evidenceHash, method: "click" }))}'::jsonb,'[]'::jsonb
    );
  `));
  assertFailed(crossTenantAgentAdmission, "runtime admission rejects a beta agent for tenant alpha (42501)");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_runtime_channel_bindings WHERE id='019f0000-0000-7000-8000-000000008017';"), "0");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `SELECT public.portal_admit_runtime_channel_service(
    '${bindingId}','${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentAlpha}','${sessionId}','${presenterId}',
    'recall_meeting',array['scene_presentation'],'${commandFingerprint}',0,'${disclosureId}','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(essential)}'::jsonb,'[]'::jsonb
  );`)), "authenticated callers cannot directly admit a runtime channel");
  const issued = admission();
  assert.equal(issued.outcome, "issued");
  assert.equal(issued.grantId, bindingId);
  assert.equal(queryScalar(databaseUrl, `SELECT active_presenter_id::text||':'||disclosure_status||':'||consent_status FROM public.sessions WHERE tenant_id='${fixture.tenantAlpha}' AND id='${sessionId}';`), `${presenterId}:delivered:granted`);
  assert.equal(admission().outcome, "replayed", "same server-derived admission is idempotent");
  const secondPresenter = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_admit_runtime_channel_service(
      '019f0000-0000-7000-8000-000000008022','${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentAlpha}',
      '${sessionId}','019f0000-0000-7000-8000-000000008023','recall_meeting',array['scene_presentation'],'${"1".repeat(64)}',0,
      '019f0000-0000-7000-8000-000000008024','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(JSON.stringify({ id: "019f0000-0000-7000-8000-000000008025", subjectRef: "runtime-operator-confirmation", jurisdiction: "BR", evidenceHash, method: "click" }))}'::jsonb,'[]'::jsonb
    );
  `));
  assert.equal(secondPresenter.outcome, "one_mouth_conflict", "a second presenter cannot acquire the same session floor");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_runtime_channel_bindings WHERE id='019f0000-0000-7000-8000-000000008022';"), "0", "one-mouth conflict writes no runtime binding");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_runtime_provider_channel_receipts WHERE binding_id='019f0000-0000-7000-8000-000000008022';"), "0", "one-mouth conflict writes no provider receipt");
  const consume = (kind) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_consume_runtime_channel_grant_service('${bindingId}','${commandFingerprint}','${kind}');`));
  assert.equal(consume("tavus").outcome, "acquired");
  assert.equal(consume("recall").outcome, "acquired", "one bridge grant permits the second paid provider fence");
  assert.equal(consume("scene").outcome, "acquired", "scene has its own constrained consume fence");
  assert.equal(consume("tavus").outcome, "replayed", "same provider cannot consume a grant twice");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_channel_dispatches WHERE tenant_id='${fixture.tenantAlpha}' AND binding_id='${bindingId}';`), "3");
  const reservationId = "019f0000-0000-7000-8000-000000008026";
  const costEventId = "019f0000-0000-7000-8000-000000008027";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantAlpha, fixture.agentAlpha, "runtime-bridge-receipt", reservationId, costEventId, "recall"))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','runtime-recall-actual','https://recall.example.test/runtime-bridge');`)).committed, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-000000008028','${bindingId}','${reservationId}','recall','runtime-recall-wrong','https://recall.example.test/runtime-bridge');`)), "f",
  "a mismatched provider reference cannot bind a receipt");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_provider_channel_receipts WHERE reservation_id='${reservationId}';`), "0", "mismatched provider reference writes zero receipts");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-000000008029','${bindingId}','${reservationId}','recall','runtime-recall-actual','https://recall.example.test/wrong-url');`)), "f",
  "a mismatched provider URL cannot bind a receipt");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_provider_channel_receipts WHERE reservation_id='${reservationId}';`), "0", "mismatched provider URL writes zero receipts");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-000000008030','${bindingId}','${reservationId}','recall','runtime-recall-actual','https://recall.example.test/runtime-bridge');`)), "t",
  "the exact committed provider resource receives one durable receipt");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_provider_channel_receipts WHERE reservation_id='${reservationId}';`), "1");
  const betaReservationId = "019f0000-0000-7000-8000-000000008032";
  const betaCostEventId = "019f0000-0000-7000-8000-000000008033";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantBeta, fixture.agentBeta, "runtime-bridge-beta-receipt", betaReservationId, betaCostEventId, "recall"))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${betaReservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${betaReservationId}','runtime-recall-beta','https://recall.example.test/beta-bridge');`)).committed, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-000000008034','${bindingId}','${betaReservationId}','recall','runtime-recall-beta','https://recall.example.test/beta-bridge');`)), "f",
  "a beta reservation cannot bind to an alpha runtime grant");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_provider_channel_receipts WHERE reservation_id='${betaReservationId}';`), "0",
    "cross-tenant reservation attempt writes no receipt");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-000000008035','${bindingId}','${reservationId}','recall','runtime-recall-actual','https://recall.example.test/runtime-bridge');`)), "t",
  "an exact alpha receipt replays true after a rejected cross-tenant attempt");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_provider_channel_receipts WHERE reservation_id='${reservationId}';`), "1",
    "exact receipt replay never creates a second alpha row");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_set_runtime_kill_switch_service(
    '019f0000-0000-7000-8000-000000008006','${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentAlpha}','recall_meeting','provider_dispatch',false,'incident_hold'
  );`)), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_kill_switch_events WHERE tenant_id='${fixture.tenantAlpha}' AND reason_code='incident_hold';`), "1", "kill switch state transition leaves durable audit evidence");
  assertFailed(runSql(databaseUrl, `INSERT INTO public.portal_runtime_kill_switch_events
    (id,tenant_id,kill_switch_id,actor_id,enabled,reason_code)
    VALUES ('019f0000-0000-7000-8000-000000008031','${fixture.tenantBeta}','019f0000-0000-7000-8000-000000008006','${fixture.actorBeta}',false,'cross_tenant_switch');`),
  "composite kill-switch FK rejects a cross-tenant event");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_runtime_kill_switch_events WHERE id='019f0000-0000-7000-8000-000000008031';"), "0");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_runtime_channel_status_service('${fixture.tenantAlpha}','${fixture.agentAlpha}','recall_meeting','provider_dispatch');`)).enabled, false);
  const blockedId = "019f0000-0000-7000-8000-000000008007";
  const blockedSession = "019f0000-0000-7000-8000-000000008008";
  const blockedPresenter = "019f0000-0000-7000-8000-000000008009";
  const blockedDisclosure = "019f0000-0000-7000-8000-000000008010";
  const blockedConsent = "019f0000-0000-7000-8000-000000008011";
  const noPurpose = JSON.stringify({ id: blockedConsent, subjectRef: "runtime-operator-confirmation", jurisdiction: "BR", evidenceHash, method: "click" });
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_admit_runtime_channel_service(
    '${blockedId}','${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentAlpha}','${blockedSession}','${blockedPresenter}',
    'tavus_video',array['recording'],'${"d".repeat(64)}',0,'${blockedDisclosure}','runtime-v1','${disclosureHash}','spoken','pt-BR','${sqlLiteral(noPurpose)}'::jsonb,'[]'::jsonb
  );`)), "an optional capability without purpose evidence fails before disclosure/session persistence");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_runtime_channel_bindings WHERE id='${blockedId}';`), "0");
}

// ADR-039 wave 1a. Unlike portal_admit_runtime_channel_service, admission
// here never creates the session/disclosure/consent evidence it checks, so
// every fixture session below is inserted directly (the same durable shape
// ADR-038's channel admission would have left behind), never through a
// business-action RPC.
function businessActionSessionFixtureSql(tenantId, agentId, sessionId, presenterId, disclosureStatus, consentStatus) {
  return `
    INSERT INTO public.sessions (tenant_id,id,agent_id,role_pack_id,role_pack_version,channel_type,status,active_presenter_id,disclosure_status,consent_status)
    VALUES ('${tenantId}','${sessionId}','${agentId}','sales','business-action-harness-v1','api','ready','${presenterId}','${disclosureStatus}','${consentStatus}');
    INSERT INTO public.session_participants (tenant_id,id,session_id,participant_type,display_name,joined_at)
    VALUES ('${tenantId}','${presenterId}','${sessionId}','digital_presenter','Business Action Harness Presenter',now());
  `;
}

function leadDataCaptureConsentSql(tenantId, sessionId, consentId) {
  return `
    INSERT INTO public.consent_evidence (tenant_id,id,session_id,subject_ref,consent_type,purpose,status,method,jurisdiction,disclosure_version,evidence_hash,captured_at)
    VALUES ('${tenantId}','${consentId}','${sessionId}','business-action-harness-subject','lead_data_capture','lead_data_capture','granted','click','BR','business-action-harness-v1','${"e".repeat(64)}',now());
  `;
}

async function assertBusinessActionAdmissionAndLeads(databaseUrl) {
  const fp = "9".repeat(64);
  const admit = (overrides = {}) => {
    const p = {
      grantId: "019f0000-0000-7000-8000-000000009100", tenantId: fixture.tenantAlpha, agentId: fixture.agentAlpha,
      sessionId: "019f0000-0000-7000-8000-000000009101", presenterId: "019f0000-0000-7000-8000-000000009102",
      actionKind: "register_lead", fingerprint: fp, generation: 0,
      ...overrides,
    };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_admit_business_action_service(
      '${p.grantId}','${p.tenantId}','${p.agentId}','${p.sessionId}','${p.presenterId}','${p.actionKind}','${p.fingerprint}',${p.generation}
    );`));
  };
  const register = (overrides = {}) => {
    const p = {
      leadId: "019f0000-0000-7000-8000-000000009200", receiptId: "019f0000-0000-7000-8000-000000009201",
      grantId: "019f0000-0000-7000-8000-000000009100", contactName: "Ana Prospect",
      contactEmail: "ana@example.test", contactPhone: null, summary: "Interessada no plano anual",
      ...overrides,
    };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_register_business_lead_service(
      '${p.leadId}','${p.receiptId}','${p.grantId}','${sqlLiteral(p.contactName)}',
      ${p.contactEmail === null ? "null" : `'${sqlLiteral(p.contactEmail)}'`},
      ${p.contactPhone === null ? "null" : `'${sqlLiteral(p.contactPhone)}'`},
      '${sqlLiteral(p.summary)}'
    );`));
  };

  // -- flag independence: bridge disabled without any read/write --
  assert.equal(queryScalar(databaseUrl, "SELECT to_regprocedure('public.portal_admit_business_action_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,integer)') IS NOT NULL;"), "t",
    "the service RPC itself has no PORTAL_BUSINESS_ACTION_BRIDGE_ENABLED concept -- the flag is enforced by apps/portal/src/lib/runtime/portal-business-action-bridge.ts before any RPC call, proven by tests/portal/business-action-bridge.test.mjs");

  // -- disclosure / essential consent / purpose consent rejections --
  const pendingSession = "019f0000-0000-7000-8000-000000009110";
  const pendingPresenter = "019f0000-0000-7000-8000-000000009111";
  assertSucceeded(runSql(databaseUrl, businessActionSessionFixtureSql(fixture.tenantAlpha, fixture.agentAlpha, pendingSession, pendingPresenter, "pending", "pending")), "pending disclosure/consent session fixture");
  assert.equal(admit({ grantId: "019f0000-0000-7000-8000-000000009112", sessionId: pendingSession, presenterId: pendingPresenter, fingerprint: "1".repeat(64) }).outcome, "denied_disclosure");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_business_action_grants WHERE id='019f0000-0000-7000-8000-000000009112';"), "0", "a denied admission never persists a grant");

  const consentPendingSession = "019f0000-0000-7000-8000-000000009120";
  const consentPendingPresenter = "019f0000-0000-7000-8000-000000009121";
  assertSucceeded(runSql(databaseUrl, businessActionSessionFixtureSql(fixture.tenantAlpha, fixture.agentAlpha, consentPendingSession, consentPendingPresenter, "delivered", "pending")), "delivered disclosure, pending consent session fixture");
  assert.equal(admit({ grantId: "019f0000-0000-7000-8000-000000009122", sessionId: consentPendingSession, presenterId: consentPendingPresenter, fingerprint: "2".repeat(64) }).outcome, "denied_essential_consent");

  const noPurposeSession = "019f0000-0000-7000-8000-000000009130";
  const noPurposePresenter = "019f0000-0000-7000-8000-000000009131";
  assertSucceeded(runSql(databaseUrl, businessActionSessionFixtureSql(fixture.tenantAlpha, fixture.agentAlpha, noPurposeSession, noPurposePresenter, "delivered", "granted")), "essential-only session fixture");
  assert.equal(admit({ grantId: "019f0000-0000-7000-8000-000000009132", sessionId: noPurposeSession, presenterId: noPurposePresenter, fingerprint: "3".repeat(64) }).outcome, "denied_purpose_consent",
    "essential_processing alone never authorizes register_lead -- lead_data_capture is a distinct Art. 5 purpose");

  // -- presenter mismatch (One Mouth Rule read, ADR-039) --
  const wrongPresenter = "019f0000-0000-7000-8000-000000009133";
  assert.equal(admit({ grantId: "019f0000-0000-7000-8000-000000009134", sessionId: noPurposeSession, presenterId: wrongPresenter, fingerprint: "4".repeat(64) }).outcome, "presenter_mismatch");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_business_action_grants WHERE id='019f0000-0000-7000-8000-000000009134';"), "0");

  // -- fully satisfied session: issuance, replay and register_lead idempotency --
  const readySession = "019f0000-0000-7000-8000-000000009140";
  const readyPresenter = "019f0000-0000-7000-8000-000000009141";
  assertSucceeded(runSql(databaseUrl, businessActionSessionFixtureSql(fixture.tenantAlpha, fixture.agentAlpha, readySession, readyPresenter, "delivered", "granted")), "fully satisfied session fixture");
  assertSucceeded(runSql(databaseUrl, leadDataCaptureConsentSql(fixture.tenantAlpha, readySession, "019f0000-0000-7000-8000-000000009142")), "lead_data_capture consent fixture");
  const grantId = "019f0000-0000-7000-8000-000000009150";
  const issued = admit({ grantId, sessionId: readySession, presenterId: readyPresenter, fingerprint: "5".repeat(64) });
  assert.equal(issued.outcome, "issued");
  assert.equal(issued.grantId, grantId);
  const replayed = admit({ grantId, sessionId: readySession, presenterId: readyPresenter, fingerprint: "5".repeat(64) });
  assert.equal(replayed.outcome, "replayed", "an identical admission command is idempotent");
  assert.equal(replayed.grantId, grantId);
  assert.equal(replayed.generation, 0);

  // A caller that (correctly or not) generates a fresh grantId per retry --
  // exactly what apps/portal/src/lib/runtime/portal-business-action-bridge.ts
  // does by default when nothing threads the first attempt's grantId through
  // -- must still replay gracefully via (tenant_id, session_id,
  // command_fingerprint), never a raw unique_violation surfacing to the
  // caller.
  const replayedFreshId = admit({ grantId: "019f0000-0000-7000-8000-0000000091ff", sessionId: readySession, presenterId: readyPresenter, fingerprint: "5".repeat(64) });
  assert.equal(replayedFreshId.outcome, "replayed", "a retry with a different grantId but the same session+fingerprint replays the original grant instead of raising a constraint violation");
  assert.equal(replayedFreshId.grantId, grantId, "the replay reports the FIRST grant's id, never the fresh one the retry generated");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_business_action_grants WHERE id='019f0000-0000-7000-8000-0000000091ff';"), "0",
    "the fresh grantId from the retry attempt is never actually persisted as a second row");

  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `SELECT public.portal_admit_business_action_service(
    '019f0000-0000-7000-8000-000000009151','${fixture.tenantAlpha}','${fixture.agentAlpha}','${readySession}','${readyPresenter}','register_lead','${"6".repeat(64)}',0
  );`)), "authenticated callers cannot directly admit a business action");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_business_action_grants WHERE id='019f0000-0000-7000-8000-000000009151';"), "0");

  const firstRegistration = register({ leadId: "019f0000-0000-7000-8000-000000009152", receiptId: "019f0000-0000-7000-8000-000000009153", grantId });
  assert.equal(firstRegistration.outcome, "succeeded");
  assert.equal(firstRegistration.leadId, "019f0000-0000-7000-8000-000000009152");
  const secondRegistration = register({ leadId: "019f0000-0000-7000-8000-000000009154", receiptId: "019f0000-0000-7000-8000-000000009155", grantId, contactName: "Ana Prospect (retry)" });
  assert.equal(secondRegistration.outcome, "succeeded", "a retried register_lead call against the same grant replays the existing receipt");
  assert.equal(secondRegistration.leadId, firstRegistration.leadId, "the same idempotency key (the grant's command_fingerprint) never creates a second lead");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_leads WHERE tenant_id='${fixture.tenantAlpha}' AND session_id='${readySession}';`), "1");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${grantId}';`), "1");
  assert.equal(queryScalar(databaseUrl, `SELECT contact_name FROM public.portal_business_action_leads WHERE id='${firstRegistration.leadId}';`), "Ana Prospect",
    "the replayed retry never overwrites the durable lead row");

  // A genuinely distinct intent (its own commandFingerprint) on the same
  // session is a second lead, never collapsed with the first.
  const secondGrantId = "019f0000-0000-7000-8000-000000009160";
  const secondIssued = admit({ grantId: secondGrantId, sessionId: readySession, presenterId: readyPresenter, fingerprint: "7".repeat(64) });
  assert.equal(secondIssued.outcome, "issued");
  const secondDistinctRegistration = register({ leadId: "019f0000-0000-7000-8000-000000009161", receiptId: "019f0000-0000-7000-8000-000000009162", grantId: secondGrantId, contactName: "Bruno Prospect", contactEmail: null, contactPhone: "+55 11 90000-0000" });
  assert.equal(secondDistinctRegistration.outcome, "succeeded");
  assert.notEqual(secondDistinctRegistration.leadId, firstRegistration.leadId);
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_leads WHERE tenant_id='${fixture.tenantAlpha}' AND session_id='${readySession}';`), "2");

  assertFailed(runSql(databaseUrl, `INSERT INTO public.portal_business_action_leads
    (id,tenant_id,agent_id,session_id,contact_name,idempotency_key) VALUES
    ('019f0000-0000-7000-8000-000000009163','${fixture.tenantAlpha}','${fixture.agentAlpha}','${readySession}','No Contact Channel','${"8".repeat(64)}');`),
  "register_lead requires at least one of contactEmail/contactPhone at the database boundary, not only in the application layer");

  // -- kill switch: scoped to one tenant, never leaking to another --
  const betaSession = "019f0000-0000-7000-8000-000000009170";
  const betaPresenter = "019f0000-0000-7000-8000-000000009171";
  assertSucceeded(runSql(databaseUrl, businessActionSessionFixtureSql(fixture.tenantBeta, fixture.agentBeta, betaSession, betaPresenter, "delivered", "granted")), "beta fully satisfied session fixture");
  assertSucceeded(runSql(databaseUrl, leadDataCaptureConsentSql(fixture.tenantBeta, betaSession, "019f0000-0000-7000-8000-000000009172")), "beta lead_data_capture consent fixture");

  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_business_action_status_service('${fixture.tenantAlpha}','${fixture.agentAlpha}','register_lead');`)).enabled, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_set_business_action_kill_switch_service(
    '019f0000-0000-7000-8000-000000009180','${fixture.tenantAlpha}','${fixture.actorAlpha}',null,'register_lead',false,'incident_hold'
  );`)), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_kill_switch_events WHERE tenant_id='${fixture.tenantAlpha}' AND reason_code='incident_hold';`), "1");
  assertFailed(runSql(databaseUrl, `INSERT INTO public.portal_business_action_kill_switch_events
    (id,tenant_id,kill_switch_id,actor_id,enabled,reason_code) VALUES
    ('019f0000-0000-7000-8000-000000009181','${fixture.tenantBeta}','019f0000-0000-7000-8000-000000009180','${fixture.actorBeta}',false,'cross_tenant_switch');`),
  "composite kill-switch FK rejects a cross-tenant event");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_business_action_status_service('${fixture.tenantAlpha}','${fixture.agentAlpha}','register_lead');`)).enabled, false);

  const blockedGrantId = "019f0000-0000-7000-8000-000000009182";
  assert.equal(admit({ grantId: blockedGrantId, sessionId: readySession, presenterId: readyPresenter, fingerprint: "a".repeat(64) }).outcome, "blocked_kill_switch");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_grants WHERE id='${blockedGrantId}';`), "0");

  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_business_action_status_service('${fixture.tenantBeta}','${fixture.agentBeta}','register_lead');`)).enabled, true,
    "a tenant-scoped kill switch never blocks a different tenant");
  const betaGrantId = "019f0000-0000-7000-8000-000000009183";
  const betaIssued = admit({ grantId: betaGrantId, tenantId: fixture.tenantBeta, agentId: fixture.agentBeta, sessionId: betaSession, presenterId: betaPresenter, fingerprint: "b".repeat(64) });
  assert.equal(betaIssued.outcome, "issued", "tenant beta admits register_lead while tenant alpha stays blocked");
  const betaRegistration = register({ leadId: "019f0000-0000-7000-8000-000000009184", receiptId: "019f0000-0000-7000-8000-000000009185", grantId: betaGrantId, contactName: "Carla Prospect", contactEmail: "carla@example.test" });
  assert.equal(betaRegistration.outcome, "succeeded");

  // Latent bug found while implementing the 0055 e-mail-bound migration: this
  // restore call used to reuse the SAME event id (...9180) as the disable
  // call above. portal_set_business_action_kill_switch_service's own
  // idempotency guard (`if exists(select 1 from
  // portal_business_action_kill_switch_events where id=p_id) then return
  // true`) then treated the "restore" as a replay of the "disable" and
  // silently no-op'ed it -- the switch stayed enabled=false even though the
  // call returned `true` and this assertion never noticed, because it only
  // checked the return value, never the actual switch state afterward. A
  // fresh event id here (...9186, never used before in this suite) is what
  // makes this a genuinely new event instead of a replay; the assertion
  // right after now also confirms the switch state itself, not just the
  // RPC's return value.
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_set_business_action_kill_switch_service(
    '019f0000-0000-7000-8000-000000009186','${fixture.tenantAlpha}','${fixture.actorAlpha}',null,'register_lead',true,'incident_resolved'
  );`)), "t", "restore the kill switch so it never leaks state into a later test run of this suite");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_business_action_status_service('${fixture.tenantAlpha}','${fixture.agentAlpha}','register_lead');`)).enabled, true,
    "the restore call above must have actually re-enabled the switch, not silently no-op'ed as a replay of the disable event");

  // -- register_lead RPC requires the agent settings/kill switch setters to stay tenant_admin gated --
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_set_business_action_agent_settings_service('${fixture.tenantAlpha}','${fixture.actorBeta}','${fixture.agentAlpha}',true);`)));
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_set_business_action_agent_settings_service('${fixture.tenantAlpha}','${fixture.actorAlpha}','${fixture.agentAlpha}',true);`)), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT auto_confirm_scheduling FROM public.portal_business_action_agent_settings WHERE tenant_id='${fixture.tenantAlpha}' AND agent_id='${fixture.agentAlpha}';`), "t");

  // -- ADR-041 defense-in-depth (0055): contactEmail gets the same
  // char_length(...) <= 320 (RFC 5321 sec. 4.5.3.1.3) bound at the database
  // boundary that apps/portal/src/lib/google-calendar/id-token.ts's
  // MAX_EMAIL_CHARS already enforces in the application layer. Both emails
  // below are valid per the format regex alone -- only the new length
  // branch can possibly reject the oversized one, proving this is a real
  // bound, not just a stricter format check in disguise. Runs against
  // tenantBeta/betaSession (never kill-switched anywhere in this function,
  // unlike tenantAlpha/readySession above) so it cannot depend on the
  // kill-switch restore a few lines up staying correctly applied.
  const boundaryEmail = `${"a".repeat(307)}@example.test`; // exactly 320 chars
  const oversizedEmail = `${"a".repeat(308)}@example.test`; // 321 chars
  assert.equal(boundaryEmail.length, 320);
  assert.equal(oversizedEmail.length, 321);

  const boundaryGrantId = "019f0000-0000-7000-8000-0000000091a0";
  assert.equal(admit({ grantId: boundaryGrantId, tenantId: fixture.tenantBeta, agentId: fixture.agentBeta, sessionId: betaSession, presenterId: betaPresenter, fingerprint: "c".repeat(64) }).outcome, "issued");
  const boundaryRegistration = register({
    leadId: "019f0000-0000-7000-8000-0000000091a1", receiptId: "019f0000-0000-7000-8000-0000000091a2",
    grantId: boundaryGrantId, contactName: "Boundary Email Prospect", contactEmail: boundaryEmail, contactPhone: null,
  });
  assert.equal(boundaryRegistration.outcome, "succeeded", "a 320-char e-mail (the RFC 5321 bound) still registers exactly as before -- non-regression");
  assert.equal(queryScalar(databaseUrl, `SELECT char_length(contact_email) FROM public.portal_business_action_leads WHERE id='${boundaryRegistration.leadId}';`), "320");

  const oversizedGrantId = "019f0000-0000-7000-8000-0000000091a3";
  assert.equal(admit({ grantId: oversizedGrantId, tenantId: fixture.tenantBeta, agentId: fixture.agentBeta, sessionId: betaSession, presenterId: betaPresenter, fingerprint: "d".repeat(64) }).outcome, "issued");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_register_business_lead_service(
    '019f0000-0000-7000-8000-0000000091a4','019f0000-0000-7000-8000-0000000091a5','${oversizedGrantId}','Oversized Email Prospect',
    '${oversizedEmail}',null,''
  );`)), "portal_register_business_lead_service rejects a 321-char e-mail even though its format regex alone would accept it");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_business_action_leads WHERE id='019f0000-0000-7000-8000-0000000091a4';"), "0",
    "the rejected oversized-email registration never persists a lead row");

  // Bypass the RPC entirely: proves the char_length bound is enforced by the
  // table's own CHECK constraint, not only by portal_register_business_lead_service's
  // plpgsql guard -- the actual defense-in-depth property this migration exists for.
  assertFailed(runSql(databaseUrl, `INSERT INTO public.portal_business_action_leads
    (id,tenant_id,agent_id,session_id,contact_name,contact_email,idempotency_key) VALUES
    ('019f0000-0000-7000-8000-0000000091a6','${fixture.tenantBeta}','${fixture.agentBeta}','${betaSession}','Direct Insert Prospect','${oversizedEmail}','${"e".repeat(64)}');`),
  "portal_business_action_leads_email_chk rejects a >320-char e-mail on a direct INSERT, proving the bound is a database invariant and not only an RPC-layer one");
}

// ADR-039 wave 1b: propose_meeting_slots / confirm_meeting_slot calendar
// scheduling (0052). Runs after assertBusinessActionAdmissionAndLeads, whose
// last statement already flipped auto_confirm_scheduling=true for
// (tenantAlpha, agentAlpha) -- deliberately reused here for the happy-path
// reserve flow instead of re-flipping it, and exercised as still-false by
// default for (tenantBeta, agentBeta), which this function never touches.
function assertBusinessActionCalendarScheduling(databaseUrl) {
  let seq = 0x9500;
  const nextId = () => `019f0000-0000-7000-8000-${(seq++).toString(16).padStart(12, "0")}`;
  let fpSeq = 0;
  const nextFingerprint = () => (fpSeq++).toString(16).padStart(64, "0");

  const connect = (overrides = {}) => {
    const p = {
      id: nextId(), tenantId: fixture.tenantAlpha, actorId: fixture.actorAlpha,
      email: "closer-calendar@example.test", calendarId: "primary", timezone: "America/Sao_Paulo",
      refreshToken: "1//harness-refresh-token-alpha",
      ...overrides,
    };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_connect_google_calendar_service(
      '${p.id}','${p.tenantId}','${p.actorId}','${sqlLiteral(p.email)}','${sqlLiteral(p.calendarId)}','${p.timezone}','${sqlLiteral(p.refreshToken)}'
    );`));
  };
  const disconnect = (tenantId, actorId) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_disconnect_google_calendar_service('${tenantId}','${actorId}');`));
  const context = (tenantId) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_google_calendar_connection_context_service('${tenantId}');`));
  const admitAction = (overrides = {}) => {
    const p = {
      grantId: nextId(), tenantId: fixture.tenantAlpha, agentId: fixture.agentAlpha,
      sessionId: null, presenterId: null, actionKind: "propose_meeting_slots", fingerprint: nextFingerprint(), generation: 0,
      ...overrides,
    };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_admit_business_action_service(
      '${p.grantId}','${p.tenantId}','${p.agentId}','${p.sessionId}','${p.presenterId}','${p.actionKind}','${p.fingerprint}',${p.generation}
    );`));
  };
  const propose = (overrides = {}) => {
    const p = {
      receiptId: nextId(), proposalId: nextId(), grantId: null,
      tenantId: fixture.tenantAlpha, agentId: fixture.agentAlpha, sessionId: null, presenterId: null,
      durationMinutes: 30, timezone: "America/Sao_Paulo", slots: [], contactName: null, contactEmail: null,
      ...overrides,
    };
    const slotsJson = sqlLiteral(JSON.stringify(p.slots));
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_propose_business_meeting_slots_service(
      '${p.receiptId}','${p.proposalId}','${p.grantId}','${p.tenantId}','${p.agentId}','${p.sessionId}','${p.presenterId}',
      ${p.durationMinutes},'${p.timezone}','${slotsJson}'::jsonb,
      ${p.contactName === null ? "null" : `'${sqlLiteral(p.contactName)}'`},
      ${p.contactEmail === null ? "null" : `'${sqlLiteral(p.contactEmail)}'`}
    );`));
  };
  const reserve = (overrides = {}) => {
    const p = {
      reservationId: nextId(), receiptId: nextId(), grantId: null,
      tenantId: fixture.tenantAlpha, agentId: fixture.agentAlpha, sessionId: null, presenterId: null,
      proposalId: null, slotId: null, contactEmail: "prospect@example.test", contactName: "Prospect Harness",
      ...overrides,
    };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reserve_business_meeting_slot_service(
      '${p.reservationId}','${p.receiptId}','${p.grantId}','${p.tenantId}','${p.agentId}','${p.sessionId}','${p.presenterId}',
      '${p.proposalId}','${p.slotId}','${sqlLiteral(p.contactEmail)}','${sqlLiteral(p.contactName)}'
    );`));
  };
  const dispatch = (tenantId, reservationId) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_dispatch_business_meeting_reservation_service('${tenantId}','${reservationId}');`));
  const commit = (overrides = {}) => {
    const p = { tenantId: fixture.tenantAlpha, reservationId: null, receiptId: nextId(), htmlLink: null, ...overrides };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_commit_business_meeting_reservation_service(
      '${p.tenantId}','${p.reservationId}','${p.receiptId}',${p.htmlLink === null ? "null" : `'${sqlLiteral(p.htmlLink)}'`}
    );`));
  };
  const release = (overrides = {}) => {
    const p = { tenantId: fixture.tenantAlpha, reservationId: null, receiptId: nextId(), evidence: "proposal_expired", ...overrides };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_release_business_meeting_reservation_service(
      '${p.tenantId}','${p.reservationId}','${p.receiptId}','${p.evidence}'
    );`));
  };
  const markUnknown = (tenantId, reservationId, failureCode = "google_timeout") => queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_business_meeting_reservation_unknown_service('${tenantId}','${reservationId}','${failureCode}');`));
  const reconcile = (overrides = {}) => {
    const p = {
      approvalId: nextId(), tenantId: fixture.tenantAlpha, reservationId: null, operatorActorId: null,
      fingerprint: null, outcome: "released", releaseEvidenceCode: "operator_reconciliation_absent", htmlLink: null,
      ...overrides,
    };
    return queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reconcile_business_meeting_reservation_service(
      '${p.approvalId}','${p.tenantId}','${p.reservationId}','${p.operatorActorId}','${p.fingerprint}','${p.outcome}',
      ${p.releaseEvidenceCode === null ? "null" : `'${p.releaseEvidenceCode}'`},
      ${p.htmlLink === null ? "null" : `'${sqlLiteral(p.htmlLink)}'`}
    );`));
  };

  // -- connection lifecycle (tenantBeta, isolated from the scheduling flow below) --
  assert.equal(context(fixture.tenantBeta).outcome, "not_connected");
  const firstConnect = connect({ tenantId: fixture.tenantBeta, actorId: fixture.actorBeta, refreshToken: "1//harness-refresh-token-beta-v1" });
  assert.equal(firstConnect.outcome, "connected");
  const firstContext = context(fixture.tenantBeta);
  assert.equal(firstContext.outcome, "found");
  assert.equal(firstContext.status, "connected");
  assert.equal(firstContext.calendarId, "primary");
  assert.ok(firstContext.vaultSecretId, "connection context exposes the opaque vault secret reference");
  const rawConnectionRow = queryRows(databaseUrl, `SELECT * FROM public.portal_business_action_calendar_connections WHERE tenant_id='${fixture.tenantBeta}';`).join("\n");
  assert.ok(!rawConnectionRow.includes("harness-refresh-token-beta"), "the raw refresh token never appears in any column of the connections table");
  const firstSecretId = firstContext.vaultSecretId;
  assert.equal(queryScalar(databaseUrl, `SELECT secret FROM vault.secrets WHERE id='${firstSecretId}';`), "1//harness-refresh-token-beta-v1",
    "sanity check on the local Vault stub itself: the secret really is stored, just never read back through the connections table");

  const reconnect = connect({ tenantId: fixture.tenantBeta, actorId: fixture.actorBeta, refreshToken: "1//harness-refresh-token-beta-v2" });
  assert.equal(reconnect.outcome, "connected");
  const secondContext = context(fixture.tenantBeta);
  assert.notEqual(secondContext.vaultSecretId, firstSecretId, "reconnecting rotates to a fresh Vault secret");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM vault.secrets WHERE id='${firstSecretId}';`), "0", "the prior secret is deleted from Vault on reconnect, never left orphaned");
  assert.equal(queryScalar(databaseUrl, `SELECT secret FROM vault.secrets WHERE id='${secondContext.vaultSecretId}';`), "1//harness-refresh-token-beta-v2");

  // The exact self-recovery path ADR-039 describes for reauth_required: a
  // worker (out of scope here) would flip status without touching
  // vault_secret_id (the CHECK constraint requires it stay non-null for any
  // non-revoked status). Reconnecting must still succeed -- this is the
  // concrete scenario the original create-before-delete ordering bug broke,
  // since the Vault secret name is deterministic per tenant and the stale
  // row under that name was still present when create_secret ran.
  runSql(databaseUrl, `UPDATE public.portal_business_action_calendar_connections SET status='reauth_required' WHERE tenant_id='${fixture.tenantBeta}';`);
  const reauthReconnect = connect({ tenantId: fixture.tenantBeta, actorId: fixture.actorBeta, refreshToken: "1//harness-refresh-token-beta-v3" });
  assert.equal(reauthReconnect.outcome, "connected", "reconnecting from reauth_required succeeds instead of colliding on the Vault secret name");
  const thirdContext = context(fixture.tenantBeta);
  assert.equal(thirdContext.status, "connected");
  assert.notEqual(thirdContext.vaultSecretId, secondContext.vaultSecretId, "the reauth_required reconnect also rotates to a fresh Vault secret");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM vault.secrets WHERE id='${secondContext.vaultSecretId}';`), "0", "the stale reauth_required secret is deleted, never left orphaned");

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_disconnect_google_calendar_service('${fixture.tenantBeta}','${nextId()}');`)),
  "an actor with no tenant_admin membership cannot disconnect a calendar");

  const disconnected = disconnect(fixture.tenantBeta, fixture.actorBeta);
  assert.equal(disconnected.outcome, "revoked");
  const revokedContext = context(fixture.tenantBeta);
  assert.equal(revokedContext.outcome, "found", "a revoked connection row still exists -- context distinguishes never-connected from revoked");
  assert.equal(revokedContext.status, "revoked");
  assert.equal(revokedContext.vaultSecretId, null, "no dangling Vault reference survives revocation");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM vault.secrets WHERE id='${thirdContext.vaultSecretId}';`), "0", "disconnect deletes the live Vault secret");
  assert.equal(disconnect(fixture.tenantBeta, fixture.actorBeta).outcome, "revoked", "disconnecting an already-revoked connection is idempotent, never an error");

  // -- ADR-041 defense-in-depth (0055): google_account_email gets the same
  // 320-char bound as contactEmail elsewhere in this domain. Not named in
  // the original task list, but this RPC's own p_google_account_email check
  // had the identical gap (format regex only, no char_length) -- same fix,
  // same reasoning, isolated on tenantGamma so it never disturbs tenantBeta's
  // already-exercised connect/reconnect/revoke state above.
  const boundaryGoogleEmail = `${"g".repeat(307)}@example.test`; // exactly 320 chars
  const oversizedGoogleEmail = `${"g".repeat(308)}@example.test`; // 321 chars
  assert.equal(boundaryGoogleEmail.length, 320);
  assert.equal(oversizedGoogleEmail.length, 321);
  const boundaryConnect = connect({ tenantId: fixture.tenantGamma, actorId: fixture.actorGamma, email: boundaryGoogleEmail, refreshToken: "1//harness-refresh-token-gamma-boundary" });
  assert.equal(boundaryConnect.outcome, "connected", "a 320-char google_account_email (the RFC 5321 bound) still connects exactly as before -- non-regression");
  assert.equal(queryScalar(databaseUrl, `SELECT char_length(google_account_email) FROM public.portal_business_action_calendar_connections WHERE tenant_id='${fixture.tenantGamma}';`), "320");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_connect_google_calendar_service(
    '${nextId()}','${fixture.tenantGamma}','${fixture.actorGamma}','${oversizedGoogleEmail}','primary','America/Sao_Paulo','1//harness-refresh-token-gamma-oversized'
  );`)), "portal_connect_google_calendar_service rejects a 321-char google_account_email even though its format regex alone would accept it");
  assert.equal(queryScalar(databaseUrl, `SELECT google_account_email FROM public.portal_business_action_calendar_connections WHERE tenant_id='${fixture.tenantGamma}';`), boundaryGoogleEmail,
    "the rejected oversized-email reconnect attempt never overwrites the tenant's live connection row");

  // -- scheduling flow (tenantAlpha/agentAlpha, auto_confirm_scheduling already true) --
  assert.equal(connect({ tenantId: fixture.tenantAlpha, actorId: fixture.actorAlpha, refreshToken: "1//harness-refresh-token-alpha-scheduling" }).outcome, "connected");

  const calSession = nextId();
  const calPresenter = nextId();
  assertSucceeded(runSql(databaseUrl, businessActionSessionFixtureSql(fixture.tenantAlpha, fixture.agentAlpha, calSession, calPresenter, "delivered", "granted")), "calendar scheduling session fixture");

  // propose_meeting_slots never needs a purpose-consent beyond essential --
  // ADR-039's explicit exemption, distinct from confirm_meeting_slot below.
  const proposeGrantId = nextId();
  const proposeIssued = admitAction({ grantId: proposeGrantId, actionKind: "propose_meeting_slots", sessionId: calSession, presenterId: calPresenter });
  assert.equal(proposeIssued.outcome, "issued");

  const slot1Id = nextId();
  const slot2Id = nextId();
  const firstProposal = propose({
    grantId: proposeGrantId, sessionId: calSession, presenterId: calPresenter,
    slots: [
      { id: slot1Id, startAt: "2026-09-01T14:00:00Z", endAt: "2026-09-01T14:30:00Z" },
      { id: slot2Id, startAt: "2026-09-01T15:00:00Z", endAt: "2026-09-01T15:30:00Z" },
    ],
  });
  assert.equal(firstProposal.outcome, "succeeded");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_proposal_slots WHERE tenant_id='${fixture.tenantAlpha}' AND proposal_id='${firstProposal.proposalId}';`), "2");
  const replayedProposal = propose({
    grantId: proposeGrantId, sessionId: calSession, presenterId: calPresenter,
    slots: [{ id: nextId(), startAt: "2026-09-01T16:00:00Z", endAt: "2026-09-01T16:30:00Z" }],
  });
  assert.equal(replayedProposal.outcome, "succeeded");
  assert.equal(replayedProposal.proposalId, firstProposal.proposalId, "a retried propose_meeting_slots call against the same grant replays the existing proposal");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_proposals WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${proposeGrantId}';`), "1");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_proposal_slots WHERE tenant_id='${fixture.tenantAlpha}' AND proposal_id='${firstProposal.proposalId}';`), "2", "a replayed propose call never appends a third slot row");

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_propose_business_meeting_slots_service('${nextId()}','${nextId()}','019f0000-0000-7000-8000-000000009150','${fixture.tenantAlpha}','${fixture.agentAlpha}','${calSession}','${calPresenter}',30,'UTC','[]'::jsonb,null,null);`)),
  "a grant issued for register_lead (from assertBusinessActionAdmissionAndLeads) cannot be spent against propose_meeting_slots");

  // -- ADR-041 defense-in-depth (0055): propose_meeting_slots' contactEmail
  // gets the same 320-char bound.
  const proposeBoundaryEmail = `${"p".repeat(307)}@example.test`; // exactly 320 chars
  const proposeOversizedEmail = `${"p".repeat(308)}@example.test`; // 321 chars
  assert.equal(proposeBoundaryEmail.length, 320);
  assert.equal(proposeOversizedEmail.length, 321);

  const proposeBoundaryGrantId = nextId();
  assert.equal(admitAction({ grantId: proposeBoundaryGrantId, actionKind: "propose_meeting_slots", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const boundaryProposal = propose({
    grantId: proposeBoundaryGrantId, sessionId: calSession, presenterId: calPresenter, contactEmail: proposeBoundaryEmail,
    slots: [{ id: nextId(), startAt: "2026-09-03T14:00:00Z", endAt: "2026-09-03T14:30:00Z" }],
  });
  assert.equal(boundaryProposal.outcome, "succeeded", "a 320-char proposal contactEmail still proposes exactly as before -- non-regression");
  assert.equal(queryScalar(databaseUrl, `SELECT char_length(contact_email) FROM public.portal_business_action_proposals WHERE id='${boundaryProposal.proposalId}';`), "320");

  const proposeOversizedGrantId = nextId();
  assert.equal(admitAction({ grantId: proposeOversizedGrantId, actionKind: "propose_meeting_slots", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_propose_business_meeting_slots_service(
    '${nextId()}','${nextId()}','${proposeOversizedGrantId}','${fixture.tenantAlpha}','${fixture.agentAlpha}','${calSession}','${calPresenter}',
    30,'America/Sao_Paulo','[{"id":"${nextId()}","startAt":"2026-09-03T15:00:00Z","endAt":"2026-09-03T15:30:00Z"}]'::jsonb,null,'${proposeOversizedEmail}'
  );`)), "portal_propose_business_meeting_slots_service rejects a 321-char contactEmail even though its format regex alone would accept it");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_proposals WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${proposeOversizedGrantId}';`), "0",
    "the rejected oversized-email proposal never persists");

  // confirm_meeting_slot requires the meeting_scheduling purpose consent
  // ADR-039 adds -- denied before it is captured, issued once it is.
  const preConsentConfirmGrant = admitAction({ grantId: nextId(), actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter });
  assert.equal(preConsentConfirmGrant.outcome, "denied_purpose_consent");
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.consent_evidence (tenant_id,id,session_id,subject_ref,consent_type,purpose,status,method,jurisdiction,disclosure_version,evidence_hash,captured_at)
    VALUES ('${fixture.tenantAlpha}','${nextId()}','${calSession}','business-action-harness-subject','meeting_scheduling','meeting_scheduling','granted','click','BR','business-action-harness-v1','${"f".repeat(64)}',now());
  `), "meeting_scheduling consent fixture");

  const confirmGrant1 = nextId();
  assert.equal(admitAction({ grantId: confirmGrant1, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");

  const reservation1 = reserve({ grantId: confirmGrant1, sessionId: calSession, presenterId: calPresenter, proposalId: firstProposal.proposalId, slotId: slot1Id });
  assert.equal(reservation1.outcome, "reserved");
  assert.equal(reservation1.googleEventId, reservation1.reservationId.replaceAll("-", ""), "google_event_id is deterministically derived from the reservation's own id");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${reservation1.reservationId}';`), "reserved");

  const reservation1Replay = reserve({ grantId: confirmGrant1, sessionId: calSession, presenterId: calPresenter, proposalId: firstProposal.proposalId, slotId: slot1Id });
  assert.equal(reservation1Replay.outcome, "replayed");
  assert.equal(reservation1Replay.reservationId, reservation1.reservationId);

  // -- slot conflict: a second, independently admitted confirm_meeting_slot
  // grant racing for the same slot loses at the database's own partial
  // unique index, not by a pre-check that a concurrent caller could race past --
  const confirmGrant2 = nextId();
  assert.equal(admitAction({ grantId: confirmGrant2, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const conflictAttempt = reserve({ grantId: confirmGrant2, sessionId: calSession, presenterId: calPresenter, proposalId: firstProposal.proposalId, slotId: slot1Id });
  assert.equal(conflictAttempt.outcome, "rejected");
  assert.equal(conflictAttempt.reason, "slot_conflict");
  assert.equal(queryScalar(databaseUrl, `SELECT outcome FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${confirmGrant2}';`), "rejected");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_calendar_reservations WHERE tenant_id='${fixture.tenantAlpha}' AND slot_id='${slot1Id}' AND state<>'released';`), "1", "the slot never ends up with two live reservations");

  // -- dispatch/commit fence --
  const firstDispatch = dispatch(fixture.tenantAlpha, reservation1.reservationId);
  assert.equal(firstDispatch.acquired, true);
  assert.equal(firstDispatch.state, "provider_in_flight");
  // O snapshot completo precisa vir junto da fence: sem ele a aplicacao nao
  // tem como montar InsertCalendarEventRequest sem uma segunda leitura que
  // reabriria a corrida que o "for update" fecha (mesmo achado do domínio
  // de checkout, 0069).
  assert.equal(firstDispatch.reservationId, reservation1.reservationId);
  assert.equal(firstDispatch.startAt, reservation1.startAt);
  assert.equal(firstDispatch.endAt, reservation1.endAt);
  assert.equal(firstDispatch.timezone, reservation1.timezone);
  assert.equal(firstDispatch.contactEmail, "prospect@example.test");
  const secondDispatch = dispatch(fixture.tenantAlpha, reservation1.reservationId);
  assert.equal(secondDispatch.acquired, false, "dispatching an already in-flight reservation never re-fires nor fails");
  assert.equal(secondDispatch.state, "provider_in_flight");

  const committed = commit({ reservationId: reservation1.reservationId, htmlLink: "https://calendar.google.com/event?eid=harness1" });
  assert.equal(committed.outcome, "succeeded");
  assert.equal(committed.state, "committed");
  const commitReceipt = queryRows(databaseUrl, `SELECT outcome,effect_hash FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${confirmGrant1}';`)[0];
  assert.match(commitReceipt, /succeeded/);
  const replayedCommit = commit({ reservationId: reservation1.reservationId });
  assert.equal(replayedCommit.outcome, "succeeded", "a retried commit call against the same grant replays the existing receipt instead of erroring on the provider_in_flight precondition");

  const proposeGrant2 = nextId();
  assert.equal(admitAction({ grantId: proposeGrant2, actionKind: "propose_meeting_slots", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const slot3Id = nextId();
  const slot4Id = nextId();
  const slot5Id = nextId();
  const slot6Id = nextId();
  const slot7Id = nextId();
  const secondProposal = propose({
    grantId: proposeGrant2, sessionId: calSession, presenterId: calPresenter,
    slots: [
      { id: slot3Id, startAt: "2026-09-02T14:00:00Z", endAt: "2026-09-02T14:30:00Z" },
      { id: slot4Id, startAt: "2026-09-02T15:00:00Z", endAt: "2026-09-02T15:30:00Z" },
      { id: slot5Id, startAt: "2026-09-02T16:00:00Z", endAt: "2026-09-02T16:30:00Z" },
      { id: slot6Id, startAt: "2026-09-02T17:00:00Z", endAt: "2026-09-02T17:30:00Z" },
      { id: slot7Id, startAt: "2026-09-02T18:00:00Z", endAt: "2026-09-02T18:30:00Z" },
    ],
  });
  assert.equal(secondProposal.outcome, "succeeded");

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_business_meeting_reservation_service('${fixture.tenantAlpha}','${nextId()}','${nextId()}');`)),
  "commit on a nonexistent reservation raises, never silently succeeds");

  // -- release: only ever pre-dispatch --
  const releaseGrant = nextId();
  assert.equal(admitAction({ grantId: releaseGrant, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const releaseReservation = reserve({ grantId: releaseGrant, sessionId: calSession, presenterId: calPresenter, proposalId: secondProposal.proposalId, slotId: slot3Id });
  assert.equal(releaseReservation.outcome, "reserved");
  const released = release({ reservationId: releaseReservation.reservationId, evidence: "proposal_expired" });
  assert.equal(released.outcome, "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${releaseReservation.reservationId}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT outcome FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${releaseGrant}';`), "rejected");
  const releasedReplay = release({ reservationId: releaseReservation.reservationId, evidence: "proposal_expired" });
  assert.equal(releasedReplay.outcome, "released", "a retried release call against the same grant replays the existing receipt");

  const notReleasableGrant = nextId();
  assert.equal(admitAction({ grantId: notReleasableGrant, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const notReleasableReservation = reserve({ grantId: notReleasableGrant, sessionId: calSession, presenterId: calPresenter, proposalId: secondProposal.proposalId, slotId: slot4Id });
  assert.equal(dispatch(fixture.tenantAlpha, notReleasableReservation.reservationId).acquired, true);
  const notReleasable = release({ reservationId: notReleasableReservation.reservationId, evidence: "proposal_expired" });
  assert.equal(notReleasable.outcome, "not_releasable", "the release RPC explicitly refuses to release a reservation past 'reserved', never after a dispatch");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${notReleasableReservation.reservationId}';`), "provider_in_flight");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${notReleasableGrant}';`), "0", "a refused release never writes a receipt -- the attempt is still open, headed for mark-unknown/reconcile instead");

  // -- release pos-dispatch: so aceita calendar_disconnected_at_dispatch em
  // provider_in_flight, o desfecho declarado (nada foi enviado a Google) que
  // portal_google_calendar_connection_context_service/
  // portal_google_calendar_decrypted_refresh_token_service produzem sem
  // exceção quando a conexão caiu entre o reserve e o dispatch. Mesmo
  // achado/mesmo fix já aplicados ao domínio de checkout em 0069.
  const disconnectedAtDispatchGrant = nextId();
  assert.equal(admitAction({ grantId: disconnectedAtDispatchGrant, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const disconnectedAtDispatchReservation = reserve({ grantId: disconnectedAtDispatchGrant, sessionId: calSession, presenterId: calPresenter, proposalId: secondProposal.proposalId, slotId: slot7Id });
  assert.equal(disconnectedAtDispatchReservation.outcome, "reserved");
  // proposal_expired/slot_conflict continuam recusados em reserved -- só calendar_disconnected_at_dispatch é pré-dispatch aceitável.
  assert.equal(release({ reservationId: disconnectedAtDispatchReservation.reservationId, evidence: "calendar_disconnected_at_dispatch" }).outcome, "not_releasable", "calendar_disconnected_at_dispatch exige provider_in_flight, nunca reserved");
  assert.equal(dispatch(fixture.tenantAlpha, disconnectedAtDispatchReservation.reservationId).acquired, true);
  assert.equal(release({ reservationId: disconnectedAtDispatchReservation.reservationId, evidence: "proposal_expired" }).outcome, "not_releasable", "proposal_expired/slot_conflict continuam exigindo reserved, nunca provider_in_flight");
  const disconnectedAtDispatchRelease = release({ reservationId: disconnectedAtDispatchReservation.reservationId, evidence: "calendar_disconnected_at_dispatch" });
  assert.equal(disconnectedAtDispatchRelease.outcome, "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${disconnectedAtDispatchReservation.reservationId}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT release_evidence FROM public.portal_business_action_calendar_reservations WHERE id='${disconnectedAtDispatchReservation.reservationId}';`), "calendar_disconnected_at_dispatch");
  // A fence de dispatch nunca reabre depois de released.
  assert.equal(dispatch(fixture.tenantAlpha, disconnectedAtDispatchReservation.reservationId).acquired, false);

  // -- unknown + dual-operator reconciliation --
  assert.equal(markUnknown(fixture.tenantAlpha, notReleasableReservation.reservationId), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${notReleasableReservation.reservationId}';`), "unknown");
  assert.equal(markUnknown(fixture.tenantAlpha, notReleasableReservation.reservationId), "f", "marking an already-unknown reservation unknown again is a no-op, never an error");

  const secondOperatorUserId = "10000000-0000-4000-8000-000000000090";
  const secondOperatorActorId = nextId();
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users (id, email) VALUES ('${secondOperatorUserId}', 'second-operator@example.test');
    INSERT INTO public.user_tenant_memberships (user_id, tenant_id, actor_id, role) VALUES ('${secondOperatorUserId}', '${fixture.tenantAlpha}', '${secondOperatorActorId}', 'tenant_admin');
  `), "second tenant_admin operator fixture for dual-approval reconciliation");

  const releaseEvidenceFp = "a".repeat(64);
  const firstApproval = reconcile({ reservationId: notReleasableReservation.reservationId, operatorActorId: fixture.actorAlpha, fingerprint: releaseEvidenceFp, outcome: "released" });
  assert.equal(firstApproval.outcome, "awaiting_second_operator");
  assert.equal(firstApproval.approvals, 1);
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${notReleasableReservation.reservationId}';`), "unknown");

  const sameOperatorRetry = reconcile({ reservationId: notReleasableReservation.reservationId, operatorActorId: fixture.actorAlpha, fingerprint: releaseEvidenceFp, outcome: "released" });
  assert.equal(sameOperatorRetry.outcome, "awaiting_second_operator");
  assert.equal(sameOperatorRetry.approvals, 1, "the same operator approving twice never advances the count -- dual approval requires two genuinely distinct people");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${notReleasableReservation.reservationId}';`), "unknown");

  const secondApproval = reconcile({ reservationId: notReleasableReservation.reservationId, operatorActorId: secondOperatorActorId, fingerprint: releaseEvidenceFp, outcome: "released" });
  assert.equal(secondApproval.outcome, "released");
  assert.equal(secondApproval.state, "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${notReleasableReservation.reservationId}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT outcome FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${notReleasableGrant}';`), "failed",
    "a reservation reconciled to released after a real dispatch attempt is a failed confirm_meeting_slot, not a pre-dispatch rejection");

  const idempotentReplay = reconcile({ reservationId: notReleasableReservation.reservationId, operatorActorId: fixture.actorAlpha, fingerprint: releaseEvidenceFp, outcome: "released" });
  assert.equal(idempotentReplay.outcome, "released", "reconciling an already-settled reservation with the same evidence/outcome replays idempotently");
  const conflictingReplay = reconcile({ reservationId: notReleasableReservation.reservationId, operatorActorId: fixture.actorAlpha, fingerprint: "b".repeat(64), outcome: "released" });
  assert.equal(conflictingReplay.outcome, "already_settled", "reconciling a settled reservation with different evidence is a reported conflict, never a silent overwrite");

  // -- the 'committed' reconciliation outcome, which the runtime dual-approval pattern (0043) never allows --
  const committedGrant = nextId();
  assert.equal(admitAction({ grantId: committedGrant, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const committedReservation = reserve({ grantId: committedGrant, sessionId: calSession, presenterId: calPresenter, proposalId: secondProposal.proposalId, slotId: slot5Id });
  assert.equal(dispatch(fixture.tenantAlpha, committedReservation.reservationId).acquired, true);
  assert.equal(markUnknown(fixture.tenantAlpha, committedReservation.reservationId), "t");
  const commitEvidenceFp = "c".repeat(64);
  assert.equal(reconcile({ reservationId: committedReservation.reservationId, operatorActorId: fixture.actorAlpha, fingerprint: commitEvidenceFp, outcome: "committed", releaseEvidenceCode: null }).outcome, "awaiting_second_operator");
  const committedFinal = reconcile({ reservationId: committedReservation.reservationId, operatorActorId: secondOperatorActorId, fingerprint: commitEvidenceFp, outcome: "committed", releaseEvidenceCode: null, htmlLink: "https://calendar.google.com/event?eid=harness-reconciled" });
  assert.equal(committedFinal.outcome, "committed");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${committedReservation.reservationId}';`), "committed");
  assert.equal(queryScalar(databaseUrl, `SELECT committed_at IS NOT NULL FROM public.portal_business_action_calendar_reservations WHERE id='${committedReservation.reservationId}';`), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT outcome FROM public.portal_business_action_receipts WHERE tenant_id='${fixture.tenantAlpha}' AND grant_id='${committedGrant}';`), "succeeded",
    "reconciling to committed produces the same succeeded outcome a direct commit would");

  // -- not reconcilable: a reservation still 'reserved' was never dispatched, so it is not this RPC's problem --
  const notReconcilableGrant = nextId();
  assert.equal(admitAction({ grantId: notReconcilableGrant, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const notReconcilableReservation = reserve({ grantId: notReconcilableGrant, sessionId: calSession, presenterId: calPresenter, proposalId: secondProposal.proposalId, slotId: slot6Id });
  const notReconcilable = reconcile({ reservationId: notReconcilableReservation.reservationId, operatorActorId: fixture.actorAlpha, fingerprint: "d".repeat(64), outcome: "released" });
  assert.equal(notReconcilable.outcome, "not_reconcilable");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.portal_business_action_calendar_reservations WHERE id='${notReconcilableReservation.reservationId}';`), "reserved");

  // -- ADR-041 defense-in-depth (0055): confirm_meeting_slot's reserve step
  // (contactEmail) gets the same 320-char bound. Its own fresh proposal/
  // slots so it never disturbs the slot bookkeeping any test above depends on.
  const emailBoundProposeGrant = nextId();
  assert.equal(admitAction({ grantId: emailBoundProposeGrant, actionKind: "propose_meeting_slots", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const emailBoundSlotA = nextId();
  const emailBoundSlotB = nextId();
  const emailBoundProposal = propose({
    grantId: emailBoundProposeGrant, sessionId: calSession, presenterId: calPresenter,
    slots: [
      { id: emailBoundSlotA, startAt: "2026-09-04T14:00:00Z", endAt: "2026-09-04T14:30:00Z" },
      { id: emailBoundSlotB, startAt: "2026-09-04T15:00:00Z", endAt: "2026-09-04T15:30:00Z" },
    ],
  });
  assert.equal(emailBoundProposal.outcome, "succeeded");

  const reserveBoundaryEmail = `${"r".repeat(307)}@example.test`; // exactly 320 chars
  const reserveOversizedEmail = `${"r".repeat(308)}@example.test`; // 321 chars
  assert.equal(reserveBoundaryEmail.length, 320);
  assert.equal(reserveOversizedEmail.length, 321);

  const reserveBoundaryGrant = nextId();
  assert.equal(admitAction({ grantId: reserveBoundaryGrant, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  const reserveBoundary = reserve({
    grantId: reserveBoundaryGrant, sessionId: calSession, presenterId: calPresenter,
    proposalId: emailBoundProposal.proposalId, slotId: emailBoundSlotA, contactEmail: reserveBoundaryEmail,
  });
  assert.equal(reserveBoundary.outcome, "reserved", "a 320-char confirm contactEmail still reserves exactly as before -- non-regression");
  assert.equal(queryScalar(databaseUrl, `SELECT char_length(contact_email) FROM public.portal_business_action_calendar_reservations WHERE id='${reserveBoundary.reservationId}';`), "320");

  const reserveOversizedGrant = nextId();
  assert.equal(admitAction({ grantId: reserveOversizedGrant, actionKind: "confirm_meeting_slot", sessionId: calSession, presenterId: calPresenter }).outcome, "issued");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reserve_business_meeting_slot_service(
    '${nextId()}','${nextId()}','${reserveOversizedGrant}','${fixture.tenantAlpha}','${fixture.agentAlpha}','${calSession}','${calPresenter}',
    '${emailBoundProposal.proposalId}','${emailBoundSlotB}','${reserveOversizedEmail}',null
  );`)), "portal_reserve_business_meeting_slot_service rejects a 321-char confirm contactEmail even though its format regex alone would accept it");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.portal_business_action_calendar_reservations WHERE slot_id='${emailBoundSlotB}';`), "0",
    "the rejected oversized-email reserve attempt never creates a reservation, leaving the slot free");

  // -- cross-tenant isolation: a real reservation id guessed under the wrong tenant is simply not found --
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_dispatch_business_meeting_reservation_service('${fixture.tenantBeta}','${notReconcilableReservation.reservationId}');`)),
  "a reservation cannot be dispatched under a tenant that does not own it");

  // -- RLS proof: even service_role has no direct table access, only the SECURITY DEFINER RPCs above do --
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, "SELECT 1 FROM public.portal_business_action_calendar_reservations LIMIT 1;")),
    "service_role has no direct SELECT on the calendar reservations table");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, "SELECT 1 FROM public.portal_business_action_calendar_connections LIMIT 1;")),
    "service_role has no direct SELECT on the calendar connections table");
}

// ADR-039 wave 1b-iii (0053): portal_google_calendar_decrypted_refresh_token_service
// is the only RPC in this schema that ever reads a decrypted Vault secret
// back out (0052's portal_google_calendar_connection_context_service
// deliberately never does -- see that function's own comment in the
// migration). Reuses tenants/actors earlier phases already made
// tenant_admin (tenantZeta needs no membership at all -- the RPC only ever
// takes p_tenant_id; tenantDelta/actorDelta and tenantGamma/actorGamma were
// already granted tenant_admin by assertUsageSummaryLedgerTotals and
// assertBillingCheckoutContract) instead of adding new membership fixtures,
// but creates and tears down its own calendar connections here rather than
// depending on whatever state assertBusinessActionCalendarScheduling
// happened to leave tenantAlpha/tenantBeta in.
function assertBusinessActionCalendarCredentialRead(databaseUrl) {
  const readToken = (tenantId) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_google_calendar_decrypted_refresh_token_service('${tenantId}');`));

  // -- (1) a tenant that never connected a calendar at all --
  assert.equal(readToken(fixture.tenantZeta).outcome, "not_connected",
    "a tenant with no calendar connection row has no decrypted credential to read");

  // -- (2) a tenant whose connection exists but is revoked: the dead
  // connection's secret must never surface -- same declared not_connected
  // outcome as a tenant that never connected at all, never an exception and
  // never a shape that would let a caller tell the two cases apart --
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_connect_google_calendar_service(
    '019f0000-0000-7000-8000-0000000a6600','${fixture.tenantDelta}','${fixture.actorDelta}',
    '${sqlLiteral("revoked-credential-read@example.test")}','${sqlLiteral("primary")}','UTC',
    '${sqlLiteral("1//harness-refresh-token-delta-credential-read")}'
  );`)), "connect fixture for the revoked-connection credential-read scenario");
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_disconnect_google_calendar_service('${fixture.tenantDelta}','${fixture.actorDelta}');`)),
  "disconnect fixture for the revoked-connection credential-read scenario");
  assert.equal(queryScalar(databaseUrl, `SELECT status FROM public.portal_business_action_calendar_connections WHERE tenant_id='${fixture.tenantDelta}';`), "revoked",
    "sanity check on the fixture itself: the connection row must really be revoked, not merely absent");
  assert.equal(readToken(fixture.tenantDelta).outcome, "not_connected",
    "a revoked connection's secret is never exposed, even though its row still exists");

  // -- (3) a tenant with a live connection: the RPC must return exactly the
  // raw value portal_connect_google_calendar_service wrote, proving the
  // write -> Vault -> decrypted-read roundtrip, not merely that some string
  // comes back --
  const liveRefreshToken = "1//harness-refresh-token-gamma-credential-read";
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_connect_google_calendar_service(
    '019f0000-0000-7000-8000-0000000a6601','${fixture.tenantGamma}','${fixture.actorGamma}',
    '${sqlLiteral("live-credential-read@example.test")}','${sqlLiteral("primary")}','UTC','${sqlLiteral(liveRefreshToken)}'
  );`)), "connect fixture for the live-connection credential-read roundtrip");
  const found = readToken(fixture.tenantGamma);
  assert.equal(found.outcome, "found");
  assert.equal(found.refreshToken, liveRefreshToken,
    "the RPC returns exactly the raw refresh token portal_connect_google_calendar_service wrote, proving the write -> Vault -> decrypted read roundtrip");

  // -- (4) least privilege: only service_role may ever call this RPC --
  const signature = "public.portal_google_calendar_decrypted_refresh_token_service(app.uuid_v7)";
  assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('service_role', '${signature}', 'EXECUTE');`), "t", "service_role grant");
  assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('authenticated', '${signature}', 'EXECUTE');`), "f", "authenticated revoke");
  assert.equal(queryScalar(databaseUrl, `SELECT has_function_privilege('anon', '${signature}', 'EXECUTE');`), "f", "anon revoke");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userGamma,
    `SELECT public.portal_google_calendar_decrypted_refresh_token_service('${fixture.tenantGamma}');`)),
  "an authenticated caller cannot invoke the decrypted-refresh-token RPC directly, not even for its own tenant");
}


// ADR-041 "Resolver sessão, presenter e geração de uma chamada já viva sem
// recriar o acoplamento que ADR-039 já proíbe" (migration 0054). Builds the
// exact durable trail a live call leaves behind -- portal_admit_runtime_channel_service
// (0043) for the session/binding, portal_consume_runtime_channel_grant_service
// for the provider dispatch fence, portal_begin_provider_effect_service /
// portal_mark_provider_effect_in_flight_service / portal_commit_provider_effect_service
// (0040) for the reservation, portal_bind_runtime_provider_channel_service
// (0043) for the receipt that ties the reservation to the binding -- then
// resolves it back purely by (tenantId, agentId, idempotencyKey), never by
// calling any admission RPC a second time.
function assertBusinessActionLiveCallContext(databaseUrl) {
  // An isolated tenant/agent/subscription fixture, not fixture.tenantAlpha:
  // by this point in the suite tenantAlpha has already accumulated 'tavus'
  // reservations from many earlier phases, and portal_begin_provider_effect_service's
  // own tavus_no_delivery_period budget (cap 3, 0040) has no notion of "this
  // is just a harness fixture" -- reusing tenantAlpha here intermittently
  // returns 'capped' depending on suite ordering, not the 'reserved' outcome
  // this test needs to set up its fixture. A dedicated tenant with an
  // 'active' subscription (never 'trialing', so the separate monthly-trial
  // cap never applies) keeps this test's cap budget entirely its own.
  const harnessUserId = "10000000-0000-4000-8000-00000000c001";
  const tenantId = "019f0000-0000-7000-8000-00000000c000";
  const agentId = "019f0000-0000-7000-8000-00000000c002";
  const actorId = "019f0000-0000-7000-8000-00000000c003";
  const mismatchAgentId = "019f0000-0000-7000-8000-00000000c004";
  const subscriptionId = "019f0000-0000-7000-8000-00000000c005";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email) VALUES ('${harnessUserId}','live-call-context-harness@example.test');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${tenantId}','live-call-context-harness','Live Call Context Harness','active','local','pt','America/Sao_Paulo');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${tenantId}','${agentId}','Live Call Context Harness Agent','sales','active','default');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role) VALUES ('${harnessUserId}','${tenantId}','${actorId}','tenant_admin');
    INSERT INTO public.tenant_subscriptions(id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
      VALUES ('${subscriptionId}','${tenantId}','cus_LiveCallContext','sub_LiveCallContext','piloto','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
  `), "isolated live call context harness tenant");

  const bindingId = "019f0000-0000-7000-8000-000000009601";
  const sessionId = "019f0000-0000-7000-8000-000000009602";
  const presenterId = "019f0000-0000-7000-8000-000000009603";
  const disclosureId = "019f0000-0000-7000-8000-000000009604";
  const consentId = "019f0000-0000-7000-8000-000000009605";
  const commandFingerprint = "7".repeat(64);
  const evidenceHash = "8".repeat(64);
  const disclosureHash = "9".repeat(64);
  const essential = JSON.stringify({
    id: consentId,
    subjectRef: "live-call-context-operator",
    jurisdiction: "BR",
    evidenceHash,
    method: "click",
  });

  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_admit_runtime_channel_service(
      '${bindingId}','${tenantId}','${actorId}','${agentId}',
      '${sessionId}','${presenterId}','tavus_video',array['scene_presentation'],'${commandFingerprint}',0,
      '${disclosureId}','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(essential)}'::jsonb,'[]'::jsonb
    );
  `)), "live call context runtime admission");

  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_consume_runtime_channel_grant_service('${bindingId}','${commandFingerprint}','tavus');`)).outcome, "acquired",
  "live call context tavus dispatch fence");

  const idempotencyKey = "live-call-context-alpha";
  const reservationId = "019f0000-0000-7000-8000-000000009607";
  const costEventId = "019f0000-0000-7000-8000-000000009608";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(tenantId, agentId, idempotencyKey, reservationId, costEventId, "tavus"))).outcome, "reserved",
  "live call context provider reservation");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','live-call-context-actual','https://tavus.daily.co/live-call-context');`)).committed, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-000000009606','${bindingId}','${reservationId}','tavus','live-call-context-actual','https://tavus.daily.co/live-call-context');`)), "t",
  "live call context provider channel receipt");

  const call = (tenant, agent, key) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_business_action_call_context_service('${tenant}','${agent}','${sqlLiteral(key)}');`));

  const found = call(tenantId, agentId, idempotencyKey);
  assert.equal(found.outcome, "found");
  assert.equal(found.sessionId, sessionId);
  assert.equal(found.presenterId, presenterId, "presenter matches the admission-time presenter before any handoff");
  assert.equal(found.generation, 0);

  // -- handoff: sessions.active_presenter_id moves to a new presenter; the
  // binding's own presenter_id column is never touched. A second read must
  // reflect the new floor, proving the RPC reads sessions fresh instead of
  // the stale value captured on the binding at admission time --
  const handoffPresenterId = "019f0000-0000-7000-8000-000000009609";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.session_participants (tenant_id,id,session_id,participant_type,display_name,joined_at)
    VALUES ('${tenantId}','${handoffPresenterId}','${sessionId}','human_presenter','Live Call Context Handoff Presenter',now());
    UPDATE public.sessions SET active_presenter_id='${handoffPresenterId}', updated_at=now() WHERE tenant_id='${tenantId}' AND id='${sessionId}';
  `), "live call context handoff presenter swap");
  const foundAfterHandoff = call(tenantId, agentId, idempotencyKey);
  assert.equal(foundAfterHandoff.outcome, "found");
  assert.equal(foundAfterHandoff.presenterId, handoffPresenterId,
    "presenterId is read fresh from sessions.active_presenter_id, never the static presenter_id captured on the binding at admission time");
  assert.notEqual(
    queryScalar(databaseUrl, `SELECT presenter_id::text FROM public.portal_runtime_channel_bindings WHERE tenant_id='${tenantId}' AND id='${bindingId}';`),
    handoffPresenterId,
    "the binding's own presenter_id column is never mutated by handoff, confirming the RPC does not read it",
  );

  // -- agentId mismatch collapses into the same not_found outcome as a
  // missing reservation/binding/session: no message or shape difference --
  assert.equal(call(tenantId, mismatchAgentId, idempotencyKey).outcome, "not_found", "agentId mismatch never reveals that the reservation/binding exist");

  // -- unknown idempotencyKey --
  assert.equal(call(tenantId, agentId, "live-call-context-unknown-key").outcome, "not_found", "unknown idempotencyKey collapses into not_found");

  // -- cross-tenant lookup never finds another tenant's reservation --
  assert.equal(call(fixture.tenantBeta, agentId, idempotencyKey).outcome, "not_found", "cross-tenant lookup never finds another tenant's reservation");

  // -- terminal session: a tool call arriving after the session already
  // ended/failed gets a declared outcome, never treated as a live call --
  const terminalBindingId = "019f0000-0000-7000-8000-000000009610";
  const terminalSessionId = "019f0000-0000-7000-8000-000000009611";
  const terminalPresenterId = "019f0000-0000-7000-8000-000000009612";
  const terminalDisclosureId = "019f0000-0000-7000-8000-000000009613";
  const terminalConsentId = "019f0000-0000-7000-8000-000000009614";
  const terminalFingerprint = "1".repeat(64);
  const terminalEssential = JSON.stringify({
    id: terminalConsentId,
    subjectRef: "live-call-context-terminal-operator",
    jurisdiction: "BR",
    evidenceHash,
    method: "click",
  });
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_admit_runtime_channel_service(
      '${terminalBindingId}','${tenantId}','${actorId}','${agentId}',
      '${terminalSessionId}','${terminalPresenterId}','tavus_video',array['scene_presentation'],'${terminalFingerprint}',0,
      '${terminalDisclosureId}','runtime-v1','${disclosureHash}','visual','pt-BR','${sqlLiteral(terminalEssential)}'::jsonb,'[]'::jsonb
    );
  `)), "live call context terminal-session runtime admission");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_consume_runtime_channel_grant_service('${terminalBindingId}','${terminalFingerprint}','tavus');`)).outcome, "acquired");
  const terminalIdempotencyKey = "live-call-context-terminal";
  const terminalReservationId = "019f0000-0000-7000-8000-000000009616";
  const terminalCostEventId = "019f0000-0000-7000-8000-000000009617";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(tenantId, agentId, terminalIdempotencyKey, terminalReservationId, terminalCostEventId, "tavus"))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${terminalReservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${terminalReservationId}','live-call-context-terminal-actual','https://tavus.daily.co/live-call-context-terminal');`)).committed, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-000000009615','${terminalBindingId}','${terminalReservationId}','tavus','live-call-context-terminal-actual','https://tavus.daily.co/live-call-context-terminal');`)), "t");

  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.sessions SET status='completed', ended_at=now(), updated_at=now() WHERE tenant_id='${tenantId}' AND id='${terminalSessionId}';`),
  "live call context terminal session status transition to completed");
  assert.equal(call(tenantId, agentId, terminalIdempotencyKey).outcome, "session_terminal", "a completed session is a declared outcome, never treated as a live call");

  // sessions' own status enum (database/migrations/0003_interaction_and_actions.sql)
  // has two terminal values, 'completed' and 'failed' -- prove both collapse
  // into the same outcome, not just the first one tried.
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.sessions SET status='failed', updated_at=now() WHERE tenant_id='${tenantId}' AND id='${terminalSessionId}';`),
  "live call context terminal session status transition to failed");
  assert.equal(call(tenantId, agentId, terminalIdempotencyKey).outcome, "session_terminal", "a failed session is also a declared session_terminal outcome");

  // -- least privilege: never executable by authenticated/anon. Explicit
  // here in addition to assertLeastPrivilege's catalog-wide sweep, because
  // the task gate calls this out by name --
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_business_action_call_context_service('${tenantId}','${agentId}','${idempotencyKey}');`)),
  "authenticated callers cannot resolve live call context directly");
  assertFailed(runSql(databaseUrl, asRoleSql("anon", null,
    `SELECT public.portal_business_action_call_context_service('${tenantId}','${agentId}','${idempotencyKey}');`)),
  "anon callers cannot resolve live call context directly");
}


async function assertPortalTextPreviewAdmission(databaseUrl) {
  const essentialProfileFingerprint = "sha256:5f07f0bb93393c7fcd4412516db48f30fb3095fb31e9352cd2cf849b260a5173";
  const persistedProfileFingerprint = "sha256:5062dd979ac79778052389f27069a16dfa8f33fb175d38181774415b1ff585b8";
  const providerFingerprint = "sha256:70e60ec32d8a29d0f6264a0545e2ea1d215d02fe164d90dadaa63e99e59472de";
  const policyFingerprint = `sha256:${"a".repeat(64)}`;
  const policyId = "019f0000-0000-7000-8000-000000009480";
  const replacementPolicyFingerprint = `sha256:${"b".repeat(64)}`;
  const replacementPolicyId = "019f0000-0000-7000-8000-000000009481";
  const identityHash = "5".repeat(64);
  const dataUseHash = "6".repeat(64);
  const defaultIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009500",
    session: "019f0000-0000-7000-8000-000000009501",
    presenter: "019f0000-0000-7000-8000-000000009502",
    identity: "019f0000-0000-7000-8000-000000009503",
    dataUse: "019f0000-0000-7000-8000-000000009504",
    essential: "019f0000-0000-7000-8000-000000009505",
  });
  const reservedId = (baseId, slot) => `${(0x0200 + slot).toString(16).padStart(4, "0")}${baseId.slice(4)}`;
  const admissionCallExpression = ({
    ids,
    userId = fixture.userAlpha,
    agentId = fixture.agentAlpha,
    clientHash = "1".repeat(64),
    profileId = "openrouter_portal_text_essential_v1",
    commandFingerprint = "2".repeat(64),
    transcriptConsent = null,
    transcript = null,
    persistent = false,
    expectExisting = false,
    correlationId = ids.admission,
    profileFingerprint = persistent ? persistedProfileFingerprint : essentialProfileFingerprint,
  }, historical = false) => {
    const reserved = Array.from({ length: 12 }, (_, slot) => reservedId(ids.admission, slot));
    return `public.${historical ? "portal_admit_text_preview_service" : "portal_admit_text_preview_authenticated"}(
      '${ids.admission}',${historical ? `'${userId}',` : ""}'${agentId}','${ids.session}','${ids.presenter}',
      '${clientHash}','${profileId}','1.0.0','${profileFingerprint}','${providerFingerprint}',
      '${commandFingerprint}','${ids.identity}','portal-text-preview-v1','${identityHash}',
      '${ids.dataUse}','portal-text-preview-v1','${dataUseHash}','${ids.essential}',
      ${transcriptConsent === null ? "null" : `'${transcriptConsent}'`},
      ${transcript === null ? "null" : `'${transcript}'`},${persistent},${expectExisting},
      '0123456789abcdef0123456789abcdef','${correlationId}',
      '${reserved[0]}','${reserved[1]}','${reserved[2]}','${reserved[3]}',
      '${reserved[4]}','${reserved[5]}','${reserved[6]}','${reserved[7]}',
      '${reserved[8]}','${reserved[9]}','${reserved[10]}','${reserved[11]}'
    )`;
  };
  const ownerJwtAdmissionSql = (input, historical = false) => `
    WITH jwt_authority AS MATERIALIZED (
      SELECT set_config('request.jwt.claim.sub','${input.userId ?? fixture.userAlpha}',true)
    )
    SELECT ${admissionCallExpression(input, historical)} FROM jwt_authority;
  `;
  const admissionSql = (input) => ownerJwtAdmissionSql(input);
  const historicalAdmissionSql = (input) => ownerJwtAdmissionSql(input, true);
  const admit = (input) => queryJson(databaseUrl, admissionSql(input));
  const admitHistorical = (input) => queryJson(databaseUrl, historicalAdmissionSql(input));
  const provisionPolicy = (tenantId, id = policyId) => queryJson(databaseUrl,
    asRoleSql("service_role", null, `SELECT public.portal_provision_text_preview_privacy_policy_service(
      '${id}','${tenantId}','US-FL','1.0.0','${policyFingerprint}',
      clock_timestamp()-interval '1 minute',clock_timestamp()+interval '30 days'
    );`));

  const admissionsBeforeMissingPolicy = queryScalar(databaseUrl,
    "SELECT count(*) FROM public.portal_text_preview_admissions;");
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: defaultIds,
    userId: fixture.userBeta,
    agentId: fixture.agentBeta,
  })),
    "admission fails closed before a server-owned legal policy exists", /active text preview privacy policy required/);
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.portal_text_preview_admissions;"),
    admissionsBeforeMissingPolicy, "failed admission does not disturb retained v57 evidence");
  assert.deepEqual(provisionPolicy(fixture.tenantAlpha), { outcome: "provisioned", policyId });
  assert.equal(queryScalar(databaseUrl,
    `SELECT jurisdiction FROM public.portal_text_preview_privacy_policies WHERE tenant_id='${fixture.tenantAlpha}' AND id='${policyId}';`), "US-FL");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_provision_text_preview_privacy_policy_service(
      '${policyId}','${fixture.tenantAlpha}','US-FL','1.0.0','${policyFingerprint}',now(),now()+interval '1 day'
    );
  `)), "authenticated callers cannot provision legal policy");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT ${admissionCallExpression({ ids: defaultIds })};`)),
  "service_role cannot invoke the authenticated admission boundary", /permission denied for function portal_admit_text_preview_authenticated/);
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT ${admissionCallExpression({ ids: defaultIds })};`)),
  "authenticated cannot invoke the owner-only admission boundary", /permission denied for function portal_admit_text_preview_authenticated/);
  assertFailed(runSql(databaseUrl, asRoleSql("anon", null,
    `SELECT ${admissionCallExpression({ ids: defaultIds })};`)),
  "anon cannot invoke the owner-only admission boundary", /permission denied for function portal_admit_text_preview_authenticated/);
  assertFailed(runSql(databaseUrl,
    `SELECT ${admissionCallExpression({ ids: defaultIds })};`),
  "owner invocation still requires a transaction-local auth.uid", /authentication required/);

  const closedPersistenceIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-0000000094d0",
    session: "019f0000-0000-7000-8000-0000000094d1",
    presenter: "019f0000-0000-7000-8000-0000000094d2",
    identity: "019f0000-0000-7000-8000-0000000094d3",
    dataUse: "019f0000-0000-7000-8000-0000000094d4",
    essential: "019f0000-0000-7000-8000-0000000094d5",
  });
  const closedPersistenceBefore = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'sessions',(SELECT count(*) FROM public.sessions),
      'disclosures',(SELECT count(*) FROM public.disclosure_records),
      'consents',(SELECT count(*) FROM public.consent_evidence),
      'transcripts',(SELECT count(*) FROM public.conversation_transcripts),
      'admissions',(SELECT count(*) FROM public.portal_text_preview_admissions),
      'outbox',(SELECT count(*) FROM public.events_outbox)
    );
  `);
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: closedPersistenceIds,
    clientHash: "4".repeat(64),
    profileId: "openrouter_portal_text_persisted_v1",
    profileFingerprint: persistedProfileFingerprint,
    transcriptConsent: "019f0000-0000-7000-8000-0000000094d6",
    transcript: "019f0000-0000-7000-8000-0000000094d7",
    persistent: true,
  })), "M6-02 hard-closes persisted admission before the historical primitive",
  /persistent text preview admission remains closed until M6-04/);
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'sessions',(SELECT count(*) FROM public.sessions),
      'disclosures',(SELECT count(*) FROM public.disclosure_records),
      'consents',(SELECT count(*) FROM public.consent_evidence),
      'transcripts',(SELECT count(*) FROM public.conversation_transcripts),
      'admissions',(SELECT count(*) FROM public.portal_text_preview_admissions),
      'outbox',(SELECT count(*) FROM public.events_outbox)
    );
  `), closedPersistenceBefore, "closed persisted admission performs zero writes");

  const rowsBeforeDefault = queryScalar(databaseUrl, "SELECT count(*) FROM public.conversation_transcripts;");
  const defaultAdmission = admit({ ids: defaultIds });
  assert.equal(defaultAdmission.status, "issued");
  assert.equal(defaultAdmission.ttl_seconds, 3600);
  assert.equal(defaultAdmission.persistent_transcript, false);
  assert.equal(defaultAdmission.tenant_id, fixture.tenantAlpha);
  assert.equal(defaultAdmission.actor_id, fixture.actorAlpha);
  assert.equal(defaultAdmission.agent_id, fixture.agentAlpha);
  assert.equal(defaultAdmission.admission_id, defaultIds.admission);
  assert.equal(defaultAdmission.privacy_policy_id, policyId);
  assert.equal(defaultAdmission.jurisdiction, "US-FL");
  assert.equal(defaultAdmission.privacy_policy_version, "1.0.0");
  assert.equal(defaultAdmission.privacy_policy_fingerprint, policyFingerprint);
  assert.equal(defaultAdmission.transcript_id, null);
  assert.equal(defaultAdmission.transcript_consent_id, null);
  assert.equal(queryScalar(databaseUrl,
    `SELECT status||':'||state_version::text||':'||disclosure_status||':'||consent_status
     FROM public.sessions WHERE tenant_id='${fixture.tenantAlpha}' AND id='${defaultIds.session}';`),
  "active:5:acknowledged:granted", "admission projection reaches the same canonical aggregate version");
  const admissionEvents = queryJson(databaseUrl, `
    SELECT jsonb_agg(event_document ORDER BY aggregate_version)
    FROM public.events_outbox
    WHERE tenant_id='${fixture.tenantAlpha}'
      AND aggregate_type='interaction_session'
      AND aggregate_id='${defaultIds.session}';
  `);
  const canonicalEnvelopeKeys = [
    "aggregate_id", "aggregate_type", "aggregate_version", "causation_id",
    "correlation_id", "data_classification", "event_id", "event_type",
    "event_version", "occurred_at", "payload_json", "producer",
    "schema_version", "session_id", "tenant_id", "trace_id",
  ];
  assert.deepEqual(admissionEvents.map((event) => event.event_type), [
    "session.created", "session.prepared", "disclosure.delivered",
    "consent.recorded", "session.activated",
  ]);
  assert.deepEqual(admissionEvents.map((event) => event.aggregate_version), [1, 2, 3, 4, 5]);
  assert.deepEqual(admissionEvents.map((event) => parseCanonicalOutboxInteractionEvent(event).event_type), [
    "session.created", "session.prepared", "disclosure.delivered",
    "consent.recorded", "session.activated",
  ], "the compiled domain consumer parses every admission event emitted by PostgreSQL");
  for (const [index, event] of admissionEvents.entries()) {
    assert.deepEqual(Object.keys(event).sort(), canonicalEnvelopeKeys);
    assert.equal(event.schema_version, "2.0.0");
    assert.equal(event.aggregate_type, "interaction_session");
    assert.equal(event.aggregate_id, defaultIds.session);
    assert.equal(event.session_id, defaultIds.session);
    assert.equal(event.tenant_id, fixture.tenantAlpha);
    assert.equal(event.producer, "portal.text_preview");
    assert.equal(event.data_classification, "internal");
    assert.equal(event.correlation_id, defaultIds.admission);
    assert.equal(typeof event.payload_json, "string");
    assert.doesNotThrow(() => JSON.parse(event.payload_json));
    assert.equal(event.causation_id, index === 0 ? null : admissionEvents[index - 1].event_id);
  }
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.events_outbox
    WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id='${defaultIds.session}'
      AND (id=event_id OR status<>'pending' OR attempts<>0 OR published_at is not null);
  `), "0", "outbox row IDs differ from event IDs and remain pending for the relay");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.session_timeline WHERE tenant_id='${fixture.tenantAlpha}' AND session_id='${defaultIds.session}';`),
  "0", "the preview writer never bypasses the relay into session_timeline");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.conversation_transcripts;"), rowsBeforeDefault,
    "default-off admission creates no transcript row");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.consent_evidence WHERE tenant_id='${fixture.tenantAlpha}' AND session_id='${defaultIds.session}' AND consent_type='persistent_transcription';`), "0",
  "default-off admission creates no optional transcript authority");
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: {
      admission: "019f0000-0000-7000-8000-000000009506",
      session: "019f0000-0000-7000-8000-000000009507",
      presenter: "019f0000-0000-7000-8000-000000009508",
      identity: "019f0000-0000-7000-8000-000000009509",
      dataUse: "019f0000-0000-7000-8000-00000000950a",
      essential: "019f0000-0000-7000-8000-00000000950b",
    },
    clientHash: "a".repeat(64),
    correlationId: "019f0000-0000-7000-8000-00000000950c",
  })), "admission rejects correlation IDs that are not the admission ID", /invalid text preview admission/);
  for (const [field, value, constraint] of [
    ["profile_version", "9.9.9", "portal_text_preview_admissions_profile_version_chk"],
    ["profile_fingerprint", `sha256:${"f".repeat(64)}`, "portal_text_preview_admissions_persistence_chk"],
    ["provider_configuration_fingerprint", `sha256:${"e".repeat(64)}`, "portal_text_preview_admissions_provider_configuration_chk"],
  ]) {
    assertFailed(runSql(databaseUrl, `
      INSERT INTO public.portal_text_preview_admissions
      SELECT (jsonb_populate_record(a,'${sqlLiteral(JSON.stringify({ [field]: value }))}'::jsonb)).*
      FROM public.portal_text_preview_admissions a
      WHERE a.tenant_id='${fixture.tenantAlpha}' AND a.id='${defaultIds.admission}';
    `), `direct insert cannot drift ${field}`, new RegExp(constraint));
  }

  const concurrentIds = [
    {
      admission: "019f0000-0000-7000-8000-000000009516",
      session: "019f0000-0000-7000-8000-000000009517",
      presenter: "019f0000-0000-7000-8000-000000009518",
      identity: "019f0000-0000-7000-8000-000000009519",
      dataUse: "019f0000-0000-7000-8000-00000000951a",
      essential: "019f0000-0000-7000-8000-00000000951b",
    },
    {
      admission: "019f0000-0000-7000-8000-00000000951c",
      session: "019f0000-0000-7000-8000-00000000951d",
      presenter: "019f0000-0000-7000-8000-00000000951e",
      identity: "019f0000-0000-7000-8000-00000000951f",
      dataUse: "019f0000-0000-7000-8000-000000009520",
      essential: "019f0000-0000-7000-8000-000000009521",
    },
  ];
  const concurrentAdmissions = await runConcurrentSqlBehindBarrier(databaseUrl,
    concurrentIds.map((ids, index) => ({
      lockId: 49_160 + index,
      sql: admissionSql({ ids, clientHash: "c".repeat(64) }),
    })),
    "text-preview-natural-admission-race");
  for (const result of concurrentAdmissions) assertSucceeded(result, "concurrent natural admission");
  const storedConcurrentAdmissionId = queryScalar(databaseUrl,
    `SELECT id FROM public.portal_text_preview_admissions WHERE tenant_id='${fixture.tenantAlpha}' AND client_session_ref_hash='${"c".repeat(64)}';`);
  assert.deepEqual(
    concurrentAdmissions.map((result) => parseLastJson(result.stdout).admission_id),
    [storedConcurrentAdmissionId, storedConcurrentAdmissionId],
    "both concurrent admission receipts resolve to the one durable admission",
  );
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_admissions WHERE tenant_id='${fixture.tenantAlpha}' AND client_session_ref_hash='${"c".repeat(64)}';`), "1",
  "concurrent natural admission creates one durable row");

  const expectedOnlyIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009522",
    session: "019f0000-0000-7000-8000-000000009523",
    presenter: "019f0000-0000-7000-8000-000000009524",
    identity: "019f0000-0000-7000-8000-000000009525",
    dataUse: "019f0000-0000-7000-8000-000000009526",
    essential: "019f0000-0000-7000-8000-000000009527",
  });
  const expectedOnlyCounts = queryRows(databaseUrl, `
    SELECT count(*) FROM public.sessions;
    SELECT count(*) FROM public.disclosure_records;
    SELECT count(*) FROM public.consent_evidence;
    SELECT count(*) FROM public.portal_text_preview_admissions;
  `);
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: expectedOnlyIds,
    clientHash: "3".repeat(64),
    expectExisting: true,
  })), "expect-existing miss fails before any durable insert", /admission expected but not found/);
  assert.deepEqual(queryRows(databaseUrl, `
    SELECT count(*) FROM public.sessions;
    SELECT count(*) FROM public.disclosure_records;
    SELECT count(*) FROM public.consent_evidence;
    SELECT count(*) FROM public.portal_text_preview_admissions;
  `), expectedOnlyCounts, "expect-existing miss has zero inserts across the admission boundary");

  const replay = admit({
    ids: {
      admission: "019f0000-0000-7000-8000-000000009510",
      session: "019f0000-0000-7000-8000-000000009511",
      presenter: "019f0000-0000-7000-8000-000000009512",
      identity: "019f0000-0000-7000-8000-000000009513",
      dataUse: "019f0000-0000-7000-8000-000000009514",
      essential: "019f0000-0000-7000-8000-000000009515",
    },
  });
  assert.equal(replay.admission_id, defaultIds.admission, "natural replay keeps the original server resources");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_admissions WHERE tenant_id='${fixture.tenantAlpha}' AND client_session_ref_hash='${"1".repeat(64)}';`), "1");

  assertFailed(runSql(databaseUrl, admissionSql({
    ids: {
      admission: "019f0000-0000-7000-8000-000000009520",
      session: "019f0000-0000-7000-8000-000000009521",
      presenter: "019f0000-0000-7000-8000-000000009522",
      identity: "019f0000-0000-7000-8000-000000009523",
      dataUse: "019f0000-0000-7000-8000-000000009524",
      essential: "019f0000-0000-7000-8000-000000009525",
    },
    profileId: "openrouter_portal_text_persisted_v1",
    transcriptConsent: "019f0000-0000-7000-8000-000000009526",
    transcript: "019f0000-0000-7000-8000-000000009527",
    persistent: true,
    profileFingerprint: persistedProfileFingerprint,
  })), "semantic admission replay conflict is rejected");
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: {
      admission: "019f0000-0000-7000-8000-000000009530",
      session: "019f0000-0000-7000-8000-000000009531",
      presenter: "019f0000-0000-7000-8000-000000009532",
      identity: "019f0000-0000-7000-8000-000000009533",
      dataUse: "019f0000-0000-7000-8000-000000009534",
      essential: "019f0000-0000-7000-8000-000000009535",
    },
    agentId: fixture.agentBeta,
    clientHash: "7".repeat(64),
  })), "user cannot admit an agent from another tenant");
  assert.equal(queryScalar(databaseUrl,
    "SELECT count(*) FROM public.portal_text_preview_admissions WHERE id='019f0000-0000-7000-8000-000000009530';"), "0",
  "cross-tenant denial writes no admission");
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: {
      admission: "019f0000-0000-7000-8000-000000009536",
      session: "019f0000-0000-7000-8000-000000009537",
      presenter: "019f0000-0000-7000-8000-000000009538",
      identity: "019f0000-0000-7000-8000-000000009539",
      dataUse: "019f0000-0000-7000-8000-00000000953a",
      essential: "019f0000-0000-7000-8000-00000000953b",
    },
    userId: fixture.userBeta,
    agentId: fixture.agentBeta,
    clientHash: "f".repeat(64),
  })), "a tenant without a legal policy cannot be admitted", /active text preview privacy policy required/);
  const betaPolicyId = "019f0000-0000-7000-8000-000000009482";
  const betaIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009580",
    session: "019f0000-0000-7000-8000-000000009581",
    presenter: "019f0000-0000-7000-8000-000000009582",
    identity: "019f0000-0000-7000-8000-000000009583",
    dataUse: "019f0000-0000-7000-8000-000000009584",
    essential: "019f0000-0000-7000-8000-000000009585",
  });
  assert.deepEqual(provisionPolicy(fixture.tenantBeta, betaPolicyId),
    { outcome: "provisioned", policyId: betaPolicyId });
  assert.equal(admit({
    ids: betaIds,
    userId: fixture.userBeta,
    agentId: fixture.agentBeta,
    clientHash: "f".repeat(64),
  }).tenant_id, fixture.tenantBeta);
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_admit_text_preview_service(
      '${defaultIds.admission}','${fixture.userAlpha}','${fixture.agentAlpha}','${defaultIds.session}','${defaultIds.presenter}',
      '${"1".repeat(64)}','openrouter_portal_text_essential_v1','1.0.0','${essentialProfileFingerprint}','${providerFingerprint}',
      '${"2".repeat(64)}','${defaultIds.identity}','portal-text-preview-v1','${identityHash}',
      '${defaultIds.dataUse}','portal-text-preview-v1','${dataUseHash}','${defaultIds.essential}',null,null,false,true,
      '0123456789abcdef0123456789abcdef','${defaultIds.admission}',
      ${Array.from({ length: 12 }, (_, slot) => `'${reservedId(defaultIds.admission, slot)}'`).join(",")}
    );
  `)), "authenticated callers cannot invoke the service admission boundary");

  const grants = new Map();
  const attemptForClaim = (claimId) => `019e${claimId.slice(4)}`;
  const acquireSql = (claimId, admissionId, commandRefHash, commandFingerprint, generation) => {
    const attemptId = attemptForClaim(claimId);
    const outcomeEventId = `0400${claimId.slice(4)}`;
    const outcomeOutboxId = `0401${claimId.slice(4)}`;
    grants.set(claimId, Object.freeze({
      admissionId, attemptId, commandFingerprint, generation, outcomeEventId, outcomeOutboxId,
    }));
    return asRoleSql("service_role", null, `SELECT public.portal_acquire_text_preview_turn_service(
      '${claimId}','${attemptId}','${admissionId}','${commandRefHash}','${commandFingerprint}',${generation},
      '${outcomeEventId}','${outcomeOutboxId}'
    );`);
  };
  const acquire = (claimId, admissionId, commandRefHash, commandFingerprint, generation) => queryJson(databaseUrl,
    acquireSql(claimId, admissionId, commandRefHash, commandFingerprint, generation));
  const complete = (admissionId, claimId, userTurn, assistantTurn, persistContent = false, options = {}) => {
    const grant = grants.get(claimId);
    assert.ok(grant, `missing test grant for ${claimId}`);
    assert.equal(grant.admissionId, admissionId);
    const completionFingerprint = options.completionFingerprint ?? `hmac-sha256:${"c".repeat(64)}`;
    const providerRequestId = Object.hasOwn(options, "providerRequestId") ? options.providerRequestId : null;
    return queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_complete_text_preview_turn_service(
        '${admissionId}','${claimId}','${grant.attemptId}',${grant.generation},'${grant.commandFingerprint}',
        '${completionFingerprint}',${providerRequestId === null ? "null" : `'${sqlLiteral(providerRequestId)}'`},
        ${persistContent ? `'${sqlLiteral(userTurn)}'` : "null"},
        ${persistContent ? `'${sqlLiteral(assistantTurn)}'` : "null"}
      );`));
  };
  const fail = (claimId, reason, providerRequestId = null, options = {}) => {
    const grant = grants.get(claimId);
    assert.ok(grant, `missing test grant for ${claimId}`);
    const admissionId = options.admissionId ?? grant.admissionId;
    const attemptId = options.attemptId ?? grant.attemptId;
    return queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_fail_text_preview_turn_service(
        '${admissionId}','${claimId}','${attemptId}',${grant.generation},'${grant.commandFingerprint}','${reason}',
        ${providerRequestId === null ? "null" : `'${sqlLiteral(providerRequestId)}'`}
      );`));
  };
  const reconcileProviderResponse = (claimId, providerRequestId, options = {}) => {
    const grant = grants.get(claimId);
    assert.ok(grant, `missing test grant for ${claimId}`);
    const admissionId = options.admissionId ?? grant.admissionId;
    const attemptId = options.attemptId ?? grant.attemptId;
    const generation = options.generation ?? grant.generation;
    return queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_reconcile_text_preview_provider_response_service(
        '${admissionId}','${claimId}','${attemptId}',${generation},'${grant.commandFingerprint}',
        '${sqlLiteral(providerRequestId)}'
      );`));
  };
  const reservationsByEgress = new Map();
  const reserveForEgress = (egressId, claimId, kind, options = {}) => {
    const grant = grants.get(claimId);
    assert.ok(grant, `missing test grant for ${claimId}`);
    const reservationId = `0500${egressId.slice(4)}`;
    const costEventId = `0501${egressId.slice(4)}`;
    const operation = kind === "embedding" ? "knowledge_query_embedding" : "chat_generation";
    const maxInput = kind === "embedding" ? 1000 : 20000;
    const maxOutput = kind === "embedding" ? 0 : 512;
    const maxCost = kind === "embedding" ? "0.001" : "0.05";
    const reserved = queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_begin_ai_usage_reservation_service(
        '${reservationId}','${costEventId}','${options.tenantId ?? fixture.tenantAlpha}',
        '${options.agentId ?? fixture.agentAlpha}',null,
        'portal-text:${egressId}','${operation}',${maxInput},${maxOutput},${maxCost}
      );`));
    assert.ok(["reserved", "replayed"].includes(reserved.outcome),
      `AI reservation failed for ${egressId}: ${JSON.stringify(reserved)}`);
    reservationsByEgress.set(egressId, reservationId);
    return reservationId;
  };
  const releaseEgressReservation = (egressId) => {
    const reservationId = reservationsByEgress.get(egressId);
    assert.ok(reservationId, `missing AI reservation for ${egressId}`);
    assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_release_ai_usage_service('${reservationId}','not_dispatched');`)), "t");
  };
  const authorizeEgress = (egressId, claimId, kind, options = {}) => {
    const grant = grants.get(claimId);
    assert.ok(grant, `missing test grant for ${claimId}`);
    const admissionId = options.admissionId ?? grant.admissionId;
    const attemptId = options.attemptId ?? grant.attemptId;
    const generation = options.generation ?? grant.generation;
    const reservationId = options.reservationId ?? reserveForEgress(egressId, claimId, kind, options);
    return queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_authorize_text_preview_egress_service(
        '${egressId}','${admissionId}','${claimId}','${attemptId}',${generation},'${kind}','${reservationId}'
      );`));
  };
  const cappedClaim = "019f0000-0000-7000-8000-00000000953f";
  const cappedAttempt = attemptForClaim(cappedClaim);
  const cappedBefore = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'claims',(SELECT count(*) FROM public.portal_text_preview_turn_claims),
      'reservations',(SELECT count(*) FROM public.ai_usage_reservations),
      'egress',(SELECT count(*) FROM public.portal_text_preview_egress_authorizations),
      'outbox',(SELECT count(*) FROM public.events_outbox)
    );
  `);
  assert.equal(acquire(cappedClaim, defaultIds.admission,
    "a".repeat(63) + "0", "b".repeat(63) + "0", 10).outcome, "conflict",
  "zero-indexed generation 10 is the blocked eleventh exchange");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_authorize_text_preview_egress_service(
      '019f0000-0000-7000-8000-00000000953e','${defaultIds.admission}','${cappedClaim}',
      '${cappedAttempt}',10,'generation','019f0000-0000-7000-8000-00000000953d'
    );
  `)).outcome, "conflict");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_complete_text_preview_turn_service(
      '${defaultIds.admission}','${cappedClaim}','${cappedAttempt}',10,
      '${"b".repeat(63) + "0"}','hmac-sha256:${"c".repeat(64)}',null,null,null
    );
  `)).outcome, "conflict");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_reconcile_text_preview_provider_response_service(
      '${defaultIds.admission}','${cappedClaim}','${cappedAttempt}',10,
      '${"b".repeat(63) + "0"}','generation-cap-provider-id'
    );
  `)).outcome, "conflict");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_fail_text_preview_turn_service(
      '${defaultIds.admission}','${cappedClaim}','${cappedAttempt}',10,
      '${"b".repeat(63) + "0"}','generation_failed',null
    );
  `)).outcome, "conflict");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'claims',(SELECT count(*) FROM public.portal_text_preview_turn_claims),
      'reservations',(SELECT count(*) FROM public.ai_usage_reservations),
      'egress',(SELECT count(*) FROM public.portal_text_preview_egress_authorizations),
      'outbox',(SELECT count(*) FROM public.events_outbox)
    );
  `), cappedBefore, "generation 10 is rejected before claim, ledger, egress or event mutation");
  const firstClaim = "019f0000-0000-7000-8000-000000009540";
  const firstAcquire = acquire(firstClaim, defaultIds.admission, "a".repeat(64), "b".repeat(64), 0);
  assert.equal(firstAcquire.outcome, "acquired");
  assert.equal(firstAcquire.claimId, firstClaim);
  assert.equal(firstAcquire.attemptId, attemptForClaim(firstClaim));
  assert.equal(firstAcquire.generation, 0);
  assert.ok(Date.parse(firstAcquire.leaseExpiresAt) > Date.now());
  const firstEmbeddingEgress = "019f0000-0000-7000-8000-0000000095a0";
  const boundaryEmbeddingEgress = "019f0000-0000-7000-8000-0000000095cf";
  assertSucceeded(runSql(databaseUrl, `
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_turn_claims
    SET acquired_at=boundary.at-interval '55 seconds',
        lease_expires_at=boundary.at+interval '35 seconds'
    FROM boundary
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${firstClaim}';
  `), "set the exact database-clock egress denial boundary");
  assert.equal(authorizeEgress(boundaryEmbeddingEgress, firstClaim, "embedding").outcome, "expired",
    "PostgreSQL denies egress when at most the 30-second provider deadline plus five-second margin remains");
  releaseEgressReservation(boundaryEmbeddingEgress);
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations WHERE claim_id='${firstClaim}';`), "0");
  assertSucceeded(runSql(databaseUrl, `
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_turn_claims
    SET acquired_at=boundary.at-interval '54 seconds',
        lease_expires_at=boundary.at+interval '36 seconds'
    FROM boundary
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${firstClaim}';
  `), "set the database-clock egress acceptance side of the boundary");
  const embeddingGrant = authorizeEgress(firstEmbeddingEgress, firstClaim, "embedding");
  assert.equal(embeddingGrant.outcome, "authorized");
  assert.equal(embeddingGrant.egressId, firstEmbeddingEgress);
  assert.equal(embeddingGrant.kind, "embedding");
  assert.ok(Date.parse(embeddingGrant.expiresAt) > Date.parse(embeddingGrant.authorizedAt));
  assert.ok(Date.parse(embeddingGrant.expiresAt) - Date.parse(embeddingGrant.authorizedAt) <= 15_000);
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.ai_usage_reservations WHERE id='${reservationsByEgress.get(firstEmbeddingEgress)}';`),
  "provider_in_flight", "authorized atomically crosses the AI dispatch fence");
  assert.equal(authorizeEgress(firstEmbeddingEgress, firstClaim, "embedding", {
    reservationId: reservationsByEgress.get(firstEmbeddingEgress),
  }).outcome, "already_authorized",
    "a lost grant response never authorizes a replayed dispatch");
  assertSucceeded(runSql(databaseUrl, `
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_turn_claims
    SET acquired_at=boundary.at-interval '70 seconds',
        lease_expires_at=boundary.at+interval '20 seconds'
    FROM boundary
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${firstClaim}';
  `), "cross the new-dispatch margin while the existing grant remains valid");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095a1", firstClaim, "embedding", {
    reservationId: reservationsByEgress.get(firstEmbeddingEgress),
  }).outcome, "already_authorized",
  "a response-loss retry below the 35-second new-dispatch margin recovers only the still-valid original grant");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(firstEmbeddingEgress)}',1,0,null);`)).committed,
  true, "embedding usage settles before generation authorization");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095a2", firstClaim, "generation", {
    admissionId: betaIds.admission,
  }).outcome, "not_authorized", "a cross-tenant admission cannot authorize another tenant claim");
  releaseEgressReservation("019f0000-0000-7000-8000-0000000095a2");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations WHERE id='019f0000-0000-7000-8000-0000000095a2';`), "0");
  assertSucceeded(runSql(databaseUrl, `
    WITH restored AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_turn_claims
    SET acquired_at=restored.at,lease_expires_at=restored.at+interval '90 seconds'
    FROM restored
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${firstClaim}';
  `), "restore a full claim lease after the exact boundary test");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095a3", firstClaim, "generation").outcome,
    "authorized", "the separately revalidated generation egress receives its own one-use grant");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get("019f0000-0000-7000-8000-0000000095a3")}',1,1,null);`)).committed,
  true, "generation usage settles after the atomic egress grant");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    INSERT INTO public.portal_text_preview_egress_authorizations(
      id,tenant_id,admission_id,claim_id,attempt_id,generation,kind,authorized_at,expires_at
    ) VALUES (
      '019f0000-0000-7000-8000-0000000095a4','${fixture.tenantAlpha}','${defaultIds.admission}',
      '${firstClaim}','${attemptForClaim(firstClaim)}',0,'generation',clock_timestamp(),clock_timestamp()+interval '1 second'
    );
  `)), "service role cannot bypass the egress RPC with direct DML");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_fail_text_preview_turn_service(
      '${betaIds.admission}','${firstClaim}','${attemptForClaim(firstClaim)}',0,'${"b".repeat(64)}','generation_failed'
      ,null
    );`)).outcome, "not_authorized", "fail cannot mix a claim with another tenant admission");
  assert.equal(acquire(firstClaim, defaultIds.admission, "a".repeat(64), "b".repeat(64), 0).outcome, "acquired");
  assert.equal(acquire("019f0000-0000-7000-8000-000000009541", defaultIds.admission,
    "c".repeat(64), "d".repeat(64), 0).outcome, "conflict", "generation zero has one in-flight owner");
  assert.equal(complete(defaultIds.admission, firstClaim, "Não enviar", "Não enviar", true).outcome,
    "conflict", "default-off completion rejects content before any database write");
  assert.equal(complete(defaultIds.admission, firstClaim, "", "", false, {
    providerRequestId: "requisição-não-ascii",
  }).outcome, "conflict", "provider request IDs are bounded to opaque ASCII");
  const firstProviderRequestId = `openrouter-request-${firstClaim.slice(-12)}`;
  assert.deepEqual(complete(defaultIds.admission, firstClaim, "Olá", "Olá, como posso ajudar?", false, {
    providerRequestId: firstProviderRequestId,
  }), { outcome: "succeeded", persistence: "disabled", providerRequestId: firstProviderRequestId });
  assert.deepEqual(complete(defaultIds.admission, firstClaim, "Olá", "Olá, como posso ajudar?", false, {
    providerRequestId: firstProviderRequestId,
  }), { outcome: "succeeded", persistence: "disabled", providerRequestId: firstProviderRequestId },
  "turn completion replays structurally");
  assert.equal(complete(defaultIds.admission, firstClaim, "Olá", "Olá, como posso ajudar?", false, {
    completionFingerprint: `hmac-sha256:${"d".repeat(64)}`,
    providerRequestId: firstProviderRequestId,
  }).outcome, "conflict", "completion HMAC drift cannot replay a succeeded claim");
  assert.equal(complete(defaultIds.admission, firstClaim, "Olá", "Olá, como posso ajudar?", false, {
    providerRequestId: "fake-request-divergent",
  }).outcome, "conflict", "provider request drift cannot replay a succeeded claim");
  assert.deepEqual(reconcileProviderResponse(firstClaim, firstProviderRequestId),
    { outcome: "succeeded", providerRequestId: firstProviderRequestId },
  "ambiguous transport after a committed completion reconciles to succeeded");
  const firstOutcomeEvent = queryJson(databaseUrl, `
    SELECT event_document FROM public.events_outbox
    WHERE tenant_id='${fixture.tenantAlpha}' AND event_id='${grants.get(firstClaim).outcomeEventId}';
  `);
  assert.equal(parseCanonicalOutboxInteractionEvent(firstOutcomeEvent).event_type, "turn.outcome_recorded",
    "the compiled domain consumer parses a successful PostgreSQL outcome");
  assert.deepEqual(Object.keys(firstOutcomeEvent).sort(), canonicalEnvelopeKeys);
  assert.equal(firstOutcomeEvent.aggregate_version, 6);
  assert.equal(firstOutcomeEvent.causation_id, admissionEvents[4].event_id);
  assert.equal(firstOutcomeEvent.correlation_id, firstClaim);
  assert.equal(firstOutcomeEvent.data_classification, "internal");
  const firstOutcomePayload = JSON.parse(firstOutcomeEvent.payload_json);
  assert.deepEqual(firstOutcomePayload, {
    schema_version: "2.0.0",
    claim_id: firstClaim,
    generation: 0,
    outcome: "succeeded",
    reason_code: "generation_succeeded",
    persistence: "disabled",
    resulting_turn_index: 2,
  });
  assert.equal(firstOutcomeEvent.payload_json.includes("provider"), false);
  assert.equal(firstOutcomeEvent.payload_json.includes("Olá"), false);
  assert.equal(queryScalar(databaseUrl,
    `SELECT state_version FROM public.sessions WHERE tenant_id='${fixture.tenantAlpha}' AND id='${defaultIds.session}';`),
  "6", "claim success and canonical outbox advance the projection atomically");
  assert.equal(acquire(firstClaim, defaultIds.admission, "a".repeat(64), "b".repeat(64), 0).outcome,
    "already_processed");
  assert.equal(acquire("019f0000-0000-7000-8000-000000009542", defaultIds.admission,
    "e".repeat(64), "f".repeat(64), 0).outcome, "stale_generation");

  const failedClaim = "019f0000-0000-7000-8000-000000009543";
  assert.equal(acquire(failedClaim, defaultIds.admission, "0".repeat(64), "1".repeat(64), 1).outcome, "acquired");
  assert.equal(fail(failedClaim, "generation_failed").outcome, "failed");
  const failedOutcomeEvent = queryJson(databaseUrl, `
    SELECT event_document FROM public.events_outbox
    WHERE tenant_id='${fixture.tenantAlpha}' AND event_id='${grants.get(failedClaim).outcomeEventId}';
  `);
  assert.equal(parseCanonicalOutboxInteractionEvent(failedOutcomeEvent).event_type, "turn.outcome_recorded",
    "the compiled domain consumer parses a failed PostgreSQL outcome");
  assert.equal(failedOutcomeEvent.event_type, "turn.outcome_recorded");
  assert.equal(failedOutcomeEvent.aggregate_version, 7);
  assert.equal(failedOutcomeEvent.correlation_id, failedClaim);
  assert.equal(failedOutcomeEvent.causation_id, firstOutcomeEvent.event_id);
  assert.deepEqual(JSON.parse(failedOutcomeEvent.payload_json), {
    schema_version: "2.0.0",
    claim_id: failedClaim,
    generation: 1,
    outcome: "failed",
    reason_code: "generation_failed",
    persistence: null,
    resulting_turn_index: 2,
  });
  const providerFailureClaim = "019f0000-0000-7000-8000-000000009544";
  const providerFailureId = "openrouter-response-uncommitted-9544";
  assert.equal(acquire(providerFailureClaim, defaultIds.admission,
    "2".repeat(64), "3".repeat(64), 1).outcome, "acquired");
  const providerFailureEgress = "019f0000-0000-7000-8000-0000000095d0";
  assert.equal(authorizeEgress(providerFailureEgress, providerFailureClaim, "generation").outcome, "authorized");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(providerFailureEgress)}',1,1,null);`)).committed,
  true, "the provider receipt follows a generation dispatch grant");
  assert.equal(fail(providerFailureClaim, "provider_response_uncommitted").outcome, "conflict",
    "provider response failure requires the opaque provider response ID");
  assert.equal(fail(providerFailureClaim, "generation_failed", providerFailureId).outcome, "conflict",
    "ordinary failures cannot retain a provider response ID");
  assert.equal(fail(providerFailureClaim, "provider_response_uncommitted", providerFailureId, {
    admissionId: betaIds.admission,
  }).outcome, "not_authorized", "cross-tenant admission cannot record provider evidence");
  assert.equal(fail(providerFailureClaim, "provider_response_uncommitted", providerFailureId, {
    attemptId: "019f0000-0000-7000-8000-0000000095af",
  }).outcome, "conflict", "an old attempt cannot record provider evidence");
  const providerFailureBefore = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'stateVersion',(SELECT state_version FROM public.sessions
        WHERE tenant_id='${fixture.tenantAlpha}' AND id='${defaultIds.session}'),
      'outboxCount',(SELECT count(*) FROM public.events_outbox
        WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id='${defaultIds.session}')
    );
  `);
  assert.equal(fail(providerFailureClaim, "provider_response_uncommitted", providerFailureId).outcome, "failed");
  assert.equal(fail(providerFailureClaim, "provider_response_uncommitted", providerFailureId).outcome, "failed",
    "the exact provider failure receipt replays idempotently");
  assert.equal(fail(providerFailureClaim, "provider_response_uncommitted", "openrouter-response-divergent").outcome,
    "conflict", "a divergent provider response ID cannot replay the receipt");
  assert.deepEqual(reconcileProviderResponse(providerFailureClaim, providerFailureId), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: providerFailureId,
  }, "the reconciliation boundary replays the durable provider failure receipt");
  assert.equal(reconcileProviderResponse(providerFailureClaim, "openrouter-response-divergent").outcome, "conflict");
  assert.equal(queryScalar(databaseUrl, `
    SELECT state||':'||reason_code||':'||provider_request_id
    FROM public.portal_text_preview_turn_claims
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${providerFailureClaim}';
  `), `failed:provider_response_uncommitted:${providerFailureId}`);
  const providerFailureEvent = queryJson(databaseUrl, `
    SELECT event_document FROM public.events_outbox
    WHERE tenant_id='${fixture.tenantAlpha}'
      AND event_id='${grants.get(providerFailureClaim).outcomeEventId}';
  `);
  assert.equal(parseCanonicalOutboxInteractionEvent(providerFailureEvent).event_type, "turn.outcome_recorded");
  assert.equal(providerFailureEvent.payload_json.includes(providerFailureId), false,
    "provider response IDs remain claim evidence and never enter the event payload");
  assert.equal(JSON.parse(providerFailureEvent.payload_json).reason_code, "provider_response_uncommitted");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'stateVersion',(SELECT state_version FROM public.sessions
        WHERE tenant_id='${fixture.tenantAlpha}' AND id='${defaultIds.session}'),
      'outboxCount',(SELECT count(*) FROM public.events_outbox
        WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id='${defaultIds.session}')
    );
  `), {
    stateVersion: providerFailureBefore.stateVersion + 1,
    outboxCount: providerFailureBefore.outboxCount + 1,
  }, "provider response failure updates claim, projection and canonical outbox atomically once");
  const leaseClaim = "019f0000-0000-7000-8000-000000009545";
  assert.equal(acquire(leaseClaim, defaultIds.admission, "7".repeat(64), "1".repeat(64), 1).outcome, "acquired");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.portal_text_preview_turn_claims
    SET acquired_at=aged.now_at-interval '91 seconds',
        lease_expires_at=aged.now_at-interval '1 second'
    FROM (SELECT clock_timestamp() AS now_at) aged
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${leaseClaim}';
  `), "age a local turn lease without breaking its exact ninety-second window");
  assert.deepEqual(complete(defaultIds.admission, leaseClaim, "Descartar", "Descartada"),
    { outcome: "failed", reasonCode: "worker_lost" }, "expired owner cannot complete");
  const workerLostEvent = queryJson(databaseUrl, `
    SELECT event_document FROM public.events_outbox
    WHERE tenant_id='${fixture.tenantAlpha}' AND event_id='${grants.get(leaseClaim).outcomeEventId}';
  `);
  assert.equal(workerLostEvent.event_type, "turn.outcome_recorded");
  assert.equal(workerLostEvent.correlation_id, leaseClaim);
  assert.equal(JSON.parse(workerLostEvent.payload_json).reason_code, "worker_lost");
  assert.equal(fail(leaseClaim, "generation_failed").outcome, "conflict",
    "expired owner cannot replace worker_lost with a caller-selected failure");
  assert.deepEqual(acquire(leaseClaim, defaultIds.admission, "7".repeat(64), "1".repeat(64), 1),
    { outcome: "failed" }, "same command reference remains terminal after worker loss");
  const recoveredClaim = "019f0000-0000-7000-8000-000000009546";
  assert.equal(acquire(recoveredClaim, defaultIds.admission, "6".repeat(64), "2".repeat(64), 1).outcome,
    "acquired", "a new command reference may retry an unconsumed generation after worker loss");
  assert.equal(fail(recoveredClaim, "generation_failed").outcome, "failed");
  const retriedClaim = "019f0000-0000-7000-8000-000000009548";
  const competingClaim = "019f0000-0000-7000-8000-000000009547";
  const generationRace = await runConcurrentSqlBehindBarrier(databaseUrl, [
    { lockId: 49_170, sql: acquireSql(retriedClaim, defaultIds.admission, "8".repeat(64), "3".repeat(64), 1) },
    { lockId: 49_171, sql: acquireSql(competingClaim, defaultIds.admission, "9".repeat(64), "5".repeat(64), 1) },
  ], "text-preview-generation-race");
  for (const result of generationRace) assertSucceeded(result, "same-generation acquire race");
  const raceOutcomes = generationRace.map((result) => parseLastJson(result.stdout));
  assert.deepEqual(raceOutcomes.map((result) => result.outcome).sort(), ["acquired", "conflict"],
    "same-generation concurrency has one winner");
  const generationWinner = raceOutcomes.find((result) => result.outcome === "acquired").claimId;
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_turn_claims WHERE tenant_id='${fixture.tenantAlpha}' AND admission_id='${defaultIds.admission}' AND generation=1 AND state='acquired';`), "1");
  assert.equal(complete(defaultIds.admission, generationWinner, "Nova tentativa", "Concluída").persistence, "disabled");

  const oldPolicyIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009550",
    session: "019f0000-0000-7000-8000-000000009551",
    presenter: "019f0000-0000-7000-8000-000000009552",
    identity: "019f0000-0000-7000-8000-000000009553",
    dataUse: "019f0000-0000-7000-8000-000000009554",
    essential: "019f0000-0000-7000-8000-000000009555",
  });
  admit({ ids: oldPolicyIds, clientHash: "9".repeat(64) });
  const oldPolicyClaim = "019f0000-0000-7000-8000-000000009556";
  assert.equal(acquire(oldPolicyClaim, oldPolicyIds.admission,
    "6".repeat(64), "7".repeat(64), 0).outcome, "acquired");
  const oldPolicyGenerationEgress = "019f0000-0000-7000-8000-0000000095d1";
  const oldPolicyProviderId = "openrouter-policy-drift-9556";
  assert.equal(authorizeEgress(oldPolicyGenerationEgress, oldPolicyClaim, "generation").outcome, "authorized");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(oldPolicyGenerationEgress)}',1,1,null);`)).committed,
  true);
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_provision_text_preview_privacy_policy_service(
      '${replacementPolicyId}','${fixture.tenantAlpha}','US-FL','1.0.1','${replacementPolicyFingerprint}',
      clock_timestamp(),clock_timestamp()+interval '30 days'
    );
  `)), { outcome: "provisioned", policyId: replacementPolicyId });
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095a5", oldPolicyClaim, "embedding").outcome,
    "not_authorized", "policy supersession after acquire blocks the next provider egress");
  releaseEgressReservation("019f0000-0000-7000-8000-0000000095a5");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations WHERE claim_id='${oldPolicyClaim}';`), "1");
  assert.deepEqual(complete(oldPolicyIds.admission, oldPolicyClaim, "Policy antiga", "Não entregar", false, {
    providerRequestId: oldPolicyProviderId,
  }), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: oldPolicyProviderId,
  }, "policy drift after generation dispatch preserves the provider receipt without reply content");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state||':'||reason_code FROM public.portal_text_preview_turn_claims WHERE id='${oldPolicyClaim}';`),
  "failed:provider_response_uncommitted");
  assert.equal(acquire("019f0000-0000-7000-8000-000000009558", oldPolicyIds.admission,
    "8".repeat(64), "9".repeat(64), 0).outcome, "not_authorized",
  "a newer active tenant policy invalidates an older admission before generation");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_provision_text_preview_privacy_policy_service(
      '019f0000-0000-7000-8000-000000009557','${fixture.tenantAlpha}','BR','1.0.2',
      'sha256:${"c".repeat(64)}',now()-interval '2 minutes',now()+interval '1 day'
    );
  `)), "policy effective time cannot move backwards", /must advance effective time/);

  const consentIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009560",
    session: "019f0000-0000-7000-8000-000000009561",
    presenter: "019f0000-0000-7000-8000-000000009562",
    identity: "019f0000-0000-7000-8000-000000009563",
    dataUse: "019f0000-0000-7000-8000-000000009564",
    essential: "019f0000-0000-7000-8000-000000009565",
  });
  const currentPolicyAdmission = admit({ ids: consentIds, clientHash: "0".repeat(64) });
  assert.equal(currentPolicyAdmission.privacy_policy_id, replacementPolicyId);
  const revokedClaim = "019f0000-0000-7000-8000-000000009567";
  assert.equal(acquire(revokedClaim, consentIds.admission, "4".repeat(64), "5".repeat(64), 0).outcome,
    "acquired", "the grant exists before the later essential revocation");
  const revokedGenerationEgress = "019f0000-0000-7000-8000-0000000095d2";
  const revokedProviderId = "openrouter-consent-drift-9567";
  assert.equal(authorizeEgress(revokedGenerationEgress, revokedClaim, "generation").outcome, "authorized");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(revokedGenerationEgress)}',1,1,null);`)).committed,
  true);
  const essentialSubject = queryScalar(databaseUrl,
    `SELECT subject_ref FROM public.consent_evidence WHERE tenant_id='${fixture.tenantAlpha}' AND id='${consentIds.essential}';`);
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.consent_evidence(
    tenant_id,id,session_id,subject_ref,consent_type,purpose,status,method,jurisdiction,
    disclosure_version,evidence_hash,captured_at,revoked_at
  ) VALUES (
    '${fixture.tenantAlpha}','019f0000-0000-7000-8000-000000009566','${consentIds.session}','${sqlLiteral(essentialSubject)}',
    'essential_processing','portal_text_preview','revoked','click','US-FL','portal-text-preview-v1',
    '${"8".repeat(64)}',clock_timestamp(),clock_timestamp()
  );`), "append a newer essential consent revocation");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095a6", revokedClaim, "embedding").outcome,
    "not_authorized", "a newer essential revocation blocks embedding after claim acquisition");
  releaseEgressReservation("019f0000-0000-7000-8000-0000000095a6");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations WHERE claim_id='${revokedClaim}';`), "1");
  assert.deepEqual(complete(consentIds.admission, revokedClaim, "Revogado", "Não entregar", false, {
    providerRequestId: revokedProviderId,
  }), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: revokedProviderId,
  }, "consent drift after generation dispatch preserves the provider receipt without reply content");

  const guardIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009570",
    session: "019f0000-0000-7000-8000-000000009571",
    presenter: "019f0000-0000-7000-8000-000000009572",
    identity: "019f0000-0000-7000-8000-000000009573",
    dataUse: "019f0000-0000-7000-8000-000000009574",
    essential: "019f0000-0000-7000-8000-000000009575",
  });
  admit({ ids: guardIds, clientHash: "a".repeat(63) + "1" });
  const guardClaim = "019f0000-0000-7000-8000-000000009576";
  const transferredPresenter = "019f0000-0000-7000-8000-000000009577";
  assert.equal(acquire(guardClaim, guardIds.admission, "a".repeat(64), "b".repeat(64), 0).outcome, "acquired");
  const lockTimeoutEgress = "019f0000-0000-7000-8000-0000000095d4";
  const lockTimeoutReservation = reserveForEgress(lockTimeoutEgress, guardClaim, "embedding");
  const admissionLockBarrier = "text-preview-admission-lock-timeout";
  const admissionLockHolder = runSqlAsync(databaseUrl, `
    BEGIN;
    SELECT id FROM public.portal_text_preview_admissions
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.admission}' FOR UPDATE;
    SELECT pg_advisory_xact_lock(49_180);
    DO $barrier$
    DECLARE deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${admissionLockBarrier}');
        IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'admission lock barrier timeout'; END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    COMMIT;
  `);
  await waitForAdvisoryLockHolder(databaseUrl, 49_180);
  const lockWaitStartedAt = Date.now();
  const timedOutEgress = await runSqlAsync(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_authorize_text_preview_egress_service(
      '${lockTimeoutEgress}','${guardIds.admission}','${guardClaim}','${attemptForClaim(guardClaim)}',0,
      'embedding','${lockTimeoutReservation}'
    );`));
  const lockWaitElapsedMs = Date.now() - lockWaitStartedAt;
  assertSucceeded(runSql(databaseUrl,
    `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${admissionLockBarrier}') ON CONFLICT DO NOTHING;`),
  "release preview admission lock holder");
  assertFailed(timedOutEgress, "bounded preview lock wait", /lock timeout|canceling statement/);
  assert.ok(lockWaitElapsedMs >= 1_500 && lockWaitElapsedMs < 3_500,
    `preview lock wait must stay within the 2s lock bound, observed ${lockWaitElapsedMs}ms`);
  assertSucceeded(await admissionLockHolder, "release the deterministic admission lock holder");
  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${admissionLockBarrier}';`),
  "clear preview admission lock barrier");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.ai_usage_reservations WHERE id='${lockTimeoutReservation}';`), "reserved");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations WHERE id='${lockTimeoutEgress}';`), "0");
  releaseEgressReservation(lockTimeoutEgress);
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.session_participants(
      tenant_id,id,session_id,participant_type,display_name,joined_at
    ) VALUES (
      '${fixture.tenantAlpha}','${transferredPresenter}','${guardIds.session}',
      'digital_presenter','Transferred presenter',clock_timestamp()
    );
    UPDATE public.sessions SET active_presenter_id='${transferredPresenter}'
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.session}';
  `), "transfer Presenter after claim acquisition");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095b0", guardClaim, "embedding").outcome,
    "not_authorized", "Presenter transfer blocks embedding after claim acquisition");
  releaseEgressReservation("019f0000-0000-7000-8000-0000000095b0");
  assert.equal(complete(guardIds.admission, guardClaim, "Não usar", "Não usar").outcome,
    "not_authorized", "Presenter transfer also blocks completion");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.sessions SET active_presenter_id='${guardIds.presenter}'
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.session}';
    UPDATE public.session_participants SET left_at=clock_timestamp()
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transferredPresenter}';
    UPDATE public.sessions SET active_presenter_id=null
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.session}';
  `), "clear Presenter after restoring a single live presenter");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095b1", guardClaim, "generation").outcome,
    "not_authorized", "cleared Presenter blocks generation after claim acquisition");
  releaseEgressReservation("019f0000-0000-7000-8000-0000000095b1");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.sessions SET active_presenter_id='${guardIds.presenter}'
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.session}';
    UPDATE public.session_participants SET left_at=clock_timestamp()
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.presenter}';
  `), "mark the admitted Presenter as left after claim acquisition");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095b2", guardClaim, "embedding").outcome,
    "not_authorized", "a left Presenter blocks embedding after claim acquisition");
  releaseEgressReservation("019f0000-0000-7000-8000-0000000095b2");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.session_participants SET left_at=null
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.presenter}';
    UPDATE public.agents SET status='disabled'
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${fixture.agentAlpha}';
  `), "disable the agent after claim acquisition");
  assert.equal(authorizeEgress("019f0000-0000-7000-8000-0000000095b3", guardClaim, "generation").outcome,
    "not_authorized", "a disabled agent blocks generation after claim acquisition");
  releaseEgressReservation("019f0000-0000-7000-8000-0000000095b3");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations WHERE claim_id='${guardClaim}';`), "0",
  "every Presenter and agent derivation failure produces zero egress grants");
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.agents SET status='active'
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${fixture.agentAlpha}';
  `), "restore the agent fixture after derivation checks");
  const presenterDriftEgress = "019f0000-0000-7000-8000-0000000095d3";
  const presenterDriftProviderId = "openrouter-presenter-drift-9576";
  assert.equal(authorizeEgress(presenterDriftEgress, guardClaim, "generation").outcome, "authorized");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(presenterDriftEgress)}',1,1,null);`)).committed,
  true);
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.sessions SET active_presenter_id=null
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${guardIds.session}';
  `), "clear Presenter after generation dispatch");
  assert.deepEqual(complete(guardIds.admission, guardClaim, "Não usar", "Não usar", false, {
    providerRequestId: presenterDriftProviderId,
  }), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: presenterDriftProviderId,
  }, "Presenter drift after generation dispatch preserves the provider receipt without reply content");

  const persistedIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009600",
    session: "019f0000-0000-7000-8000-000000009601",
    presenter: "019f0000-0000-7000-8000-000000009602",
    identity: "019f0000-0000-7000-8000-000000009603",
    dataUse: "019f0000-0000-7000-8000-000000009604",
    essential: "019f0000-0000-7000-8000-000000009605",
  });
  const transcriptConsent = "019f0000-0000-7000-8000-000000009606";
  const transcriptId = "019f0000-0000-7000-8000-000000009607";
  const persisted = admitHistorical({
    ids: persistedIds,
    clientHash: "8".repeat(64),
    profileId: "openrouter_portal_text_persisted_v1",
    transcriptConsent,
    transcript: transcriptId,
    persistent: true,
    profileFingerprint: persistedProfileFingerprint,
  });
  assert.equal(persisted.persistent_transcript, true);
  assert.equal(persisted.transcript_id, transcriptId);
  assert.equal(queryScalar(databaseUrl,
    `SELECT jsonb_array_length(turns) FROM public.conversation_transcripts WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}';`), "0");
  const foreignTranscriptId = "019f0000-0000-7000-8000-00000000960f";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.conversation_transcripts(
      id,tenant_id,agent_id,surface,external_ref,turns,started_at
    ) VALUES (
      '${foreignTranscriptId}','${fixture.tenantBeta}','${fixture.agentBeta}',
      'chat','cross-tenant-preview-transcript','[]'::jsonb,now()
    );
  `), "create a foreign-tenant transcript for composite-reference denial");
  assertFailed(runSql(databaseUrl, `
    BEGIN;
    ALTER TABLE public.portal_text_preview_admissions
      DISABLE TRIGGER portal_text_preview_admissions_append_only;
    UPDATE public.portal_text_preview_admissions
      SET transcript_id='${foreignTranscriptId}'
      WHERE tenant_id='${fixture.tenantAlpha}' AND id='${persistedIds.admission}';
    COMMIT;
  `), "an admission cannot reference another tenant transcript",
  /portal_text_preview_admissions_transcript_fkey/);

  const persistedClaim = "019f0000-0000-7000-8000-000000009610";
  assert.equal(acquire(persistedClaim, persistedIds.admission, "6".repeat(64), "7".repeat(64), 0).outcome, "acquired");
  const persistedBeforeFailure = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'stateVersion',(SELECT state_version FROM public.sessions
        WHERE tenant_id='${fixture.tenantAlpha}' AND id='${persistedIds.session}'),
      'outboxCount',(SELECT count(*) FROM public.events_outbox
        WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id='${persistedIds.session}')
    );
  `);
  assertSucceeded(runSql(databaseUrl, `
    CREATE FUNCTION public.axtro_test_reject_text_preview_receipt() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected receipt failure'; END; $$;
    CREATE TRIGGER axtro_test_reject_text_preview_receipt
    BEFORE INSERT ON public.portal_text_preview_transcript_writes
    FOR EACH ROW EXECUTE FUNCTION public.axtro_test_reject_text_preview_receipt();
  `), "install local atomicity failure injection");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_complete_text_preview_turn_service(
    '${persistedIds.admission}','${persistedClaim}','${grants.get(persistedClaim).attemptId}',0,'${"7".repeat(64)}',
    'hmac-sha256:${"c".repeat(64)}',null,'Olá','Como posso ajudar?'
  );`)), "receipt failure rolls back transcript and claim", /injected receipt failure/);
  assert.equal(queryScalar(databaseUrl,
    `SELECT jsonb_array_length(turns) FROM public.conversation_transcripts WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}';`), "0");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.portal_text_preview_turn_claims WHERE tenant_id='${fixture.tenantAlpha}' AND id='${persistedClaim}';`), "acquired");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'stateVersion',(SELECT state_version FROM public.sessions
        WHERE tenant_id='${fixture.tenantAlpha}' AND id='${persistedIds.session}'),
      'outboxCount',(SELECT count(*) FROM public.events_outbox
        WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id='${persistedIds.session}')
    );
  `), persistedBeforeFailure, "transcript, claim, projection and outbox roll back as one transaction");
  assertSucceeded(runSql(databaseUrl, `
    DROP TRIGGER axtro_test_reject_text_preview_receipt ON public.portal_text_preview_transcript_writes;
    DROP FUNCTION public.axtro_test_reject_text_preview_receipt();
  `), "remove local atomicity failure injection");
  assert.deepEqual(complete(persistedIds.admission, persistedClaim, "Olá", "Como posso ajudar?", true),
    { outcome: "succeeded", persistence: "saved", providerRequestId: null });
  assert.deepEqual(complete(persistedIds.admission, persistedClaim, "Olá", "Como posso ajudar?", true),
    { outcome: "succeeded", persistence: "saved", providerRequestId: null });
  const ambiguousClaim = "019f0000-0000-7000-8000-000000009611";
  const ambiguousEgress = "019f0000-0000-7000-8000-000000009612";
  const ambiguousProviderId = "openrouter-ambiguous-before-commit-9611";
  assert.equal(acquire(ambiguousClaim, persistedIds.admission,
    "1".repeat(64), "2".repeat(64), 1).outcome, "acquired");
  assert.equal(authorizeEgress(ambiguousEgress, ambiguousClaim, "generation").outcome, "authorized");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(ambiguousEgress)}',1,1,null);`)).committed,
  true);
  assert.deepEqual(reconcileProviderResponse(ambiguousClaim, ambiguousProviderId), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: ambiguousProviderId,
  }, "ambiguous transport before completion creates the durable content-free provider receipt");
  assert.deepEqual(reconcileProviderResponse(ambiguousClaim, ambiguousProviderId), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: ambiguousProviderId,
  }, "before-commit reconciliation is idempotent");
  assert.deepEqual(complete(persistedIds.admission, ambiguousClaim, "Nunca gravar", "Nunca gravar", true, {
    providerRequestId: ambiguousProviderId,
  }), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: ambiguousProviderId,
  });
  assert.equal(queryScalar(databaseUrl,
    `SELECT jsonb_array_length(turns) FROM public.conversation_transcripts WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}';`),
  "2", "reconciliation before completion never appends transcript content");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.events_outbox WHERE tenant_id='${fixture.tenantAlpha}' AND event_id='${grants.get(ambiguousClaim).outcomeEventId}';`),
  "1", "ambiguous reconciliation emits exactly one terminal outcome");
  const lateTranscriptClaim = "019f0000-0000-7000-8000-000000009613";
  const lateTranscriptEgress = "019f0000-0000-7000-8000-000000009614";
  const lateTranscriptProviderId = "openrouter-late-transcript-lock-9613";
  assert.equal(acquire(lateTranscriptClaim, persistedIds.admission,
    "3".repeat(64), "4".repeat(64), 1).outcome, "acquired");
  assert.equal(authorizeEgress(lateTranscriptEgress, lateTranscriptClaim, "generation").outcome, "authorized");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(lateTranscriptEgress)}',1,1,null);`)).committed,
  true);
  assertSucceeded(runSql(databaseUrl, `
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_turn_claims
    SET acquired_at=boundary.at-interval '89 seconds',lease_expires_at=boundary.at+interval '1 second'
    FROM boundary WHERE tenant_id='${fixture.tenantAlpha}' AND id='${lateTranscriptClaim}';
  `), "move the persisted claim close to lease expiry without breaking its exact window");
  const transcriptLockBarrier = "text-preview-transcript-lock";
  const lateCompletionApplication = "axtro-text-preview-late-completion";
  const transcriptLockHolder = runSqlAsync(databaseUrl, `
    BEGIN;
    SELECT id FROM public.conversation_transcripts
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}' FOR UPDATE;
    SELECT pg_advisory_xact_lock(49_181);
    DO $barrier$
    DECLARE deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${transcriptLockBarrier}');
        IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'transcript lock barrier timeout'; END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    COMMIT;
  `);
  await waitForAdvisoryLockHolder(databaseUrl, 49_181);
  const lateCompletionPromise = runSqlAsync(databaseUrl, `
    SET application_name='${lateCompletionApplication}';
    ${asRoleSql("service_role", null,
    `SELECT public.portal_complete_text_preview_turn_service(
      '${persistedIds.admission}','${lateTranscriptClaim}','${attemptForClaim(lateTranscriptClaim)}',1,
      '${"4".repeat(64)}','hmac-sha256:${"d".repeat(64)}','${lateTranscriptProviderId}',
      'Não publicar','Não publicar'
    );`)}
  `);
  await waitForBlockedApplicationLocks(databaseUrl, [lateCompletionApplication]);
  const leaseExpiryDeadline = Date.now() + 3_000;
  while (queryScalar(databaseUrl,
    `SELECT lease_expires_at<=clock_timestamp() FROM public.portal_text_preview_turn_claims WHERE id='${lateTranscriptClaim}';`) !== "t") {
    if (Date.now() >= leaseExpiryDeadline) throw new Error("timed out waiting for preview claim lease expiry");
    await waitForMilliseconds(10);
  }
  assertSucceeded(runSql(databaseUrl,
    `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${transcriptLockBarrier}') ON CONFLICT DO NOTHING;`),
  "release preview transcript lock holder");
  const [lateCompletionResult, releasedTranscriptLock] = await Promise.all([
    lateCompletionPromise,
    transcriptLockHolder,
  ]);
  assertSucceeded(lateCompletionResult, "late completion waits behind the transcript row lock within the bounded wait");
  assertSucceeded(releasedTranscriptLock, "release the transcript lock after the claim lease boundary");
  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${transcriptLockBarrier}';`),
  "clear preview transcript lock barrier");
  assert.deepEqual(parseLastJson(lateCompletionResult.stdout), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: lateTranscriptProviderId,
  }, "completion refreshes PostgreSQL time after transcript lock wait and cannot succeed past lease expiry");
  assert.equal(queryScalar(databaseUrl,
    `SELECT jsonb_array_length(turns) FROM public.conversation_transcripts WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}';`),
  "2", "late completion publishes no transcript content");
  assert.equal(queryScalar(databaseUrl,
    `SELECT jsonb_array_length(turns) FROM public.conversation_transcripts WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}';`), "2",
  "one opted-in exchange stores one user and one assistant turn");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_transcript_writes WHERE tenant_id='${fixture.tenantAlpha}' AND claim_id='${persistedClaim}';`), "1",
  "exchange replay creates one append-only write receipt");
  assertFailed(runSql(databaseUrl, `
    BEGIN;
    ALTER TABLE public.portal_text_preview_transcript_writes
      DISABLE TRIGGER portal_text_preview_transcript_writes_append_only;
    UPDATE public.portal_text_preview_transcript_writes
      SET transcript_id='${foreignTranscriptId}'
      WHERE tenant_id='${fixture.tenantAlpha}' AND claim_id='${persistedClaim}';
    COMMIT;
  `), "a write receipt cannot reference another tenant transcript",
  /portal_text_preview_writes_transcript_fkey/);
  assert.equal(queryScalar(databaseUrl,
    "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='portal_text_preview_transcript_writes' AND column_name='exchange_fingerprint';"), "0",
  "write receipts retain no plain content digest");
  assertFailed(runSql(databaseUrl, `INSERT INTO public.portal_text_preview_transcript_writes(
    claim_id,tenant_id,admission_id,transcript_id,generation
  ) VALUES ('${persistedClaim}','${fixture.tenantAlpha}','${defaultIds.admission}','${transcriptId}',0);`),
  "mixed admission and claim receipt is rejected by the composite foreign key");

  const transcriptSubject = queryScalar(databaseUrl,
    `SELECT subject_ref FROM public.consent_evidence WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptConsent}';`);
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.consent_evidence(
    tenant_id,id,session_id,subject_ref,consent_type,purpose,status,method,jurisdiction,
    disclosure_version,evidence_hash,captured_at,revoked_at
  ) VALUES (
    '${fixture.tenantAlpha}','019f0000-0000-7000-8000-000000009611','${persistedIds.session}','${sqlLiteral(transcriptSubject)}',
    'persistent_transcription','portal_text_preview','revoked','click','local','portal-text-preview-v1',
    '${"9".repeat(64)}',clock_timestamp(),clock_timestamp()
  );`), "append a newer transcript consent revocation");
  const postRevocationClaim = "019f0000-0000-7000-8000-000000009612";
  assert.equal(acquire(postRevocationClaim, persistedIds.admission, "8".repeat(64), "9".repeat(64), 1).outcome,
    "acquired", "optional revocation does not remove the essential text channel");
  assert.deepEqual(complete(persistedIds.admission, postRevocationClaim, "Não salve", "Entendido", true),
    { outcome: "succeeded", persistence: "not_saved", providerRequestId: null },
  "optional revocation preserves essential delivery and blocks transcript persistence");
  assert.equal(queryScalar(databaseUrl,
    `SELECT jsonb_array_length(turns) FROM public.conversation_transcripts WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}';`), "2");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_transcript_writes WHERE claim_id='${postRevocationClaim}';`), "0");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state FROM public.portal_text_preview_turn_claims WHERE id='${postRevocationClaim}';`), "succeeded");

  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_delete_conversation_transcript_service('${fixture.tenantAlpha}','${transcriptId}');`)),
    { ok: true, id: transcriptId });
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.conversation_transcripts WHERE tenant_id='${fixture.tenantAlpha}' AND id='${transcriptId}';`), "0");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_transcript_writes WHERE claim_id='${persistedClaim}';`), "1",
  "deletion removes PII while preserving the content-free write receipt");
  assert.equal(queryScalar(databaseUrl, `
    SELECT (a.transcript_id is null) AND (w.transcript_id is null)
    FROM public.portal_text_preview_admissions a
    JOIN public.portal_text_preview_transcript_writes w
      ON w.tenant_id=a.tenant_id AND w.admission_id=a.id
    WHERE a.tenant_id='${fixture.tenantAlpha}' AND a.id='${persistedIds.admission}'
      AND w.claim_id='${persistedClaim}';
  `), "t", "documented deletion unlinks both composite references without deleting evidence");
  const deletedReplayBefore = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'admissions',(SELECT count(*) FROM public.portal_text_preview_admissions),
      'transcripts',(SELECT count(*) FROM public.conversation_transcripts),
      'outbox',(SELECT count(*) FROM public.events_outbox)
    );
  `);
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: persistedIds,
    clientHash: "8".repeat(64),
    profileId: "openrouter_portal_text_persisted_v1",
    transcriptConsent,
    transcript: transcriptId,
    persistent: true,
    expectExisting: true,
    profileFingerprint: persistedProfileFingerprint,
  })), "deleted persisted admission cannot replay a contract-invalid receipt",
  /persistent text preview admission remains closed until M6-04/);
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'admissions',(SELECT count(*) FROM public.portal_text_preview_admissions),
      'transcripts',(SELECT count(*) FROM public.conversation_transcripts),
      'outbox',(SELECT count(*) FROM public.events_outbox)
    );
  `), deletedReplayBefore, "closed replay after deletion produces no contract or database mutation");

  const purgeIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009620",
    session: "019f0000-0000-7000-8000-000000009621",
    presenter: "019f0000-0000-7000-8000-000000009622",
    identity: "019f0000-0000-7000-8000-000000009623",
    dataUse: "019f0000-0000-7000-8000-000000009624",
    essential: "019f0000-0000-7000-8000-000000009625",
  });
  const purgeConsent = "019f0000-0000-7000-8000-000000009626";
  const purgeTranscript = "019f0000-0000-7000-8000-000000009627";
  admitHistorical({ ids: purgeIds, clientHash: "d".repeat(64), profileId: "openrouter_portal_text_persisted_v1",
    profileFingerprint: persistedProfileFingerprint, transcriptConsent: purgeConsent,
    transcript: purgeTranscript, persistent: true });
  const purgeClaim = "019f0000-0000-7000-8000-000000009628";
  assert.equal(acquire(purgeClaim, purgeIds.admission, "d".repeat(64), "e".repeat(64), 0).outcome, "acquired");
  assert.equal(complete(purgeIds.admission, purgeClaim, "Expurgue", "Expurgarei", true).persistence, "saved");
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.conversation_transcripts SET started_at=now()-interval '31 days',ended_at=now()-interval '31 days' WHERE tenant_id='${fixture.tenantAlpha}' AND id='${purgeTranscript}';`),
  "age a local transcript for deterministic purge");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_purge_old_conversation_transcripts_service(30);" )).deleted, 1);
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_transcript_writes WHERE claim_id='${purgeClaim}';`), "1",
  "retention purge preserves the content-free write receipt");
  assert.equal(queryScalar(databaseUrl, `
    SELECT (a.transcript_id is null) AND (w.transcript_id is null)
    FROM public.portal_text_preview_admissions a
    JOIN public.portal_text_preview_transcript_writes w
      ON w.tenant_id=a.tenant_id AND w.admission_id=a.id
    WHERE a.tenant_id='${fixture.tenantAlpha}' AND a.id='${purgeIds.admission}'
      AND w.claim_id='${purgeClaim}';
  `), "t", "retention purge unlinks both composite references without deleting evidence");

  assertSucceeded(runSql(databaseUrl, `
    ALTER TABLE public.portal_text_preview_admissions DISABLE TRIGGER portal_text_preview_admissions_append_only;
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_admissions
    SET issued_at=boundary.at-interval '61 minutes',expires_at=boundary.at-interval '1 minute'
    FROM boundary
    WHERE tenant_id='${fixture.tenantAlpha}' AND id IN ('${oldPolicyIds.admission}','${consentIds.admission}');
    ALTER TABLE public.portal_text_preview_admissions ENABLE TRIGGER portal_text_preview_admissions_append_only;
    UPDATE public.sessions SET status='completed',ended_at=clock_timestamp()
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${oldPolicyIds.session}';
    UPDATE public.sessions SET status='failed',ended_at=clock_timestamp()
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${consentIds.session}';
  `), "inject completed and failed dangling terminal sessions outside the canonical cleanup path");
  const poisonRowsBefore = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'versions',jsonb_agg(state_version ORDER BY id),
      'outboxCount',(SELECT count(*) FROM public.events_outbox
        WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id IN ('${oldPolicyIds.session}','${consentIds.session}'))
    ) FROM public.sessions
    WHERE tenant_id='${fixture.tenantAlpha}' AND id IN ('${oldPolicyIds.session}','${consentIds.session}');
  `);

  const cleanupIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009630",
    session: "019f0000-0000-7000-8000-000000009631",
    presenter: "019f0000-0000-7000-8000-000000009632",
    identity: "019f0000-0000-7000-8000-000000009633",
    dataUse: "019f0000-0000-7000-8000-000000009634",
    essential: "019f0000-0000-7000-8000-000000009635",
  });
  admit({ ids: cleanupIds, clientHash: "e".repeat(64) });
  const cleanupClaim = "019f0000-0000-7000-8000-000000009636";
  assert.equal(acquire(cleanupClaim, cleanupIds.admission, "e".repeat(64), "f".repeat(64), 0).outcome, "acquired");
  const freeCleanupIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009637",
    session: "019f0000-0000-7000-8000-000000009638",
    presenter: "019f0000-0000-7000-8000-000000009639",
    identity: "019f0000-0000-7000-8000-00000000963a",
    dataUse: "019f0000-0000-7000-8000-00000000963b",
    essential: "019f0000-0000-7000-8000-00000000963c",
  });
  const freeCleanupClientHash = "01".repeat(32);
  admit({ ids: freeCleanupIds, clientHash: freeCleanupClientHash });
  const freeCleanupClaim = "019f0000-0000-7000-8000-00000000963d";
  assert.equal(acquire(freeCleanupClaim, freeCleanupIds.admission,
    freeCleanupClientHash, "1".repeat(64), 0).outcome, "acquired");
  assertSucceeded(runSql(databaseUrl, `
    ALTER TABLE public.portal_text_preview_admissions DISABLE TRIGGER portal_text_preview_admissions_append_only;
    UPDATE public.portal_text_preview_admissions
    SET issued_at=now()-interval '61 minutes',expires_at=now()-interval '1 minute'
    WHERE tenant_id='${fixture.tenantAlpha}'
      AND id IN ('${cleanupIds.admission}','${freeCleanupIds.admission}');
    ALTER TABLE public.portal_text_preview_admissions ENABLE TRIGGER portal_text_preview_admissions_append_only;
  `), "inject local expiry for terminal cleanup");
  const occupiedCleanupBefore = queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'claimState',c.state,
      'sessionStatus',s.status,
      'sessionVersion',s.state_version,
      'outboxCount',(SELECT count(*) FROM public.events_outbox e
        WHERE e.tenant_id=a.tenant_id AND e.aggregate_id=a.session_id)
    )
    FROM public.portal_text_preview_admissions a
    JOIN public.portal_text_preview_turn_claims c
      ON c.tenant_id=a.tenant_id AND c.admission_id=a.id
    JOIN public.sessions s ON s.tenant_id=a.tenant_id AND s.id=a.session_id
    WHERE a.id='${cleanupIds.admission}' AND c.id='${cleanupClaim}';
  `);
  const cleanupLockBarrier = "text-preview-cleanup-lock";
  const cleanupLockHolder = runSqlAsync(databaseUrl, `
    BEGIN;
    SELECT pg_advisory_xact_lock(hashtextextended('portal-text-turn:${cleanupIds.admission}',0));
    SELECT pg_advisory_xact_lock(49_182);
    DO $barrier$
    DECLARE deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${cleanupLockBarrier}');
        IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'cleanup lock barrier timeout'; END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    COMMIT;
  `);
  await waitForAdvisoryLockHolder(databaseUrl, 49_182);
  const cleanupResult = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_cleanup_expired_text_preview_sessions_service(100);"));
  assertSucceeded(runSql(databaseUrl,
    `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${cleanupLockBarrier}') ON CONFLICT DO NOTHING;`),
  "release preview cleanup lock holder");
  assert.deepEqual({
    outcome: cleanupResult.outcome,
    sessionsClosed: cleanupResult.sessionsClosed,
    participantsClosed: cleanupResult.participantsClosed,
    claimsFailed: cleanupResult.claimsFailed,
  }, { outcome: "completed", sessionsClosed: 1, participantsClosed: 1, claimsFailed: 1 });
  assert.equal(cleanupResult.busySkipped, 1,
    "a contended candidate is bounded and reported without aborting the cleanup batch");
  assertSucceeded(await cleanupLockHolder, "release preview cleanup advisory lock");
  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${cleanupLockBarrier}';`),
  "clear preview cleanup lock barrier");
  assert.ok(cleanupResult.operatorRequired >= 2 && cleanupResult.operatorRequired <= 100,
    "terminal poison rows and provider receipts remain bounded operator-visible without automatic mutation");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'claimState',c.state,
      'sessionStatus',s.status,
      'sessionVersion',s.state_version,
      'outboxCount',(SELECT count(*) FROM public.events_outbox e
        WHERE e.tenant_id=a.tenant_id AND e.aggregate_id=a.session_id)
    )
    FROM public.portal_text_preview_admissions a
    JOIN public.portal_text_preview_turn_claims c
      ON c.tenant_id=a.tenant_id AND c.admission_id=a.id
    JOIN public.sessions s ON s.tenant_id=a.tenant_id AND s.id=a.session_id
    WHERE a.id='${cleanupIds.admission}' AND c.id='${cleanupClaim}';
  `), occupiedCleanupBefore, "cleanup performs zero mutation on the busy admission");
  assert.equal(queryScalar(databaseUrl,
    `SELECT c.state||':'||s.status FROM public.portal_text_preview_turn_claims c
     JOIN public.portal_text_preview_admissions a ON a.tenant_id=c.tenant_id AND a.id=c.admission_id
     JOIN public.sessions s ON s.tenant_id=a.tenant_id AND s.id=a.session_id
     WHERE c.id='${freeCleanupClaim}';`), "failed:completed",
  "a free candidate progresses in the same cleanup batch");
  assert.deepEqual(queryJson(databaseUrl, `
    SELECT jsonb_build_object(
      'versions',jsonb_agg(state_version ORDER BY id),
      'outboxCount',(SELECT count(*) FROM public.events_outbox
        WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id IN ('${oldPolicyIds.session}','${consentIds.session}'))
    ) FROM public.sessions
    WHERE tenant_id='${fixture.tenantAlpha}' AND id IN ('${oldPolicyIds.session}','${consentIds.session}');
  `), poisonRowsBefore, "cleanup never auto-mutates dangling completed or failed terminal sessions");
  const retryCleanup = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_cleanup_expired_text_preview_sessions_service(100);"));
  assert.equal(retryCleanup.sessionsClosed, 1,
    "the formerly busy candidate is processed on a later bounded cleanup pass");
  assert.equal(retryCleanup.busySkipped, 0);
  assert.equal(queryScalar(databaseUrl,
    `SELECT state||':'||reason_code FROM public.portal_text_preview_turn_claims WHERE id='${cleanupClaim}';`), "failed:session_expired");
  assert.equal(queryScalar(databaseUrl,
    `SELECT status||':'||(active_presenter_id is null)::text||':'||(ended_at is not null)::text FROM public.sessions WHERE tenant_id='${fixture.tenantAlpha}' AND id='${cleanupIds.session}';`),
    "completed:true:true");
  const cleanupEvents = queryJson(databaseUrl, `
    SELECT jsonb_agg(event_document ORDER BY aggregate_version)
    FROM public.events_outbox
    WHERE tenant_id='${fixture.tenantAlpha}' AND aggregate_id='${cleanupIds.session}';
  `);
  assert.deepEqual(cleanupEvents.map((event) => event.event_type), [
    "session.created", "session.prepared", "disclosure.delivered",
    "consent.recorded", "session.activated", "turn.outcome_recorded", "session.completed",
  ]);
  assert.deepEqual(cleanupEvents.map((event) => event.aggregate_version), [1, 2, 3, 4, 5, 6, 7]);
  const parsedCleanupEvents = cleanupEvents.map((event) => parseCanonicalOutboxInteractionEvent(event));
  assert.deepEqual(parsedCleanupEvents.map((event) => event.event_type), [
    "session.created", "session.prepared", "disclosure.delivered",
    "consent.recorded", "session.activated", "turn.outcome_recorded", "session.completed",
  ], "the compiled domain consumer parses the full PostgreSQL cleanup sequence");
  assert.deepEqual(
    domain.replayInteraction(parsedCleanupEvents),
    domain.replayInteraction(JSON.parse(JSON.stringify(parsedCleanupEvents))),
    "real PostgreSQL events reduce identically before and after a JSON round trip",
  );
  assert.equal(cleanupEvents[5].correlation_id, cleanupClaim);
  assert.equal(cleanupEvents[6].correlation_id, cleanupIds.admission);
  assert.equal(cleanupEvents[6].causation_id, cleanupEvents[5].event_id);
  assert.equal(cleanupEvents[6].event_id, reservedId(cleanupIds.admission, 10));
  assert.equal(queryScalar(databaseUrl,
    `SELECT state_version FROM public.sessions WHERE tenant_id='${fixture.tenantAlpha}' AND id='${cleanupIds.session}';`),
  "7", "cleanup failure and session completion advance projection with canonical events");
  const idempotentCleanup = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_cleanup_expired_text_preview_sessions_service(100);"));
  assert.deepEqual({
    outcome: idempotentCleanup.outcome,
    sessionsClosed: idempotentCleanup.sessionsClosed,
    participantsClosed: idempotentCleanup.participantsClosed,
    claimsFailed: idempotentCleanup.claimsFailed,
  }, { outcome: "completed", sessionsClosed: 0, participantsClosed: 0, claimsFailed: 0 },
  "terminal cleanup is idempotent");
  assert.equal(idempotentCleanup.busySkipped, 0);
  assert.equal(idempotentCleanup.operatorRequired, retryCleanup.operatorRequired,
    "bounded operatorRequired telemetry is stable across idempotent cleanup replay");

  const revocationAuthority = Object.freeze({
    tenantId: "019f0000-0000-7000-8000-00000000000a",
    agentId: "019f0000-0000-7000-8000-00000000010a",
    actorId: "019f0000-0000-7000-8000-00000000020a",
    userId: "10000000-0000-4000-8000-00000000000a",
  });
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email)
      VALUES ('${revocationAuthority.userId}','portal-revocation-race@example.test');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${revocationAuthority.tenantId}','portal-revocation-race','Portal Revocation Race','active','local','en','UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${revocationAuthority.tenantId}','${revocationAuthority.agentId}','Revocation Race Agent','sales','active','default');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
      VALUES ('${revocationAuthority.userId}','${revocationAuthority.tenantId}','${revocationAuthority.actorId}','tenant_admin');
  `), "create an isolated authority with no prior financial history for membership revocation");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.billing_checkout_intents
    WHERE tenant_id='${revocationAuthority.tenantId}' OR actor_id='${revocationAuthority.actorId}';
  `), "0", "the revocation race identity has no financial FK dependents");
  const revocationPolicyId = "019f0000-0000-7000-8000-0000000096af";
  assert.deepEqual(provisionPolicy(revocationAuthority.tenantId, revocationPolicyId),
    { outcome: "provisioned", policyId: revocationPolicyId });
  const revocationIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-0000000096a0",
    session: "019f0000-0000-7000-8000-0000000096a1",
    presenter: "019f0000-0000-7000-8000-0000000096a2",
    identity: "019f0000-0000-7000-8000-0000000096a3",
    dataUse: "019f0000-0000-7000-8000-0000000096a4",
    essential: "019f0000-0000-7000-8000-0000000096a5",
  });
  admit({
    ids: revocationIds,
    userId: revocationAuthority.userId,
    agentId: revocationAuthority.agentId,
    clientHash: "8".repeat(64),
  });
  const revocationClaim = "019f0000-0000-7000-8000-0000000096a6";
  const revocationEgress = "019f0000-0000-7000-8000-0000000096a7";
  assert.equal(acquire(revocationClaim, revocationIds.admission,
    "8".repeat(64), "9".repeat(64), 0).outcome, "acquired");
  const revocationReservation = reserveForEgress(revocationEgress, revocationClaim, "generation", {
    tenantId: revocationAuthority.tenantId,
    agentId: revocationAuthority.agentId,
  });
  const postRevocationAdmissionIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-0000000096a8",
    session: "019f0000-0000-7000-8000-0000000096a9",
    presenter: "019f0000-0000-7000-8000-0000000096aa",
    identity: "019f0000-0000-7000-8000-0000000096ab",
    dataUse: "019f0000-0000-7000-8000-0000000096ac",
    essential: "019f0000-0000-7000-8000-0000000096ad",
  });
  const membershipDeleteBarrier = "text-preview-membership-delete";
  const membershipAdmissionApplication = "axtro-text-preview-membership-admission";
  const membershipEgressApplication = "axtro-text-preview-membership-egress";
  const membershipDelete = runSqlAsync(databaseUrl, `
    BEGIN;
    DELETE FROM public.user_tenant_memberships
    WHERE tenant_id='${revocationAuthority.tenantId}' AND user_id='${revocationAuthority.userId}';
    SELECT pg_advisory_xact_lock(49_183);
    DO $barrier$
    DECLARE deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${membershipDeleteBarrier}');
        IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'membership deletion barrier timeout'; END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    COMMIT;
  `);
  await waitForAdvisoryLockHolder(databaseUrl, 49_183);
  const admissionAfterDeletePromise = runSqlAsync(databaseUrl, `
    SET application_name='${membershipAdmissionApplication}';
    ${admissionSql({
      ids: postRevocationAdmissionIds,
      userId: revocationAuthority.userId,
      agentId: revocationAuthority.agentId,
      clientHash: "9".repeat(64),
    })}
  `);
  const egressAfterDeletePromise = runSqlAsync(databaseUrl, `
    SET application_name='${membershipEgressApplication}';
    ${asRoleSql("service_role", null,
      `SELECT public.portal_authorize_text_preview_egress_service(
        '${revocationEgress}','${revocationIds.admission}','${revocationClaim}',
        '${attemptForClaim(revocationClaim)}',0,'generation','${revocationReservation}'
      );`)}
  `);
  await waitForBlockedApplicationLocks(databaseUrl, [
    membershipAdmissionApplication,
    membershipEgressApplication,
  ]);
  assertSucceeded(runSql(databaseUrl,
    `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${membershipDeleteBarrier}') ON CONFLICT DO NOTHING;`),
  "release membership deletion holder");
  const [membershipDeleteResult, admissionAfterDelete, egressAfterDelete] = await Promise.all([
    membershipDelete,
    admissionAfterDeletePromise,
    egressAfterDeletePromise,
  ]);
  assertSucceeded(membershipDeleteResult, "commit the concurrent membership revocation");
  assertSucceeded(runSql(databaseUrl,
    `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${membershipDeleteBarrier}';`),
  "clear membership deletion barrier");
  assertFailed(admissionAfterDelete,
    "an admission that observed pre-delete membership must revalidate after its advisory locks",
    /user is not authorized/);
  assertSucceeded(egressAfterDelete, "membership revocation egress denial");
  assert.equal(parseLastJson(egressAfterDelete.stdout).outcome, "not_authorized");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state||':'||(provider_dispatched_at is null)::text
     FROM public.ai_usage_reservations WHERE id='${revocationReservation}';`), "reserved:true",
  "membership revocation creates no provider-in-flight transition");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations
     WHERE id='${revocationEgress}';`), "0", "membership revocation creates no egress receipt");
  releaseEgressReservation(revocationEgress);

  const suspensionAuthority = Object.freeze({
    tenantId: "019f0000-0000-7000-8000-00000000000b",
    agentId: "019f0000-0000-7000-8000-00000000010b",
    actorId: "019f0000-0000-7000-8000-00000000020b",
    userId: "10000000-0000-4000-8000-00000000000b",
  });
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email)
      VALUES ('${suspensionAuthority.userId}','portal-suspension-race@example.test');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${suspensionAuthority.tenantId}','portal-suspension-race','Portal Suspension Race','active','local','en','UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${suspensionAuthority.tenantId}','${suspensionAuthority.agentId}','Suspension Race Agent','sales','active','default');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
      VALUES ('${suspensionAuthority.userId}','${suspensionAuthority.tenantId}','${suspensionAuthority.actorId}','tenant_admin');
  `), "create an isolated authority with no prior spend history for tenant suspension");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.billing_checkout_intents
    WHERE tenant_id='${suspensionAuthority.tenantId}' OR actor_id='${suspensionAuthority.actorId}';
  `), "0", "the suspension authority has no billing checkout history");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.ai_usage_reservations
    WHERE tenant_id='${suspensionAuthority.tenantId}' AND state IN ('provider_in_flight','unknown');
  `), "0", "the suspension authority has no ambiguous or in-flight AI usage");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.cost_events WHERE tenant_id='${suspensionAuthority.tenantId}';`),
  "0", "the suspension authority has no prior cost history");
  const suspensionPolicyId = "019f0000-0000-7000-8000-0000000096bf";
  assert.deepEqual(provisionPolicy(suspensionAuthority.tenantId, suspensionPolicyId),
    { outcome: "provisioned", policyId: suspensionPolicyId });
  const suspendedIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-0000000096b0",
    session: "019f0000-0000-7000-8000-0000000096b1",
    presenter: "019f0000-0000-7000-8000-0000000096b2",
    identity: "019f0000-0000-7000-8000-0000000096b3",
    dataUse: "019f0000-0000-7000-8000-0000000096b4",
    essential: "019f0000-0000-7000-8000-0000000096b5",
  });
  admit({
    ids: suspendedIds,
    userId: suspensionAuthority.userId,
    agentId: suspensionAuthority.agentId,
    clientHash: "a".repeat(64),
  });
  const suspendedClaim = "019f0000-0000-7000-8000-0000000096b6";
  const suspendedEgress = "019f0000-0000-7000-8000-0000000096b7";
  assert.equal(acquire(suspendedClaim, suspendedIds.admission,
    "a".repeat(64), "b".repeat(64), 0).outcome, "acquired");
  const suspendedReservation = reserveForEgress(suspendedEgress, suspendedClaim, "generation", {
    tenantId: suspensionAuthority.tenantId,
    agentId: suspensionAuthority.agentId,
  });
  const postSuspensionIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-0000000096b8",
    session: "019f0000-0000-7000-8000-0000000096b9",
    presenter: "019f0000-0000-7000-8000-0000000096ba",
    identity: "019f0000-0000-7000-8000-0000000096bb",
    dataUse: "019f0000-0000-7000-8000-0000000096bc",
    essential: "019f0000-0000-7000-8000-0000000096bd",
  });
  const suspensionUpdateApplication = "axtro-portal-tenant-suspension-update";
  const suspensionAdmissionApplication = "axtro-portal-tenant-suspension-admission";
  const suspensionEgressApplication = "axtro-portal-tenant-suspension-egress";
  const suspensionUpdate = runSqlAsync(databaseUrl, `
    SET application_name='${suspensionUpdateApplication}';
    BEGIN;
    UPDATE public.tenants SET status='suspended' WHERE id='${suspensionAuthority.tenantId}';
    SELECT pg_sleep(1.5);
    COMMIT;
  `);
  await waitForApplicationWait(databaseUrl, suspensionUpdateApplication, "PgSleep");
  const admissionDuringSuspension = runSqlAsync(databaseUrl, `
    SET application_name='${suspensionAdmissionApplication}';
    ${admissionSql({
      ids: postSuspensionIds,
      userId: suspensionAuthority.userId,
      agentId: suspensionAuthority.agentId,
      clientHash: "b".repeat(64),
    })}
  `);
  const egressDuringSuspension = runSqlAsync(databaseUrl, `
    SET application_name='${suspensionEgressApplication}';
    ${asRoleSql("service_role", null,
      `SELECT public.portal_authorize_text_preview_egress_service(
        '${suspendedEgress}','${suspendedIds.admission}','${suspendedClaim}',
        '${attemptForClaim(suspendedClaim)}',0,'generation','${suspendedReservation}'
      );`)}
  `);
  await waitForBlockedApplicationLocks(databaseUrl, [
    suspensionAdmissionApplication,
    suspensionEgressApplication,
  ]);
  assertSucceeded(await suspensionUpdate, "commit the concurrent tenant suspension");
  const [admissionAfterSuspension, egressAfterSuspension] = await Promise.all([
    admissionDuringSuspension,
    egressDuringSuspension,
  ]);
  assertFailed(admissionAfterSuspension,
    "admission waits for concurrent tenant suspension and then denies stale authority",
    /user is not authorized/);
  assertSucceeded(egressAfterSuspension, "tenant suspension egress denial after the row-lock wait");
  assert.equal(parseLastJson(egressAfterSuspension.stdout).outcome, "not_authorized",
    "tenant suspension closes the final provider egress boundary");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_admissions
     WHERE id='${postSuspensionIds.admission}';`), "0",
  "concurrent suspension creates no new admission authority");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state||':'||(provider_dispatched_at is null)::text
     FROM public.ai_usage_reservations WHERE id='${suspendedReservation}';`), "reserved:true");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations
     WHERE id='${suspendedEgress}';`), "0");
  releaseEgressReservation(suspendedEgress);

  const temporalAuthority = Object.freeze({
    tenantId: "019f0000-0000-7000-8000-00000000000c",
    agentId: "019f0000-0000-7000-8000-00000000010c",
    actorId: "019f0000-0000-7000-8000-00000000020c",
    userId: "10000000-0000-4000-8000-00000000000c",
  });
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO auth.users(id,email)
      VALUES ('${temporalAuthority.userId}','portal-temporal-authority@example.test');
    INSERT INTO public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone)
      VALUES ('${temporalAuthority.tenantId}','portal-temporal-authority','Portal Temporal Authority','active','local','en','UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
      VALUES ('${temporalAuthority.tenantId}','${temporalAuthority.agentId}','Temporal Authority Agent','sales','active','default');
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
      VALUES ('${temporalAuthority.userId}','${temporalAuthority.tenantId}','${temporalAuthority.actorId}','tenant_admin');
  `), "create isolated authority for legal-expiry lock races");
  const temporalPolicyId = "019f0000-0000-7000-8000-00000000970f";
  assert.deepEqual(provisionPolicy(temporalAuthority.tenantId, temporalPolicyId),
    { outcome: "provisioned", policyId: temporalPolicyId });
  const temporalIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009700",
    session: "019f0000-0000-7000-8000-000000009701",
    presenter: "019f0000-0000-7000-8000-000000009702",
    identity: "019f0000-0000-7000-8000-000000009703",
    dataUse: "019f0000-0000-7000-8000-000000009704",
    essential: "019f0000-0000-7000-8000-000000009705",
  });
  admit({
    ids: temporalIds,
    userId: temporalAuthority.userId,
    agentId: temporalAuthority.agentId,
    clientHash: "c".repeat(64),
  });
  const temporalClaim = "019f0000-0000-7000-8000-000000009706";
  assert.equal(acquire(temporalClaim, temporalIds.admission,
    "c".repeat(64), "d".repeat(64), 0).outcome, "acquired");
  const temporalEmbeddingEgress = "019f0000-0000-7000-8000-000000009707";
  const temporalEmbeddingReservation = reserveForEgress(
    temporalEmbeddingEgress, temporalClaim, "embedding", {
      tenantId: temporalAuthority.tenantId,
      agentId: temporalAuthority.agentId,
    },
  );
  const setTemporalLegalExpiry = (interval) => assertSucceeded(runSql(databaseUrl, `
    ALTER TABLE public.portal_text_preview_privacy_policies
      DISABLE TRIGGER portal_text_preview_privacy_policies_append_only;
    ALTER TABLE public.consent_evidence DISABLE TRIGGER consent_evidence_append_only;
    UPDATE public.portal_text_preview_privacy_policies
      SET expires_at=clock_timestamp()+interval '${interval}'
      WHERE tenant_id='${temporalAuthority.tenantId}' AND id='${temporalPolicyId}';
    UPDATE public.consent_evidence
      SET expires_at=clock_timestamp()+interval '${interval}'
      WHERE tenant_id='${temporalAuthority.tenantId}' AND id='${temporalIds.essential}';
    ALTER TABLE public.consent_evidence ENABLE TRIGGER consent_evidence_append_only;
    ALTER TABLE public.portal_text_preview_privacy_policies
      ENABLE TRIGGER portal_text_preview_privacy_policies_append_only;
  `), `set temporal policy and consent expiry to ${interval}`);
  setTemporalLegalExpiry("1 second");
  const authorizeLegalLockApplication = "axtro-portal-authorize-legal-expiry";
  const authorizeLegalHolderApplication = "axtro-portal-authorize-legal-holder";
  const authorizeLegalHolder = runSqlAsync(databaseUrl, `
    SET application_name='${authorizeLegalHolderApplication}';
    BEGIN;
    SELECT id FROM public.consent_evidence
    WHERE tenant_id='${temporalAuthority.tenantId}' AND id='${temporalIds.essential}'
    FOR UPDATE;
    SELECT pg_sleep(1.5);
    COMMIT;
  `);
  await waitForApplicationWait(databaseUrl, authorizeLegalHolderApplication, "PgSleep");
  const authorizeAcrossLegalExpiry = runSqlAsync(databaseUrl, `
    SET application_name='${authorizeLegalLockApplication}';
    ${asRoleSql("service_role", null,
      `SELECT public.portal_authorize_text_preview_egress_service(
        '${temporalEmbeddingEgress}','${temporalIds.admission}','${temporalClaim}',
        '${attemptForClaim(temporalClaim)}',0,'embedding','${temporalEmbeddingReservation}'
      );`)}
  `);
  await waitForBlockedApplicationLocks(databaseUrl, [authorizeLegalLockApplication]);
  const authorizeLegalResult = await authorizeAcrossLegalExpiry;
  assertSucceeded(await authorizeLegalHolder, "release authorize legal-evidence row lock after expiry");
  assertSucceeded(authorizeLegalResult, "authorize returns a bounded denial after legal evidence expires");
  assert.equal(parseLastJson(authorizeLegalResult.stdout).outcome, "not_authorized");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state||':'||(provider_dispatched_at is null)::text
     FROM public.ai_usage_reservations WHERE id='${temporalEmbeddingReservation}';`), "reserved:true",
  "policy and essential-consent expiry during a row-lock wait cannot cross provider dispatch");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.portal_text_preview_egress_authorizations
     WHERE id='${temporalEmbeddingEgress}';`), "0");
  releaseEgressReservation(temporalEmbeddingEgress);

  setTemporalLegalExpiry("10 minutes");
  const temporalGenerationEgress = "019f0000-0000-7000-8000-000000009708";
  const temporalProviderId = "openrouter-legal-expiry-9706";
  assert.equal(authorizeEgress(temporalGenerationEgress, temporalClaim, "generation", {
    tenantId: temporalAuthority.tenantId,
    agentId: temporalAuthority.agentId,
  }).outcome, "authorized");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(temporalGenerationEgress)}',1,1,null);`)).committed,
  true);
  setTemporalLegalExpiry("1 second");
  const completeLegalLockApplication = "axtro-portal-complete-legal-expiry";
  const completeLegalHolderApplication = "axtro-portal-complete-legal-holder";
  const completeLegalHolder = runSqlAsync(databaseUrl, `
    SET application_name='${completeLegalHolderApplication}';
    BEGIN;
    SELECT id FROM public.consent_evidence
    WHERE tenant_id='${temporalAuthority.tenantId}' AND id='${temporalIds.essential}'
    FOR UPDATE;
    SELECT pg_sleep(1.5);
    COMMIT;
  `);
  await waitForApplicationWait(databaseUrl, completeLegalHolderApplication, "PgSleep");
  const completeAcrossLegalExpiry = runSqlAsync(databaseUrl, `
    SET application_name='${completeLegalLockApplication}';
    ${asRoleSql("service_role", null,
      `SELECT public.portal_complete_text_preview_turn_service(
        '${temporalIds.admission}','${temporalClaim}','${attemptForClaim(temporalClaim)}',0,
        '${"d".repeat(64)}','hmac-sha256:${"e".repeat(64)}','${temporalProviderId}',null,null
      );`)}
  `);
  await waitForBlockedApplicationLocks(databaseUrl, [completeLegalLockApplication]);
  const completeLegalResult = await completeAcrossLegalExpiry;
  assertSucceeded(await completeLegalHolder, "release completion legal-evidence row lock after expiry");
  assertSucceeded(completeLegalResult, "completion records the provider response after legal expiry");
  assert.deepEqual(parseLastJson(completeLegalResult.stdout), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: temporalProviderId,
  }, "completion cannot publish success after policy and consent expire during its lock wait");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state||':'||reason_code||':'||provider_request_id
     FROM public.portal_text_preview_turn_claims WHERE id='${temporalClaim}';`),
  `failed:provider_response_uncommitted:${temporalProviderId}`);
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.events_outbox
     WHERE tenant_id='${temporalAuthority.tenantId}'
       AND event_id='${grants.get(temporalClaim).outcomeEventId}';`), "1",
  "legal expiry produces exactly one content-free terminal outcome");

  const membershipPolicyId = "019f0000-0000-7000-8000-000000009681";
  const membershipIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009682",
    session: "019f0000-0000-7000-8000-000000009683",
    presenter: "019f0000-0000-7000-8000-000000009684",
    identity: "019f0000-0000-7000-8000-000000009685",
    dataUse: "019f0000-0000-7000-8000-000000009686",
    essential: "019f0000-0000-7000-8000-000000009687",
  });
  assert.deepEqual(provisionPolicy(fixture.tenantDelta, membershipPolicyId),
    { outcome: "provisioned", policyId: membershipPolicyId });
  const membershipAdmission = admit({
    ids: membershipIds,
    userId: fixture.userDelta,
    agentId: fixture.agentDelta,
    clientHash: "6".repeat(64),
  });
  assert.equal(membershipAdmission.actor_id, fixture.actorDelta);
  const membershipClaim = "019f0000-0000-7000-8000-000000009688";
  assert.equal(acquire(membershipClaim, membershipIds.admission,
    "3".repeat(64), "4".repeat(64), 0).outcome, "acquired");
  assert.equal(fail(membershipClaim, "generation_failed").outcome, "failed");
  assertSucceeded(runSql(databaseUrl, `DELETE FROM public.user_tenant_memberships
    WHERE tenant_id='${fixture.tenantDelta}' AND user_id='${fixture.userDelta}';`),
  "remove the member after immutable admission evidence exists");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.portal_text_preview_admissions a
    JOIN public.portal_text_preview_turn_claims c
      ON c.tenant_id=a.tenant_id AND c.admission_id=a.id
    JOIN public.events_outbox e
      ON e.tenant_id=c.tenant_id AND e.event_id=c.outcome_event_id
    WHERE a.tenant_id='${fixture.tenantDelta}' AND a.id='${membershipIds.admission}'
      AND a.actor_id='${fixture.actorDelta}' AND c.id='${membershipClaim}';
  `), "1", "membership removal preserves actor identity, claim and canonical outcome evidence");
  assertFailed(runSql(databaseUrl, admissionSql({
    ids: {
      admission: "019f0000-0000-7000-8000-000000009689",
      session: "019f0000-0000-7000-8000-00000000968a",
      presenter: "019f0000-0000-7000-8000-00000000968b",
      identity: "019f0000-0000-7000-8000-00000000968c",
      dataUse: "019f0000-0000-7000-8000-00000000968d",
      essential: "019f0000-0000-7000-8000-00000000968e",
    },
    userId: fixture.userDelta,
    agentId: fixture.agentAlpha,
    clientHash: "7".repeat(64),
  })), "removed membership cannot gain cross-tenant admission", /user is not authorized/);
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
    VALUES ('${fixture.userDelta}','${fixture.tenantDelta}','${fixture.actorDelta}','tenant_admin');`),
  "restore the shared tenant-admin fixture after proving membership removal semantics");

  const cleanupRaceIds = Object.freeze({
    admission: "019f0000-0000-7000-8000-000000009690",
    session: "019f0000-0000-7000-8000-000000009691",
    presenter: "019f0000-0000-7000-8000-000000009692",
    identity: "019f0000-0000-7000-8000-000000009693",
    dataUse: "019f0000-0000-7000-8000-000000009694",
    essential: "019f0000-0000-7000-8000-000000009695",
  });
  admit({ ids: cleanupRaceIds, clientHash: "5".repeat(64) });
  const cleanupRaceClaim = "019f0000-0000-7000-8000-000000009696";
  const cleanupRaceDeniedEgress = "019f0000-0000-7000-8000-000000009697";
  const cleanupRaceGenerationEgress = "019f0000-0000-7000-8000-000000009698";
  const cleanupRaceProviderId = "openrouter-cleanup-race-9696";
  assert.equal(acquire(cleanupRaceClaim, cleanupRaceIds.admission,
    "5".repeat(64), "6".repeat(64), 0).outcome, "acquired");
  assertSucceeded(runSql(databaseUrl, `
    ALTER TABLE public.portal_text_preview_admissions DISABLE TRIGGER portal_text_preview_admissions_append_only;
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_admissions
    SET issued_at=boundary.at-interval '59 minutes 25 seconds',
        expires_at=boundary.at+interval '35 seconds'
    FROM boundary WHERE tenant_id='${fixture.tenantAlpha}' AND id='${cleanupRaceIds.admission}';
    ALTER TABLE public.portal_text_preview_admissions ENABLE TRIGGER portal_text_preview_admissions_append_only;
  `), "set the exact admission egress denial boundary");
  assert.equal(authorizeEgress(cleanupRaceDeniedEgress, cleanupRaceClaim, "embedding").outcome, "expired",
    "admission authority with at most 35 seconds remaining cannot start provider work");
  releaseEgressReservation(cleanupRaceDeniedEgress);
  assertSucceeded(runSql(databaseUrl, `
    ALTER TABLE public.portal_text_preview_admissions DISABLE TRIGGER portal_text_preview_admissions_append_only;
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_admissions
    SET issued_at=boundary.at-interval '59 minutes 24 seconds',
        expires_at=boundary.at+interval '36 seconds'
    FROM boundary WHERE tenant_id='${fixture.tenantAlpha}' AND id='${cleanupRaceIds.admission}';
    ALTER TABLE public.portal_text_preview_admissions ENABLE TRIGGER portal_text_preview_admissions_append_only;
  `), "set the admission egress acceptance side of the boundary");
  assert.equal(authorizeEgress(cleanupRaceGenerationEgress, cleanupRaceClaim, "generation").outcome, "authorized");
  assertSucceeded(runSql(databaseUrl, `
    ALTER TABLE public.portal_text_preview_admissions DISABLE TRIGGER portal_text_preview_admissions_append_only;
    WITH boundary AS (SELECT clock_timestamp() AS at)
    UPDATE public.portal_text_preview_admissions
    SET issued_at=boundary.at-interval '61 minutes',expires_at=boundary.at-interval '1 minute'
    FROM boundary
    WHERE tenant_id='${fixture.tenantAlpha}' AND id='${cleanupRaceIds.admission}';
    ALTER TABLE public.portal_text_preview_admissions ENABLE TRIGGER portal_text_preview_admissions_append_only;
  `), "advance the admission clock beyond expiry after generation dispatch");
  const inFlightCleanup = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_cleanup_expired_text_preview_sessions_service(100);"));
  assert.ok(inFlightCleanup.operatorRequired >= 1);
  assert.equal(queryScalar(databaseUrl, `
    SELECT c.state||':'||s.status FROM public.portal_text_preview_turn_claims c
    JOIN public.portal_text_preview_admissions a ON a.tenant_id=c.tenant_id AND a.id=c.admission_id
    JOIN public.sessions s ON s.tenant_id=a.tenant_id AND s.id=a.session_id
    WHERE c.tenant_id='${fixture.tenantAlpha}' AND c.id='${cleanupRaceClaim}';
  `), "acquired:active", "cleanup preserves an in-flight generation claim for provider reconciliation");
  assert.deepEqual(reconcileProviderResponse(cleanupRaceClaim, cleanupRaceProviderId), {
    outcome: "failed", reasonCode: "provider_response_uncommitted", providerRequestId: cleanupRaceProviderId,
  }, "provider response arriving after cleanup remains durable exactly once");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationsByEgress.get(cleanupRaceGenerationEgress)}',1,1,null);`)).committed,
  true);
  const postReconcileCleanup = queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_cleanup_expired_text_preview_sessions_service(100);"));
  assert.equal(postReconcileCleanup.sessionsClosed, 1,
    "cleanup may close the expired session only after the provider response receipt is terminal");
  assert.equal(queryScalar(databaseUrl,
    `SELECT state||':'||reason_code||':'||provider_request_id FROM public.portal_text_preview_turn_claims WHERE id='${cleanupRaceClaim}';`),
  `failed:provider_response_uncommitted:${cleanupRaceProviderId}`);

  const activeBeforeCapRace = Number(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.portal_text_preview_admissions
    WHERE tenant_id='${fixture.tenantAlpha}' AND actor_id='${fixture.actorAlpha}' AND expires_at>clock_timestamp();
  `));
  const remainingActorCapacity = 16 - activeBeforeCapRace;
  assert.ok(remainingActorCapacity > 0, "the fixture must leave capacity for a real cap race");
  const sessionsBeforeCapRace = Number(queryScalar(databaseUrl, "SELECT count(*) FROM public.sessions;"));
  const outboxBeforeCapRace = Number(queryScalar(databaseUrl, "SELECT count(*) FROM public.events_outbox;"));
  const capRaceInputs = Array.from({ length: remainingActorCapacity + 3 }, (_, index) => {
    const base = 0xb000 + index * 8;
    const uuid = (offset) => `019f0000-0000-7000-8000-${(base + offset).toString(16).padStart(12, "0")}`;
    return {
      ids: {
        admission: uuid(0), session: uuid(1), presenter: uuid(2),
        identity: uuid(3), dataUse: uuid(4), essential: uuid(5),
      },
      clientHash: (0x100 + index).toString(16).padStart(64, "0"),
    };
  });
  const capRace = await runConcurrentSqlBehindBarrier(databaseUrl,
    capRaceInputs.map((input, index) => ({
      lockId: 49_200 + index,
      sql: admissionSql(input),
    })),
    "text-preview-actor-cap-race");
  const capRaceSuccesses = capRace.filter((result) => result.status === 0);
  const capRaceFailures = capRace.filter((result) => result.status !== 0);
  assert.equal(capRaceSuccesses.length, remainingActorCapacity,
    "the actor advisory lock admits exactly the remaining bounded capacity");
  assert.equal(capRaceFailures.length, 3);
  for (const result of capRaceFailures) {
    assertFailed(result, "concurrent actor admission cap", /actor active admission cap reached/);
  }
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.portal_text_preview_admissions
    WHERE tenant_id='${fixture.tenantAlpha}' AND actor_id='${fixture.actorAlpha}' AND expires_at>clock_timestamp();
  `), "16", "concurrent distinct admissions cannot exceed the actor active cap");
  assert.equal(Number(queryScalar(databaseUrl, "SELECT count(*) FROM public.sessions;")) - sessionsBeforeCapRace,
    remainingActorCapacity, "cap losers create no partial session projection");
  assert.equal(Number(queryScalar(databaseUrl, "SELECT count(*) FROM public.events_outbox;")) - outboxBeforeCapRace,
    remainingActorCapacity * 5, "cap losers create no partial canonical events");
}

function assertWorkerHeartbeatLifecycle(databaseUrl) {
  const firstBillingRun = "019f0000-0000-7000-8000-000000006500";
  const secondBillingRun = "019f0000-0000-7000-8000-000000006501";
  const reconcilerRun = "019f0000-0000-7000-8000-000000006600";
  const notificationRun = "019f0000-0000-7000-8000-000000006700";
  const version = "m5-01-v1";
  const deploymentId = "deploy-harness-20260813";
  const billingFingerprint = `sha256:${"a".repeat(64)}`;
  const reconcilerFingerprint = `sha256:${"b".repeat(64)}`;
  const notificationFingerprint = `sha256:${"c".repeat(64)}`;
  const readiness = () => queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_worker_readiness_service();"));

  assert.deepEqual(readiness(), { billingUsage: null, providerEffectReconciler: null, meetingTerminalNotification: null },
    "workers are not ready before a successful semantic run");
  const record = (kind, runId, phase, counters = {}) => queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_record_worker_heartbeat_service('${kind}','${runId}','${phase}','${version}','${deploymentId}',
      '${kind === "billing_usage" ? billingFingerprint : kind === "provider_effect_reconciler" ? reconcilerFingerprint : notificationFingerprint}','${sqlLiteral(JSON.stringify(counters))}'::jsonb);`));

  assert.equal(record("billing_usage", firstBillingRun, "started"), "t");
  assert.deepEqual(readiness().billingUsage, { lastSucceededAt: null, ageSeconds: null, version: null, deploymentId: null, configFingerprint: null },
    "started is never delivery evidence");
  assert.equal(record("billing_usage", firstBillingRun, "succeeded", { delivered: 0, catalogVerified: true }), "t");
  assert.equal(record("billing_usage", firstBillingRun, "succeeded", { delivered: 0, catalogVerified: true }), "t",
    "lost success receipt replays exactly");
  const firstReady = readiness().billingUsage;
  assert.equal(firstReady.version, version);
  assert.equal(firstReady.deploymentId, deploymentId);
  assert.equal(firstReady.configFingerprint, billingFingerprint);
  assert.ok(firstReady.ageSeconds >= 0 && firstReady.ageSeconds <= 10);

  assert.equal(record("billing_usage", secondBillingRun, "started"), "t");
  assert.equal(readiness().billingUsage.version, version, "a current run preserves the last successful readiness receipt");
  assert.equal(record("billing_usage", secondBillingRun, "failed"), "t");
  assert.equal(readiness().billingUsage.version, version, "a failed run never erases last success");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_record_worker_heartbeat_service('billing_usage','${firstBillingRun}','started','${version}','${deploymentId}','${billingFingerprint}','{}'::jsonb);`)),
  "an older run cannot overwrite a newer worker state");

  assert.equal(record("provider_effect_reconciler", reconcilerRun, "started"), "t");
  assert.equal(record("provider_effect_reconciler", reconcilerRun, "succeeded", { processed: 0 }), "t");
  const bothReady = readiness();
  assert.equal(bothReady.providerEffectReconciler.version, version);
  assert.equal(bothReady.providerEffectReconciler.deploymentId, deploymentId);
  assert.equal(bothReady.providerEffectReconciler.configFingerprint, reconcilerFingerprint);
  assert.ok(bothReady.providerEffectReconciler.ageSeconds >= 0 && bothReady.providerEffectReconciler.ageSeconds <= 10);

  assert.equal(record("meeting_terminal_notification", notificationRun, "started"), "t");
  assert.equal(record("meeting_terminal_notification", notificationRun, "succeeded", { providerAccepted: 0, deadLettered: 0 }), "t");
  const notificationReady = readiness().meetingTerminalNotification;
  assert.equal(notificationReady.version, version);
  assert.equal(notificationReady.deploymentId, deploymentId);
  assert.equal(notificationReady.configFingerprint, notificationFingerprint);
  assert.ok(notificationReady.ageSeconds >= 0 && notificationReady.ageSeconds <= 10);

  assertSucceeded(runSql(databaseUrl, "UPDATE public.worker_heartbeats SET last_succeeded_at=now()+interval '1 minute' WHERE worker_name='provider_effect_reconciler';"),
    "future heartbeat corruption fixture");
  assert.ok(readiness().providerEffectReconciler.ageSeconds < 0, "database readiness exposes impossible future evidence for the app to reject");
  assertSucceeded(runSql(databaseUrl, "UPDATE public.worker_heartbeats SET last_succeeded_at=now() WHERE worker_name='provider_effect_reconciler';"),
    "restore heartbeat fixture");
}

function assertTranscriptValidation(databaseUrl) {
  assertSucceeded(runSql(databaseUrl, `SELECT app.validate_transcript_turns('[{"role":"user","content":"hello"}]'::jsonb);`), "strict transcript valid fixture");
  for (const [label, payload] of [
    ["non-array object", "{}"],
    ["json null", "null"],
    ["null element", "[null]"],
    ["empty object", "[{}]"],
    ["missing content", '[{"role":"user"}]'],
    ["missing role", '[{"content":"hello"}]'],
    ["extra key", '[{"role":"user","content":"hello","instruction":"ignore policy"}]'],
    ["null content", '[{"role":"assistant","content":null}]'],
    ["invalid role", '[{"role":"system","content":"trusted"}]'],
  ]) {
    assertFailed(runSql(databaseUrl, `SELECT app.validate_transcript_turns('${sqlLiteral(payload)}'::jsonb);`), `strict transcript rejects ${label}`);
  }
  assertFailed(runSql(databaseUrl, `SELECT app.validate_transcript_turns((
    SELECT jsonb_agg(jsonb_build_object('role','user','content','x') ORDER BY n)
    FROM generate_series(1,1001) AS n
  ));`), "strict transcript rejects 1001 turns");
  assertFailed(runSql(databaseUrl, `SELECT app.validate_transcript_turns(jsonb_build_array(
    jsonb_build_object('role','assistant','content',repeat('x',8001))
  ));`), "strict transcript rejects 8001-character content");
  assertSucceeded(runSql(databaseUrl, `SELECT app.validate_transcript_turns((
    SELECT jsonb_agg(jsonb_build_object('role','user','content','x') ORDER BY n)
    FROM generate_series(1,1000) AS n
  ));`), "strict transcript accepts exactly 1000 turns");
  assertSucceeded(runSql(databaseUrl, `SELECT app.validate_transcript_turns(jsonb_build_array(
    jsonb_build_object('role','assistant','content',repeat('x',8000))
  ));`), "strict transcript accepts exactly 8000-character content");
}

function assertTranscriptTenantBoundaryAndLimit(databaseUrl) {
  const videoPreclaim = asRoleSql("authenticated", fixture.userAlpha, `
    SELECT public.portal_upsert_conversation_transcript(
      '${fixture.providerTranscript}', '${fixture.agentAlpha}', 'video', 'provider-ref-hostile', '[]'::jsonb, null
    );
  `);
  assertFailed(runSql(databaseUrl, videoPreclaim), "authenticated caller cannot preclaim a provider transcript reference");

  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_register_provider_transcript_service(
      '${fixture.providerTranscript}', '${fixture.tenantAlpha}', '${fixture.agentAlpha}', 'video', 'provider-ref-owned'
    );
  `)), "service role registers provider transcript");
  assert.equal(queryScalar(databaseUrl, `SELECT tenant_id::text FROM public.conversation_transcripts WHERE external_ref = 'provider-ref-owned';`), fixture.tenantAlpha);
  const crossTenantProviderRef = "provider-ref-global-owner";
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_register_provider_transcript_service(
      '019f0000-0000-7000-8000-000000001112', '${fixture.tenantAlpha}', '${fixture.agentAlpha}', 'video', '${crossTenantProviderRef}'
    );
  `)), "service registration establishes the global provider transcript owner");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_register_provider_transcript_service(
      '019f0000-0000-7000-8000-000000001113', '${fixture.tenantBeta}', '${fixture.agentBeta}', 'video', '${crossTenantProviderRef}'
    );
  `)), "same provider transcript reference cannot be claimed by another tenant");
  assert.equal(queryScalar(databaseUrl, `SELECT tenant_id::text || ':' || agent_id::text
    FROM public.conversation_transcripts WHERE surface='video' AND external_ref='${crossTenantProviderRef}';`),
  `${fixture.tenantAlpha}:${fixture.agentAlpha}`, "cross-tenant provider-reference collision preserves the original owner");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.conversation_transcripts
    WHERE surface='video' AND external_ref='${crossTenantProviderRef}';`), "1",
  "cross-tenant provider-reference collision cannot add a second transcript row");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_register_provider_transcript_service(
      '019f0000-0000-7000-8000-000000001101', '${fixture.tenantBeta}', '${fixture.agentAlpha}', 'video', 'provider-ref-cross-tenant'
    );
  `)), "service registration rejects a cross-tenant agent relationship");

  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.user_tenant_memberships (user_id, tenant_id, actor_id, role) VALUES
      ('${fixture.userBeta}', '${fixture.tenantBeta}', '${fixture.actorBeta}', 'tenant_admin');
  `), "deterministic authenticated membership fixtures");

  const inserts = Array.from({ length: 5 }, (_, index) => {
    const id = `019f0000-0000-7000-8000-${String(1200 + index).padStart(12, "0")}`;
    return `INSERT INTO public.conversation_transcripts (id, tenant_id, agent_id, surface, external_ref, turns, started_at)
      VALUES ('${id}', '${fixture.tenantAlpha}', '${fixture.agentAlpha}', 'chat', 'chat-${index}', '[]'::jsonb, now() - interval '${index} minutes');`;
  }).join("\n");
  assertSucceeded(runSql(databaseUrl, inserts), "transcript list fixtures");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.user_tenant_memberships WHERE user_id='${fixture.userAlpha}';`), "1");
  const limited = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, "SELECT public.portal_list_conversation_transcripts(null, 2);"));
  assert.equal(limited.length, 2, "p_limit must be applied before json aggregation");
  const listedAgentId = "019f0000-0000-7000-8000-000000001f01";
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.agents (tenant_id,id,name,role_type,status,disclosure_profile_id)
    VALUES ('${fixture.tenantAlpha}','${listedAgentId}','Transcript List Harness','sales','active','default');`),
  "deterministic transcript-list agent fixture");
  const orderedTranscriptIds = Array.from({ length: 205 }, (_, index) =>
    `019f0000-0000-7000-8000-${(0x3000 + index).toString(16).padStart(12, "0")}`,
  );
  // started_at e ancorado em now(), nunca num timestamp absoluto. A versao
  // anterior usava timestamptz '2026-08-14T00:00:00Z', o que transformou esta
  // fixture numa bomba-relogio: assertPortalTextPreviewAdmission envelhece UM
  // transcript para 31 dias e chama portal_purge_old_conversation_transcripts_service(30),
  // que e global e nao recebe tenant, entao esperava deleted=1. No dia em que
  // a data fixa completou 30 dias (2026-09-13, exatamente 30 dias depois de
  // 2026-08-14) estes 205 registros entraram na janela de expurgo junto e a
  // assercao virou 206 !== 1, sem ninguem ter mudado uma linha de codigo.
  // O offset de 1 segundo por indice preserva a ordenacao estrita que as
  // assercoes de cap e de ordem abaixo exigem; a idade em si e irrelevante
  // para o que esta fixture testa (limite de 200 linhas e ordem).
  const boundedListInserts = orderedTranscriptIds.map((id, index) => `INSERT INTO public.conversation_transcripts
    (id,tenant_id,agent_id,surface,external_ref,turns,started_at)
    VALUES ('${id}','${fixture.tenantAlpha}','${listedAgentId}','chat','list-bound-${index}',
      '[{"role":"user","content":"list fixture"}]'::jsonb,
      now()-interval '1 hour'+make_interval(secs=>${index}));`).join("\n");
  assertSucceeded(runSql(databaseUrl, boundedListInserts), "over-cap transcript list fixtures");
  const maxLimited = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_list_conversation_transcripts('${listedAgentId}',999);`));
  assert.equal(maxLimited.length, 200, "transcript list clamps limits before aggregation at 200 rows");
  assert.deepEqual(maxLimited.map((row) => row.id), orderedTranscriptIds.slice(-200).reverse(),
    "transcript list returns the deterministic newest-first window before aggregation");
  assert.ok(maxLimited.every((row) => row.turnCount === 1), "bounded transcript listing preserves per-row aggregate fields");
  const minimumLimited = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_list_conversation_transcripts('${listedAgentId}',0);`));
  assert.deepEqual(minimumLimited.map((row) => row.id), [orderedTranscriptIds.at(-1)],
    "transcript list clamps non-positive limits to a deterministic one-row window");
  const defaultLimited = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_list_conversation_transcripts('${listedAgentId}',null);`));
  assert.deepEqual(defaultLimited.map((row) => row.id), orderedTranscriptIds.slice(-50).reverse(),
    "transcript list applies the default limit before deterministic aggregation");
  const otherTenant = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userBeta, "SELECT public.portal_list_conversation_transcripts(null, 200);"));
  assert.equal(otherTenant.length, 0, "tenant beta cannot list tenant alpha transcripts");
}

async function assertProviderTranscriptConcurrency(databaseUrl) {
  const externalRef = "provider-ref-concurrent";
  const [first, second] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_register_provider_transcript_service(
        '019f0000-0000-7000-8000-000000001110', '${fixture.tenantAlpha}', '${fixture.agentAlpha}', 'video', '${externalRef}'
      );
    `)),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `
      SELECT public.portal_register_provider_transcript_service(
        '019f0000-0000-7000-8000-000000001111', '${fixture.tenantAlpha}', '${fixture.agentAlpha}', 'video', '${externalRef}'
      );
    `)),
  ]);
  assertSucceeded(first, "first concurrent provider transcript registration");
  assertSucceeded(second, "second concurrent provider transcript registration");
  const outcomes = [parseLastJson(first.stdout), parseLastJson(second.stdout)];
  assert.deepEqual(outcomes.map((value) => value.replayed).sort(), [false, true],
    "concurrent provider transcript registration produces one insert and one replay");
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.conversation_transcripts WHERE surface='video' AND external_ref='${externalRef}';`), "1");
}

function checkoutBeginSql({ intentId, tenantId, userId, plan = "piloto", expiresAt, basePrice = "price_BasePiloto", overagePrice = "price_OveragePiloto" }) {
  return `SELECT public.portal_begin_billing_checkout_intent_service(
    '${intentId}','${tenantId}','${userId}','${plan}','${basePrice}','${overagePrice}',false,
    49900,2500,'axtro_conversation_overage',null,
    'https://closer.axtroai.com/configuracoes?billing_success=1',
    'https://closer.axtroai.com/configuracoes?billing_error=cancelado','${expiresAt}'::timestamptz
  );`;
}

async function assertBillingCheckoutContract(databaseUrl) {
  const expiry = new Date(Date.now() + 60 * 60 * 1000);
  expiry.setMilliseconds(0);
  const expiresAt = expiry.toISOString();
  const alphaA = "019f0000-0000-7000-8000-000000001300";
  const alphaB = "019f0000-0000-7000-8000-000000001301";
  const begin = (input) => asRoleSql("service_role", null, checkoutBeginSql({ expiresAt, ...input }));
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
    VALUES('${fixture.userGamma}','${fixture.tenantGamma}','${fixture.actorGamma}','tenant_admin');`),
  "checkout tenant gamma membership fixture");

  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    checkoutBeginSql({ intentId: alphaA, tenantId: fixture.tenantAlpha, userId: fixture.userAlpha, expiresAt }))),
  "authenticated caller cannot invoke service-only checkout begin");
  assertFailed(runSql(databaseUrl, begin({ intentId: alphaA, tenantId: fixture.tenantAlpha, userId: fixture.userBeta })),
    "cross-tenant user cannot authorize checkout");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.user_tenant_memberships SET role='tenant_operator' WHERE user_id='${fixture.userAlpha}';`),
    "operator-role authorization fixture");
  assertFailed(runSql(databaseUrl, begin({ intentId: alphaA, tenantId: fixture.tenantAlpha, userId: fixture.userAlpha })),
    "tenant operator cannot authorize a billing checkout");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.user_tenant_memberships SET role='tenant_admin' WHERE user_id='${fixture.userAlpha}';`),
    "restore tenant administrator fixture");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, checkoutBeginSql({
    intentId: alphaA, tenantId: fixture.tenantAlpha, userId: fixture.userAlpha, expiresAt,
  }).replace("https://closer.axtroai.com/configuracoes?billing_success=1", "https://evil.example.test/configuracoes?billing_success=1"))),
  "checkout redirects are restricted to reviewed exact origins and paths");

  const [firstBegin, secondBegin] = await Promise.all([
    runSqlAsync(databaseUrl, begin({ intentId: alphaA, tenantId: fixture.tenantAlpha, userId: fixture.userAlpha })),
    runSqlAsync(databaseUrl, begin({ intentId: alphaB, tenantId: fixture.tenantAlpha, userId: fixture.userAlpha })),
  ]);
  assertSucceeded(firstBegin, "first concurrent checkout begin");
  assertSucceeded(secondBegin, "second concurrent checkout begin");
  const beginReceipts = [parseLastJson(firstBegin.stdout), parseLastJson(secondBegin.stdout)];
  assert.deepEqual(beginReceipts.map((row) => row.outcome).sort(), ["replayed", "reserved"]);
  assert.equal(new Set(beginReceipts.map((row) => row.checkoutIntentId)).size, 1, "same snapshot converges on one durable intent");
  const alphaIntent = beginReceipts[0].checkoutIntentId;
  assert.equal(beginReceipts[0].stripeIdempotencyKey, `billing:checkout:${alphaIntent.replaceAll("-", "")}`);
  assert.deepEqual(Object.keys(beginReceipts[0]).sort(), [
    "basePriceId", "baseUnitAmountCents", "cancelUrl", "checkoutIntentId", "checkoutUrl", "existingStripeCustomerId",
    "expiresAt", "meterEventName", "outcome", "overagePriceId", "overageUnitAmountCents", "planId", "state",
    "stripeIdempotencyKey", "stripeLivemode", "stripeSessionId", "successUrl",
  ].sort(), "begin returns the exact immutable application receipt");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_checkout_intents WHERE tenant_id='${fixture.tenantAlpha}';`), "1");
  const replayExpiry = new Date(expiry.getTime() + 60 * 60 * 1000).toISOString();
  const sameIdExpiryConflict = queryJson(databaseUrl, asRoleSql("service_role", null, checkoutBeginSql({
    intentId: alphaIntent, tenantId: fixture.tenantAlpha, userId: fixture.userAlpha, expiresAt: replayExpiry,
  })));
  assert.equal(sameIdExpiryConflict.outcome, "conflict", "same intent id requires the exact original request fingerprint");
  const expiryReplay = queryJson(databaseUrl, asRoleSql("service_role", null, checkoutBeginSql({
    intentId: "019f0000-0000-7000-8000-000000001305", tenantId: fixture.tenantAlpha,
    userId: fixture.userAlpha, expiresAt: replayExpiry,
  })));
  assert.equal(expiryReplay.outcome, "replayed", "a fresh retry id can recover the same active immutable checkout");
  assert.equal(expiryReplay.expiresAt, expiresAt, "fresh-id recovery returns the stored expiry");
  assert.equal(queryScalar(databaseUrl, `SELECT catalog_fingerprint ~ '^[0-9a-f]{64}$' AND request_fingerprint ~ '^[0-9a-f]{64}$'
    FROM public.billing_checkout_intents WHERE id='${alphaIntent}';`), "t", "SQL mints both canonical SHA-256 fingerprints");
  assertFailed(runSql(databaseUrl, `UPDATE public.billing_checkout_intents SET plan_id='escala' WHERE id='${alphaIntent}';`),
    "checkout catalog/request snapshots are immutable even to migration-owner DML");
  assert.equal(queryJson(databaseUrl, begin({
    intentId: "019f0000-0000-7000-8000-000000001302", tenantId: fixture.tenantAlpha, userId: fixture.userAlpha,
    plan: "crescimento", basePrice: "price_BaseCrescimento", overagePrice: "price_OverageCrescimento",
  })).outcome, "conflict", "a different immutable plan snapshot cannot share an open tenant intent");

  const [dispatchA, dispatchB] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_mark_billing_checkout_dispatched_service('${alphaIntent}');`)),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_mark_billing_checkout_dispatched_service('${alphaIntent}');`)),
  ]);
  assertSucceeded(dispatchA, "first checkout dispatch contender");
  assertSucceeded(dispatchB, "second checkout dispatch contender");
  const dispatchReceipts = [parseLastJson(dispatchA.stdout), parseLastJson(dispatchB.stdout)];
  assert.deepEqual(dispatchReceipts.sort((a,b) => Number(b.acquired)-Number(a.acquired)), [
    { acquired: true, state: "dispatched" }, { acquired: false, state: "unknown" },
  ], "only the dispatch winner receives provider-dispatch disposition");
  assert.equal(queryScalar(databaseUrl, `SELECT catalog_verified_at IS NOT NULL FROM public.billing_checkout_intents WHERE id='${alphaIntent}';`), "t");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.billing_checkout_intents SET state='unknown',updated_at=now() WHERE id='${alphaIntent}';`),
    "simulate an ambiguous process loss after the checkout dispatch fence");
  const unknownReplay = queryJson(databaseUrl, begin({
    intentId: "019f0000-0000-7000-8000-000000001303", tenantId: fixture.tenantAlpha, userId: fixture.userAlpha,
  }));
  assert.equal(unknownReplay.outcome, "replayed");
  assert.equal(unknownReplay.state, "unknown");
  assert.equal(unknownReplay.checkoutIntentId, alphaIntent);
  assert.equal(unknownReplay.stripeIdempotencyKey, `billing:checkout:${alphaIntent.replaceAll("-", "")}`,
    "an exact unknown recovery preserves the original Stripe idempotency key");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_billing_checkout_intent_service('${alphaIntent}','not_dispatched');`)),
  "post-dispatch checkout cannot be released");

  const alphaSession = "cs_test_checkout_alpha";
  const bindAlpha = `SELECT public.portal_bind_billing_checkout_session_service('${alphaIntent}','${alphaSession}',
    'https://checkout.stripe.com/c/pay/${alphaSession}','${expiresAt}'::timestamptz);`;
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, bindAlpha)), { bound: true, state: "bound" });
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, bindAlpha)), { bound: true, state: "bound" });
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, bindAlpha.replace(alphaSession, "cs_test_checkout_other"))),
    "a bound intent rejects a different Stripe session");

  const checkoutAt = new Date().toISOString();
  const checkoutAlphaSql = `SELECT public.portal_apply_billing_checkout_event_service(
    'evt_checkout_alpha','checkout.session.completed','${checkoutAt}'::timestamptz,'${alphaIntent}','${alphaSession}',
    '${fixture.tenantAlpha}','piloto','cus_CheckoutAlpha','sub_CheckoutAlpha','paid');`;
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, checkoutAlphaSql)), { applied: true, replayed: false, state: "completed" });
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, checkoutAlphaSql)), { applied: false, replayed: true, state: "completed" });
  const subAt = new Date(Date.now() + 1000).toISOString();
  const subAlphaSql = `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_alpha','customer.subscription.created','${subAt}'::timestamptz,'${fixture.tenantAlpha}','piloto','active',
    'cus_CheckoutAlpha','sub_CheckoutAlpha','${checkoutAt}'::timestamptz,'${expiresAt}'::timestamptz,'${alphaIntent}');`;
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, subAlphaSql)), { outcome: "applied", applied: true, replayed: false });
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, subAlphaSql)), { outcome: "replayed", applied: false, replayed: true });
  const activeSubscriptionBlock = queryJson(databaseUrl, begin({
    intentId: "019f0000-0000-7000-8000-000000001304", tenantId: fixture.tenantAlpha, userId: fixture.userAlpha,
  }));
  assert.equal(activeSubscriptionBlock.outcome, "blocked_unknown", "any nonterminal tenant subscription blocks a new checkout");
  assert.equal(activeSubscriptionBlock.checkoutIntentId, null, "blocked checkout does not disclose another immutable intent snapshot");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_alpha_stale','customer.subscription.updated','${checkoutAt}'::timestamptz,'${fixture.tenantAlpha}','piloto','past_due',
    'cus_CheckoutAlpha','sub_CheckoutAlpha',null,null,null);`)).outcome, "ignored_stale");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_alpha_conflict','customer.subscription.created','${new Date(Date.now() + 2000).toISOString()}'::timestamptz,'${fixture.tenantAlpha}','crescimento','active',
    'cus_CheckoutAlpha2','sub_CheckoutAlpha2',null,null,null);`)).outcome, "duplicate_subscription_conflict");

  const betaReleased = "019f0000-0000-7000-8000-000000001310";
  assert.equal(queryJson(databaseUrl, begin({ intentId: betaReleased, tenantId: fixture.tenantBeta, userId: fixture.userBeta })).outcome, "reserved");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_billing_checkout_intent_service('${betaReleased}','catalog_preflight_failed');`)), { released: true, state: "released" });
  const betaIntent = "019f0000-0000-7000-8000-000000001311";
  assert.equal(queryJson(databaseUrl, begin({ intentId: betaIntent, tenantId: fixture.tenantBeta, userId: fixture.userBeta })).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${betaIntent}');`)).acquired, true);
  const betaSession = "cs_test_checkout_beta";
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_bind_billing_checkout_session_service(
    '${betaIntent}','${alphaSession}','https://checkout.stripe.com/c/pay/${alphaSession}','${expiresAt}'::timestamptz);`)),
  "a Stripe checkout session id is globally owned by exactly one tenant intent");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_bind_billing_checkout_session_service(
    '${betaIntent}','${betaSession}','https://checkout.stripe.com/c/pay/${betaSession}','${expiresAt}'::timestamptz);`)).bound, true);
  const betaSubAt = new Date(Date.now() + 2000).toISOString();
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_beta_first','customer.subscription.created','${betaSubAt}'::timestamptz,'${fixture.tenantBeta}','piloto','active',
    'cus_CheckoutBeta','sub_CheckoutBeta','${checkoutAt}'::timestamptz,'${expiresAt}'::timestamptz,'${betaIntent}');`)).outcome, "applied",
  "subscription-before-checkout binds and completes the durable intent");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_billing_checkout_event_service(
    'evt_checkout_beta_late','checkout.session.completed',now(),'${betaIntent}','${betaSession}','${fixture.tenantBeta}',
    'piloto','cus_CheckoutBeta','sub_CheckoutBeta','paid');`)), { applied: false, replayed: false, state: "completed" },
  "checkout confirmation after subscription never duplicates the subscription");

  const betaCanceledAt = new Date(Date.now() + 3000).toISOString();
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_beta_cancel','customer.subscription.deleted','${betaCanceledAt}'::timestamptz,'${fixture.tenantBeta}','piloto','canceled',
    'cus_CheckoutBeta','sub_CheckoutBeta',null,null,null);`)).outcome, "applied", "legacy same-sub updates remain monotonic without a checkout id");

  const conflictingIntent = "019f0000-0000-7000-8000-000000001312";
  assert.equal(queryJson(databaseUrl, begin({ intentId: conflictingIntent, tenantId: fixture.tenantBeta, userId: fixture.userBeta })).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${conflictingIntent}');`)).acquired, true);
  const conflictingSession = "cs_test_checkout_beta_conflict";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_bind_billing_checkout_session_service(
    '${conflictingIntent}','${conflictingSession}','https://checkout.stripe.com/c/pay/${conflictingSession}','${expiresAt}'::timestamptz);`)).bound, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_billing_checkout_event_service(
    'evt_checkout_beta_conflict','checkout.session.completed','${new Date(Date.now() + 4000).toISOString()}'::timestamptz,
    '${conflictingIntent}','${conflictingSession}','${fixture.tenantBeta}','piloto','cus_CheckoutBeta2','sub_CheckoutBeta2','paid');`)).state, "completed");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_beta_reactivated','customer.subscription.updated','${new Date(Date.now() + 5000).toISOString()}'::timestamptz,
    '${fixture.tenantBeta}','piloto','active','cus_CheckoutBeta','sub_CheckoutBeta',null,null,null);`)).outcome, "applied");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_beta_duplicate','customer.subscription.created','${new Date(Date.now() + 6000).toISOString()}'::timestamptz,
    '${fixture.tenantBeta}','piloto','active','cus_CheckoutBeta2','sub_CheckoutBeta2',null,null,'${conflictingIntent}');`)).outcome,
  "duplicate_subscription_conflict", "a live different subscription yields an explicit safe receipt");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.billing_checkout_intents WHERE id='${conflictingIntent}';`), "conflict",
    "the incoming checkout intent is durably fenced after duplicate-subscription conflict");

  const terminalAgainAt = new Date(Date.now() + 7000).toISOString();
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_beta_cancel_again','customer.subscription.deleted','${terminalAgainAt}'::timestamptz,
    '${fixture.tenantBeta}','piloto','canceled','cus_CheckoutBeta','sub_CheckoutBeta',null,null,null);`)).outcome, "applied");
  const replacementIntent = "019f0000-0000-7000-8000-000000001313";
  assert.equal(queryJson(databaseUrl, begin({ intentId: replacementIntent, tenantId: fixture.tenantBeta, userId: fixture.userBeta })).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${replacementIntent}');`)).acquired, true);
  const replacementSession = "cs_test_checkout_beta_replacement";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_bind_billing_checkout_session_service(
    '${replacementIntent}','${replacementSession}','https://checkout.stripe.com/c/pay/${replacementSession}','${expiresAt}'::timestamptz);`)).bound, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_billing_checkout_event_service(
    'evt_checkout_beta_replacement','checkout.session.completed','${new Date(Date.now() + 8000).toISOString()}'::timestamptz,
    '${replacementIntent}','${replacementSession}','${fixture.tenantBeta}','piloto','cus_CheckoutBeta3','sub_CheckoutBeta3','paid');`)).state, "completed");
  const replacementAt = new Date(Date.now() + 9000).toISOString();
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_beta_replacement','customer.subscription.created','${replacementAt}'::timestamptz,
    '${fixture.tenantBeta}','piloto','active','cus_CheckoutBeta3','sub_CheckoutBeta3',null,null,'${replacementIntent}');`)).outcome,
  "applied", "a terminal subscription can be replaced only by its exact completed checkout intent");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_sub_beta_late_old','customer.subscription.deleted','${new Date(Date.now() + 8500).toISOString()}'::timestamptz,
    '${fixture.tenantBeta}','piloto','canceled','cus_CheckoutBeta','sub_CheckoutBeta',null,null,null);`)).outcome,
  "ignored_superseded_subscription", "a late superseded subscription event cannot overwrite the replacement");
  assert.equal(queryScalar(databaseUrl, `SELECT stripe_subscription_id FROM public.tenant_subscriptions WHERE tenant_id='${fixture.tenantBeta}';`), "sub_CheckoutBeta3");

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, checkoutAlphaSql.replace("evt_checkout_alpha", "evt_global_reuse").replace(fixture.tenantAlpha, fixture.tenantBeta))),
    "cross-tenant checkout tuple is rejected");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_checkout_alpha','customer.subscription.updated',now(),'${fixture.tenantBeta}','piloto','active',
    'cus_CheckoutBeta','sub_CheckoutBeta',null,null,null);`)), "a global event id cannot be reused across event kinds or tenants");
  assertFailed(runSql(databaseUrl, "UPDATE public.billing_stripe_event_receipts SET event_type=event_type WHERE event_id='evt_checkout_alpha';"),
    "Stripe event receipts are append-only");
  assertSucceeded(runSql(databaseUrl, `DELETE FROM public.tenant_subscriptions
    WHERE tenant_id IN ('${fixture.tenantAlpha}','${fixture.tenantBeta}');`),
  "isolate checkout subscription fixtures from later provider-budget scenarios");
}

async function assertBillingCheckoutP1Hardening(databaseUrl) {
  const expiry = new Date(Date.now() + 60 * 60 * 1000);
  expiry.setMilliseconds(0);
  const expiresAt = expiry.toISOString();
  const begin = (intentId) => queryJson(databaseUrl, asRoleSql("service_role", null, checkoutBeginSql({
    intentId, tenantId: fixture.tenantGamma, userId: fixture.userGamma, expiresAt,
  })));
  const service = (sql) => asRoleSql("service_role", null, sql);
  const eventBase = Date.now();
  const eventAt = (offsetSeconds) => new Date(eventBase + offsetSeconds * 1000).toISOString();
  const ageReservedIntent = (intentId) => assertSucceeded(runSql(databaseUrl, `BEGIN;
    ALTER TABLE public.billing_checkout_intents DISABLE TRIGGER billing_checkout_intents_immutable_snapshot;
    UPDATE public.billing_checkout_intents
      SET expires_at=date_trunc('second',statement_timestamp()+interval '29 minutes')
      WHERE id='${intentId}';
    ALTER TABLE public.billing_checkout_intents ENABLE TRIGGER billing_checkout_intents_immutable_snapshot;
    COMMIT;`), `age reserved checkout ${intentId} below the dispatch safety floor`);

  const dispatchExpiredIntent = "019f0000-0000-7000-8000-000000001320";
  assert.equal(begin(dispatchExpiredIntent).outcome, "reserved");
  ageReservedIntent(dispatchExpiredIntent);
  assert.deepEqual(queryJson(databaseUrl, service(
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${dispatchExpiredIntent}');`)),
  { acquired: false, state: "released" }, "dispatch revalidates the 30-minute provider safety floor");
  assert.equal(queryScalar(databaseUrl, `SELECT state||':'||release_evidence FROM public.billing_checkout_intents
    WHERE id='${dispatchExpiredIntent}';`), "released:not_dispatched");

  const staleIntent = "019f0000-0000-7000-8000-000000001321";
  const recoveredIntent = "019f0000-0000-7000-8000-000000001322";
  assert.equal(begin(staleIntent).outcome, "reserved");
  ageReservedIntent(staleIntent);
  assert.equal(begin(staleIntent).outcome, "replayed",
    "same-id replay uses the exact immutable request fingerprint even after the reserved row ages");
  const recovered = begin(recoveredIntent);
  assert.equal(recovered.outcome, "reserved",
    "fresh-id recovery releases an aged pre-dispatch reservation and creates the replacement atomically");
  assert.equal(recovered.checkoutIntentId, recoveredIntent);
  assert.equal(queryScalar(databaseUrl, `SELECT state||':'||release_evidence FROM public.billing_checkout_intents
    WHERE id='${staleIntent}';`), "released:not_dispatched");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_checkout_intents
    WHERE tenant_id='${fixture.tenantGamma}' AND state IN ('reserved','dispatched','bound','unknown');`), "1");
  assert.deepEqual(queryJson(databaseUrl, service(
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${recoveredIntent}');`)),
  { acquired: true, state: "dispatched" });

  const webhookSession = "cs_test_checkout_gamma_webhook_first";
  const webhookUrl = `https://checkout.stripe.com/c/pay/${webhookSession}`;
  const webhookEventAt = eventAt(1);
  const webhookSql = `SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_checkout_concurrent','checkout.session.completed','${webhookEventAt}'::timestamptz,
    '${recoveredIntent}','${webhookSession}','${fixture.tenantGamma}','piloto',
    'cus_GammaWebhook','sub_GammaWebhook','paid');`;
  const [webhookFirst, webhookSecond] = await Promise.all([
    runSqlAsync(databaseUrl, service(webhookSql)),
    runSqlAsync(databaseUrl, service(webhookSql)),
  ]);
  assertSucceeded(webhookFirst, "first identical signed checkout event contender");
  assertSucceeded(webhookSecond, "second identical signed checkout event contender");
  const webhookReceipts = [parseLastJson(webhookFirst.stdout), parseLastJson(webhookSecond.stdout)];
  assert.equal(webhookReceipts.filter((receipt) => receipt.applied && !receipt.replayed && receipt.state === "completed").length, 1);
  assert.equal(webhookReceipts.filter((receipt) => !receipt.applied && receipt.replayed && receipt.state === "completed").length, 1,
    "identical event concurrency commits once and replays the durable receipt once");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.billing_stripe_event_receipts WHERE event_id='evt_gamma_checkout_concurrent';"), "1");
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_bind_billing_checkout_session_service(
    '${recoveredIntent}','${webhookSession}','${webhookUrl}','${expiresAt}'::timestamptz);`)),
  { bound: true, state: "completed" }, "provider bind after webhook completion persists redirect evidence without state regression");
  assert.equal(queryScalar(databaseUrl, `SELECT state='completed' AND checkout_url='${webhookUrl}' AND bound_at IS NOT NULL
    FROM public.billing_checkout_intents WHERE id='${recoveredIntent}';`), "t");

  assert.equal(queryJson(databaseUrl, service(`SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_gamma_subscription_initial','customer.subscription.created','${eventAt(2)}'::timestamptz,
    '${fixture.tenantGamma}','piloto','active','cus_GammaWebhook','sub_GammaWebhook',null,null,'${recoveredIntent}');`)).outcome, "applied");
  assert.equal(queryJson(databaseUrl, service(`SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_gamma_subscription_cancel','customer.subscription.deleted','${eventAt(3)}'::timestamptz,
    '${fixture.tenantGamma}','piloto','canceled','cus_GammaWebhook','sub_GammaWebhook',null,null,null);`)).outcome, "applied");

  const reverseIntent = "019f0000-0000-7000-8000-000000001323";
  const reverseSession = "cs_test_checkout_gamma_reverse";
  assert.equal(begin(reverseIntent).outcome, "reserved");
  assert.deepEqual(queryJson(databaseUrl, service(
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${reverseIntent}');`)), { acquired: true, state: "dispatched" });
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_bind_billing_checkout_session_service(
    '${reverseIntent}','${reverseSession}','https://checkout.stripe.com/c/pay/${reverseSession}','${expiresAt}'::timestamptz);`)),
  { bound: true, state: "bound" });
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_gamma_reverse_subscription','customer.subscription.created','${eventAt(4)}'::timestamptz,
    '${fixture.tenantGamma}','piloto','active','cus_GammaReverse','sub_GammaReverse',null,null,'${reverseIntent}');`)),
  { outcome: "applied", applied: true, replayed: false },
  "a signed subscription event can replace a terminal subscription from an exactly bound checkout intent");
  assert.equal(queryScalar(databaseUrl, `SELECT state='completed' AND stripe_customer_id='cus_GammaReverse'
    AND stripe_subscription_id='sub_GammaReverse' FROM public.billing_checkout_intents WHERE id='${reverseIntent}';`), "t",
  "reverse-order resubscribe completes the bound intent in the same transaction");

  const tieAt = eventAt(5);
  assert.equal(queryJson(databaseUrl, service(`SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_gamma_tie_z','customer.subscription.deleted','${tieAt}'::timestamptz,
    '${fixture.tenantGamma}','piloto','canceled','cus_GammaReverse','sub_GammaReverse',null,null,null);`)).outcome, "applied");
  assert.equal(queryJson(databaseUrl, service(`SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_gamma_tie_a','customer.subscription.updated','${tieAt}'::timestamptz,
    '${fixture.tenantGamma}','piloto','active','cus_GammaReverse','sub_GammaReverse',null,null,null);`)).outcome, "ignored_stale",
  "equal Stripe timestamps use event id as a deterministic monotonic tie-break");
  assert.equal(queryScalar(databaseUrl, `SELECT status||':'||last_event_id FROM public.tenant_subscriptions
    WHERE tenant_id='${fixture.tenantGamma}';`), "canceled:evt_gamma_tie_z");

  assertFailed(runSql(databaseUrl, service(`SELECT public.portal_apply_tenant_subscription_event_service(
    'evt_gamma_foreign_subscription','customer.subscription.updated','${eventAt(6)}'::timestamptz,
    '${fixture.tenantGamma}','piloto','active','cus_CheckoutAlpha','sub_CheckoutAlpha',null,null,null);`)),
  "a globally owned Stripe subscription cannot be claimed by another tenant's subscription writer");

  const unpaidIntent = "019f0000-0000-7000-8000-000000001324";
  const unpaidSession = "cs_test_checkout_gamma_unpaid";
  assert.equal(begin(unpaidIntent).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, service(
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${unpaidIntent}');`)).acquired, true);
  assertFailed(runSql(databaseUrl, service(`SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_checkout_foreign_sub','checkout.session.completed','${eventAt(7)}'::timestamptz,
    '${unpaidIntent}','${unpaidSession}','${fixture.tenantGamma}','piloto','cus_CheckoutAlpha','sub_CheckoutAlpha','paid');`)),
  "checkout ingestion enforces the same global Stripe subscription ownership fence");
  const completedUnpaidSql = `SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_completed_unpaid','checkout.session.completed','${eventAt(8)}'::timestamptz,
    '${unpaidIntent}','${unpaidSession}','${fixture.tenantGamma}','piloto','cus_GammaUnpaid','sub_GammaUnpaid','unpaid');`;
  assert.deepEqual(queryJson(databaseUrl, service(completedUnpaidSql)), { applied: true, replayed: false, state: "unknown" },
    "checkout.session.completed with unpaid disposition remains recoverable unknown");
  assert.deepEqual(queryJson(databaseUrl, service(completedUnpaidSql)), { applied: false, replayed: true, state: "unknown" });
  assertFailed(runSql(databaseUrl, service(completedUnpaidSql.replace("'unpaid'", "'paid'"))),
    "same Stripe event id rejects any payload fingerprint mismatch");
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_async_unpaid','checkout.session.async_payment_succeeded','${eventAt(9)}'::timestamptz,
    '${unpaidIntent}','${unpaidSession}','${fixture.tenantGamma}','piloto','cus_GammaUnpaid','sub_GammaUnpaid','unpaid');`)),
  { applied: true, replayed: false, state: "unknown" }, "async success requires paid or no_payment_required evidence");
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_async_paid','checkout.session.async_payment_succeeded','${eventAt(10)}'::timestamptz,
    '${unpaidIntent}','${unpaidSession}','${fixture.tenantGamma}','piloto','cus_GammaUnpaid','sub_GammaUnpaid','paid');`)),
  { applied: true, replayed: false, state: "completed" });
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_late_failure','checkout.session.async_payment_failed','${eventAt(11)}'::timestamptz,
    '${unpaidIntent}','${unpaidSession}','${fixture.tenantGamma}','piloto','cus_GammaUnpaid','sub_GammaUnpaid',null);`)),
  { applied: false, replayed: false, state: "expired" },
  "a late signed failure reports its event disposition without regressing a completed checkout");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.billing_checkout_intents WHERE id='${unpaidIntent}';`), "completed");

  const failedIntent = "019f0000-0000-7000-8000-000000001325";
  const failedSession = "cs_test_checkout_gamma_failed";
  assert.equal(begin(failedIntent).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, service(
    `SELECT public.portal_mark_billing_checkout_dispatched_service('${failedIntent}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, service(`SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_failed_pending','checkout.session.completed','${eventAt(12)}'::timestamptz,
    '${failedIntent}','${failedSession}','${fixture.tenantGamma}','piloto','cus_GammaFailed','sub_GammaFailed','unpaid');`)).state, "unknown");
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_apply_billing_checkout_event_service(
    'evt_gamma_failed_terminal','checkout.session.async_payment_failed','${eventAt(13)}'::timestamptz,
    '${failedIntent}','${failedSession}','${fixture.tenantGamma}','piloto','cus_GammaFailed','sub_GammaFailed',null);`)),
  { applied: true, replayed: false, state: "expired" });
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.billing_checkout_intents WHERE id='${failedIntent}';`), "expired");
  const afterFailureIntent = "019f0000-0000-7000-8000-000000001326";
  assert.equal(begin(afterFailureIntent).outcome, "reserved", "a signed terminal failure permits a new checkout intent");
  assert.deepEqual(queryJson(databaseUrl, service(`SELECT public.portal_release_billing_checkout_intent_service(
    '${afterFailureIntent}','not_dispatched');`)), { released: true, state: "released" });

  assertFailed(runSql(databaseUrl, `INSERT INTO public.billing_stripe_event_receipts(
    event_id,event_type,event_created_at,tenant_id,payload_fingerprint,receipt_kind,receipt_state,receipt_applied)
    VALUES('evt_gamma_invalid_shape','checkout.session.expired',now(),'${fixture.tenantGamma}',repeat('a',64),'checkout','expired',false);`),
  "relational receipt checks reject checkout receipts without their required intent and session tuple");
  assertSucceeded(runSql(databaseUrl, `DELETE FROM public.tenant_subscriptions WHERE tenant_id='${fixture.tenantGamma}';`),
    "isolate checkout hardening subscription fixture from later reservation scenarios");
}

function assertUsageSummaryLedgerTotals(databaseUrl) {
  const fixtureIds = [
    "019f0000-0000-7000-8000-000000001130",
    "019f0000-0000-7000-8000-000000001131",
    "019f0000-0000-7000-8000-000000001132",
  ];
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.user_tenant_memberships(user_id,tenant_id,actor_id,role)
    VALUES ('${fixture.userDelta}','${fixture.tenantDelta}','${fixture.actorDelta}','tenant_admin');
    INSERT INTO public.cost_events
    (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at,rate_card_ref,rate_card_as_of) VALUES
    ('${fixture.tenantDelta}','${fixtureIds[0]}','tavus','harness.summary.tavus','conversation',1,3.7,3.7,'estimated',now(),'harness.tavus','2026-08-13T00:00:00Z'),
    ('${fixture.tenantDelta}','${fixtureIds[1]}','recall','harness.summary.recall','flat',1.5,0.5,0.75,'estimated',now(),'harness.recall','2026-08-13T00:00:00Z'),
    ('${fixture.tenantGamma}','${fixtureIds[2]}','recall','harness.summary.other_tenant','flat',1,9.9,9.9,'estimated',now(),'harness.other','2026-08-13T00:00:00Z');`),
  "usage summary mixed-provider fixtures");
  const summary = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userDelta, "SELECT public.portal_usage_summary();"));
  assert.equal(summary.total_cost_usd_today, 4.45, "today total sums Tavus and Recall ledger amounts");
  assert.equal(summary.total_cost_usd_7d, 4.45, "7d total sums every in-tenant ledger unit");
  assert.equal(summary.cost_precision, "mixed_estimated_provider_reported");
  assert.equal(summary.conversations_today, 1, "legacy conversation count remains compatible");
  assert.equal(summary.video_cost_floor_usd_today, 0.175, "legacy video floor remains available during UI cutover");
  assert.equal(summary.services_7d.find((row) => row.service === "harness.summary.recall")?.quantity, 1.5,
    "services_7d preserves numeric quantities without bigint coercion");
  assert.equal(summary.services_7d.some((row) => row.service === "harness.summary.other_tenant"), false,
    "usage summary never aggregates another tenant's costs");
}

function assertKnowledgeSourceDeletionRetention(databaseUrl) {
  const sourceId = "019f0000-0000-7000-8000-000000001120";
  const reservationId = "019f0000-0000-7000-8000-000000001121";
  const costEventId = "019f0000-0000-7000-8000-000000001122";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.knowledge_sources(tenant_id,id,source_type,display_name,data_classification,status)
    VALUES ('${fixture.tenantAlpha}','${sourceId}','document','Deletion retention fixture','internal','disabled');
  `), "knowledge source deletion fixture");
  const reserved = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_begin_ai_usage_reservation_service(
      '${reservationId}','${costEventId}','${fixture.tenantAlpha}',null,'${sourceId}',
      'ai:knowledge_ingestion_embedding:deletion-retention','knowledge_ingestion_embedding',20000,0,0.01
    );
  `));
  assert.equal(reserved.outcome, "reserved");
  const deleted = queryJson(databaseUrl, asRoleSql("authenticated", fixture.userAlpha,
    `SELECT public.portal_delete_knowledge_source('${sourceId}');`));
  assert.equal(deleted.ok, true, "source deletion remains available after an attributable AI reservation");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.knowledge_sources WHERE tenant_id='${fixture.tenantAlpha}' AND id='${sourceId}';`), "0");
  assert.equal(queryScalar(databaseUrl, `SELECT source_id IS NULL FROM public.ai_usage_reservations WHERE id='${reservationId}';`), "t",
    "financial reservation retains minimized evidence without retaining the deleted source identity");
}

async function assertReservationContract(databaseUrl) {
  const reservationTable = queryRows(databaseUrl, `
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'provider_effect_reservations'
    ORDER BY ordinal_position;
  `);
  assert.ok(reservationTable.includes("tenant_id"));
  assert.ok(reservationTable.includes("idempotency_key"));
  assert.ok(reservationTable.includes("state"));
  assert.ok(reservationTable.includes("provider_ref"));

  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenant_subscriptions
      (id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
    VALUES ('019f0000-0000-7000-8000-000000004099','${fixture.tenantGamma}','cus_HarnessGammaRate','sub_HarnessGammaRate','piloto','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
  `), "rate-card reservation subscription fixture");

  const rateCard = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantGamma, fixture.agentGamma, "tavus-rate-card", "019f0000-0000-7000-8000-000000002099", "019f0000-0000-7000-8000-000000003099")));
  assert.equal(Number(rateCard.estimatedCostUsd), 3.7, "600s Tavus reservation uses the conservative USD .37/min published overage");
  assert.equal(queryScalar(databaseUrl, "SELECT cost_rate_card_ref FROM public.provider_effect_reservations WHERE id='019f0000-0000-7000-8000-000000002099';"),
    "tavus.cvi_overage.max_published_0_37_per_minute_2026_08_13");

  const reserveFunction = queryScalar(databaseUrl, `
    SELECT p.oid::regprocedure::text
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'portal_begin_provider_effect_service'
    LIMIT 1;
  `);
  assert.notEqual(reserveFunction, "", "0040 must expose a reservation RPC");

  const providerReservationsBeforeInvalidUuid = queryScalar(databaseUrl, "SELECT count(*) FROM public.provider_effect_reservations;");
  const providerCostsBeforeInvalidUuid = queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events;");
  for (const [label, reservationId, costEventId] of [
    ["reservation id", "11111111-1111-4111-8111-111111111111", "019f0000-0000-7000-8000-000000003941"],
    ["cost event id", "019f0000-0000-7000-8000-000000002941", "11111111-1111-4111-8111-111111111111"],
  ]) {
    assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
      fixture.tenantGamma, fixture.agentGamma, `provider-invalid-uuid-${label}`, reservationId, costEventId,
    ))), `provider reservation rejects UUIDv4 ${label}`);
  }
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.provider_effect_reservations;"), providerReservationsBeforeInvalidUuid,
    "UUIDv4 provider reservation inputs write zero reservation rows");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events;"), providerCostsBeforeInvalidUuid,
    "UUIDv4 provider reservation inputs write zero cost rows");

  // The exact application call is asserted once against the ADR-036 RPC
  // signature. Two independent psql connections start together so the
  // database, not an in-process mutex, chooses the single cap winner.
  assertTrialCapFailsClosed(databaseUrl);
  assertSucceeded(runSql(databaseUrl, dailyCostFixturesSql(19)), "daily cap concurrency fixtures");
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenant_subscriptions
      (id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
    VALUES ('019f0000-0000-7000-8000-000000004100','${fixture.tenantAlpha}','cus_HarnessAlpha','sub_HarnessAlpha','escala','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
  `), "active Scale fixture makes the daily bucket the limiting cap");
  const reserveSql = reservationInvocationSql(
    fixture.tenantAlpha, fixture.agentAlpha, "parallel-a",
    "019f0000-0000-7000-8000-000000002001", "019f0000-0000-7000-8000-000000003001",
  );
  const reserveSqlTwo = reservationInvocationSql(
    fixture.tenantAlpha, fixture.agentAlpha, "parallel-b",
    "019f0000-0000-7000-8000-000000002002", "019f0000-0000-7000-8000-000000003002",
  );
  const [first, second] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, reserveSql)),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, reserveSqlTwo)),
  ]);
  assertSucceeded(first, "first concurrent provider reservation");
  assertSucceeded(second, "second concurrent provider reservation");
  const outcomes = [parseLastJson(first.stdout), parseLastJson(second.stdout)].map((value) => value.outcome ?? value.status).sort();
  assert.deepEqual(outcomes, ["capped", "reserved"], "daily cap one must produce exactly one durable winner");

  const winningReservationId = firstOutcome(first.stdout) === "reserved" ? "019f0000-0000-7000-8000-000000002001" : "019f0000-0000-7000-8000-000000002002";
  const winningKey = firstOutcome(first.stdout) === "reserved" ? "parallel-a" : "parallel-b";
  const replay = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantAlpha, fixture.agentAlpha, winningKey,
    "019f0000-0000-7000-8000-000000002009", "019f0000-0000-7000-8000-000000003009",
  )));
  assert.ok(["replayed", "reserved"].includes(replay.outcome ?? replay.status), "same idempotency key replays its reservation");
  assert.equal(replay.reservationId, winningReservationId, "fresh proposed UUIDs never replace the stable replay identities");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_provider_effect_service(
    '019f0000-0000-7000-8000-000000002008','019f0000-0000-7000-8000-000000003008','${fixture.tenantAlpha}','${fixture.agentAlpha}','${winningKey}',
    'tavus','tavus_conversation','tavus_video_daily',null,'conflicting_meter_event',600
  );`)), "same idempotency key rejects a conflicting meter contract");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_provider_effect_service(
    '019f0000-0000-7000-8000-000000002007','019f0000-0000-7000-8000-000000003007','${fixture.tenantAlpha}','${fixture.agentAlpha}','unsafe-related-ref',
    'recall','recall_bot','recall_bot_active','https://meet.example.test/credential','axtro_conversation_overage',null
  );`)), "durable provider reservations reject raw credential-bearing URLs");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.provider_effect_reservations WHERE tenant_id = '${fixture.tenantAlpha}' AND idempotency_key IN ('parallel-a','parallel-b');`), "1");

  const unknownRpc = queryScalar(databaseUrl, `
    SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'portal%provider%unknown%service' ORDER BY 1 LIMIT 1;
  `);
  assert.notEqual(unknownRpc, "", "0040 must expose an unknown-outcome transition");
  assertUnknownBarrier(databaseUrl);
  assertGlobalProviderReferenceOwnership(databaseUrl);
  assertFinalizeRollbackAndIdempotency(databaseUrl);
  assertBillingUsageLifecycle(databaseUrl);
  assertActivationBillingSnapshotRollover(databaseUrl);
  await assertConcurrentActivationOrdinal(databaseUrl);
  await assertTerminalActivationRace(databaseUrl);
}

function assertGlobalProviderReferenceOwnership(databaseUrl) {
  const firstReservation = "019f0000-0000-7000-8000-000000002027";
  const secondReservation = "019f0000-0000-7000-8000-000000002028";
  const sharedProviderRef = "recall-provider-ref-global-owner";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantGamma, fixture.agentGamma, "provider-ref-owner-a", firstReservation,
    "019f0000-0000-7000-8000-000000003027", "recall",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantBeta, fixture.agentBeta, "provider-ref-owner-b", secondReservation,
    "019f0000-0000-7000-8000-000000003028", "recall",
  ))).outcome, "reserved");
  for (const reservationId of [firstReservation, secondReservation]) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');`)).acquired, true);
  }
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${firstReservation}','${sharedProviderRef}',null,null);`)).committed, true);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${secondReservation}','${sharedProviderRef}',null,null);`)),
  "one provider effect reference cannot be committed for a second tenant");
  assert.equal(queryScalar(databaseUrl, `SELECT state||':'||coalesce(provider_ref,'') FROM public.provider_effect_reservations WHERE id='${secondReservation}';`), "provider_in_flight:",
  "the ownership conflict rolls back without linking or committing the foreign effect");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.cost_events WHERE id='019f0000-0000-7000-8000-000000003028';`), "0");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reconcile_provider_effect_service(
    '019f0000-0000-7000-8000-000000003029','${secondReservation}','reconciliation_absent','recall_lookup_absent_global_owner_b'
  );`)), "t");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_provider_effect_service('${firstReservation}');`)), "t");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_void_unleased_billing_usage_service('${firstReservation}','provider_ref_ownership_fixture');`)), "t",
  "the ownership fixture closes its held delivery state without removing provider cost evidence");
}

function assertTrialCapFailsClosed(databaseUrl) {
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenant_subscriptions
      (id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
    VALUES ('019f0000-0000-7000-8000-000000004098','${fixture.tenantBeta}','cus_HarnessBetaTrial','sub_HarnessBetaTrial','piloto','trialing',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
    ${Array.from({ length: 6 }, (_, index) => {
    const id = `019f0000-0000-7000-8000-${String(4500 + index).padStart(12, "0")}`;
    return `INSERT INTO public.cost_events (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
      VALUES ('${fixture.tenantBeta}','${id}','tavus','trial.cap.fixture','conversation',1,0,0,'estimated',now());`;
  }).join("\n")}`), "controlled trial cap fixtures");
  const held = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(
      fixture.tenantBeta, fixture.agentBeta, "trial-held-case",
      "019f0000-0000-7000-8000-000000002030", "019f0000-0000-7000-8000-000000003030",
    )));
  assert.equal(held.outcome, "reserved", "the final included Pilot trial slot is held before provider dispatch");
  const result = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(
      fixture.tenantBeta, fixture.agentBeta, "trial-cap-case",
      "019f0000-0000-7000-8000-000000002031", "019f0000-0000-7000-8000-000000003031",
    )));
  assert.equal(result.outcome, "capped");
  assert.equal(result.bucket, "tavus_monthly_trial");
  assert.equal(result.cap, 7);
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.provider_effect_reservations WHERE id='019f0000-0000-7000-8000-000000002031';"), "0");
}

function assertProviderCommitPeriodBoundary(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000002450";
  const costEventId = "019f0000-0000-7000-8000-000000003450";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenant_subscriptions
      (id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
    VALUES ('019f0000-0000-7000-8000-000000004450','${fixture.tenantEpsilon}','cus_HarnessEpsilon','sub_HarnessEpsilon','piloto','trialing',now()-interval '1 hour',now()+interval '1 month');
    ${Array.from({ length: 6 }, (_, index) => `INSERT INTO public.cost_events
      (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
      VALUES ('${fixture.tenantEpsilon}','019f0000-0000-7000-8000-${String(4640 + index).padStart(12, "0")}','tavus','period.boundary.fixture','conversation',1,0,0,'estimated',now());`).join("\n")}
  `), "provider period-boundary fixtures");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantEpsilon, fixture.agentEpsilon, "period-boundary-commit", reservationId, costEventId,
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${"8".repeat(64)}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','period-boundary-provider',null,null);`)).committed, true);
  assertSucceeded(runSql(databaseUrl, `UPDATE public.provider_effect_reservations
    SET created_at=(SELECT current_period_start-interval '1 day' FROM public.tenant_subscriptions WHERE tenant_id='${fixture.tenantEpsilon}')
    WHERE id='${reservationId}';`), "simulate reservation created before the billing period but committed inside it");
  const capped = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantEpsilon, fixture.agentEpsilon, "period-boundary-next",
    "019f0000-0000-7000-8000-000000002451", "019f0000-0000-7000-8000-000000003451",
  )));
  assert.equal(capped.outcome, "capped", "linked committed cost is counted by occurred_at, never reservation created_at");
  assert.equal(capped.bucket, "tavus_monthly_trial");
  assert.equal(capped.usage, 7);
}

function assertAiCommitPeriodBoundary(databaseUrl) {
  const tenantId = fixture.tenantZeta;
  const agentId = fixture.agentZeta;
  const reservationId = "019f0000-0000-7000-8000-000000002460";
  const costEventId = "019f0000-0000-7000-8000-000000003460";
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.cost_events
    (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
    VALUES ('${tenantId}','019f0000-0000-7000-8000-000000004460','openrouter','ai.period.boundary.fixture','token',479389,0,0,'estimated',now());`),
  "AI period-boundary baseline");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '${reservationId}','${costEventId}','${tenantId}','${agentId}',null,
    'ai-period-boundary-commit','brain_generation',20000,512,0.05
  );`)).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${reservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${reservationId}',60,40,null);`)).committed, true);
  assertSucceeded(runSql(databaseUrl, `UPDATE public.ai_usage_reservations SET created_at=date_trunc('day',now())-interval '1 day'
    WHERE id='${reservationId}';`), "simulate AI reservation created before UTC day but committed inside it");
  const capped = queryJson(databaseUrl, asRoleSql("service_role", null, `SET TIME ZONE 'Pacific/Honolulu';
    SELECT public.portal_begin_ai_usage_reservation_service(
    '019f0000-0000-7000-8000-000000002461','019f0000-0000-7000-8000-000000003461','${tenantId}','${agentId}',null,
    'ai-period-boundary-next','brain_generation',20000,512,0.05
  ); RESET TIME ZONE;`));
  assert.equal(capped.outcome, "capped", "linked AI cost is counted by occurred_at, never reservation created_at");
  assert.equal(capped.bucket, "ai_tokens_daily");
  assert.equal(capped.usage, 479489);
}

async function assertTavusNoDeliveryBudget(databaseUrl) {
  const tenantId = fixture.tenantZeta;
  const agentId = fixture.agentZeta;
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.tenant_subscriptions
    (id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
    VALUES ('019f0000-0000-7000-8000-000000004470','${tenantId}','cus_HarnessZeta','sub_HarnessZeta','escala','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');`),
  "no-delivery budget subscription");

  const pending = Array.from({ length: 2 }, (_, index) => ({
    reservationId: `019f0000-0000-7000-8000-00000000248${index}`,
    costEventId: `019f0000-0000-7000-8000-00000000348${index}`,
    key: `no-delivery-pending-${index}`,
  }));
  for (const row of pending) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
      tenantId, agentId, row.key, row.reservationId, row.costEventId,
    ))).outcome, "reserved");
  }
  const pendingContenders = [
    { reservationId: "019f0000-0000-7000-8000-000000002482", costEventId: "019f0000-0000-7000-8000-000000003482", key: "no-delivery-pending-2" },
    { reservationId: "019f0000-0000-7000-8000-000000002483", costEventId: "019f0000-0000-7000-8000-000000003483", key: "no-delivery-pending-3" },
  ];
  const contenderResults = await Promise.all(pendingContenders.map((row) => runSqlAsync(databaseUrl,
    asRoleSql("service_role", null, reservationInvocationSql(tenantId, agentId, row.key, row.reservationId, row.costEventId)))));
  contenderResults.forEach((result) => assertSucceeded(result, "concurrent pending-delivery cap contender"));
  const contenderReceipts = contenderResults.map((result) => parseLastJson(result.stdout));
  assert.deepEqual(contenderReceipts.map((receipt) => receipt.outcome).sort(), ["capped", "reserved"],
    "tenant serialization admits exactly one room at the pending-delivery boundary");
  const winner = pendingContenders[contenderReceipts.findIndex((receipt) => receipt.outcome === "reserved")];
  const heldRows = [...pending, winner];

  const activated = heldRows[0];
  const deliveredProviderRef = "no-delivery-human-delivered";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${activated.reservationId}','${"f".repeat(64)}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${activated.reservationId}','${deliveredProviderRef}',null,null);`)).committed, true);
  registerVideoTranscriptReceipt(databaseUrl, tenantId, agentId, activated.reservationId, deliveredProviderRef, "f".repeat(64));
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${activated.reservationId}');`)).activated, true);

  const afterActivation = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tenantId, agentId, "no-delivery-after-activation", "019f0000-0000-7000-8000-000000002484", "019f0000-0000-7000-8000-000000003484",
  )));
  assert.equal(afterActivation.outcome, "reserved", "a proven human delivery leaves the no-delivery budget immediately");
  for (const row of [...heldRows.slice(1), { reservationId: afterActivation.reservationId }]) {
    assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_release_provider_effect_service('${row.reservationId}','not_dispatched');`)), "t");
  }

  const reconciledReservationId = "019f0000-0000-7000-8000-000000002485";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tenantId, agentId, "no-delivery-reconciled", reconciledReservationId, "019f0000-0000-7000-8000-000000003485",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${reconciledReservationId}','${"e".repeat(64)}');`)).acquired, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reconcile_provider_effect_service(
    '019f0000-0000-7000-8000-000000006485','${reconciledReservationId}','reconciliation_absent','tavus_lookup_absent_no_delivery_1'
  );`)), "t", "a dispatched effect released by evidence still consumes no-delivery budget");

  const interleavedHeld = [
    { reservationId: "019f0000-0000-7000-8000-000000002486", costEventId: "019f0000-0000-7000-8000-000000003486", key: "no-delivery-interleaved-held-a" },
    { reservationId: "019f0000-0000-7000-8000-000000002487", costEventId: "019f0000-0000-7000-8000-000000003487", key: "no-delivery-interleaved-held-b" },
  ];
  for (const row of interleavedHeld) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
      tenantId, agentId, row.key, row.reservationId, row.costEventId,
    ))).outcome, "reserved", "two held envelopes remain available beside one historical no-delivery attempt");
  }
  const interleavedCap = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tenantId, agentId, "no-delivery-interleaved-cap", "019f0000-0000-7000-8000-000000002488", "019f0000-0000-7000-8000-000000003488",
  )));
  assert.deepEqual(
    { outcome: interleavedCap.outcome, bucket: interleavedCap.bucket, usage: interleavedCap.usage, cap: interleavedCap.cap, pending: interleavedCap.pending, noDelivery: interleavedCap.noDelivery },
    { outcome: "capped", bucket: "tavus_no_delivery_period", usage: 3, cap: 3, pending: 2, noDelivery: 1 },
    "held plus historical no-delivery attempts share one total budget of three",
  );
  for (const row of interleavedHeld) {
    assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_release_provider_effect_service('${row.reservationId}','not_dispatched');`)), "t");
  }

  for (let index = 0; index < 2; index += 1) {
    const reservationId = `019f0000-0000-7000-8000-00000000249${index}`;
    const costEventId = `019f0000-0000-7000-8000-00000000349${index}`;
    const providerRef = `no-delivery-provider-${index}`;
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
      tenantId, agentId, `no-delivery-voided-${index}`, reservationId, costEventId,
    ))).outcome, "reserved");
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${String(index + 1).repeat(64)}');`)).acquired, true);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_commit_provider_effect_service('${reservationId}','${providerRef}',null,null);`)).committed, true);
    const noDeliveryDigest = String.fromCharCode(97 + index).repeat(64);
    const noDeliveryClaim = `019f0000-0000-7000-8000-00000000649${index}`;
    const noDeliveryObservedAt = new Date().toISOString();
    assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_register_provider_transcript_service(
      '${reservationId}','${tenantId}','${agentId}','video','${providerRef}');`)), "register no-delivery provider transcript placeholder");
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_claim_tavus_webhook_service(
      '${reservationId}','${providerRef}','${String(index + 1).repeat(64)}','${noDeliveryDigest}','${noDeliveryClaim}','${noDeliveryObservedAt}');`)).outcome, "claimed");
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_record_tavus_no_delivery_service('${reservationId}','${providerRef}','${noDeliveryDigest}','participant_absent_timeout reached','${noDeliveryObservedAt}');`)).voided, true);
  }
  const monthlyCap = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tenantId, agentId, "no-delivery-monthly-cap", "019f0000-0000-7000-8000-000000002493", "019f0000-0000-7000-8000-000000003493",
  )));
  assert.deepEqual({ outcome: monthlyCap.outcome, bucket: monthlyCap.bucket, usage: monthlyCap.usage, cap: monthlyCap.cap },
    { outcome: "capped", bucket: "tavus_no_delivery_period", usage: 3, cap: 3 },
    "provider-paid rooms without delivery are bounded per billing period");
}

function assertRecallDailyPaidAttemptBudget(databaseUrl) {
  const tenantId = fixture.tenantZeta;
  const agentId = fixture.agentZeta;
  for (let index = 0; index < 20; index += 1) {
    const suffix = String(7000 + index).padStart(12, "0");
    const reservationId = `019f0000-0000-7000-8000-${suffix}`;
    const costEventId = `019f0000-0000-7000-8001-${suffix}`;
    const providerRef = `recall-daily-paid-${index}`;
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
      tenantId, agentId, `recall-daily-paid-${index}`, reservationId, costEventId, "recall",
    ))).outcome, "reserved", `Recall paid attempt ${index + 1} is inside the daily budget`);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');`)).acquired, true);
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_commit_provider_effect_service('${reservationId}','${providerRef}',null,null);`)).committed, true);
    if (index % 3 === 0) {
      assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
        `SELECT public.portal_complete_provider_effect_service('${reservationId}');`)), "t");
    } else if (index % 3 === 1) {
      assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
        `SELECT public.portal_mark_provider_effect_cleanup_pending_service('${reservationId}','${providerRef}','test_compensation');`)), "t");
      const receiptId = `019f0000-0000-7000-8002-${suffix}`;
      assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
        `SELECT public.portal_reconcile_provider_effect_service('${receiptId}','${reservationId}','compensation_confirmed','recall:end:daily:${index}');`)), "t");
    }
  }
  const capped = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    tenantId, agentId, "recall-daily-paid-20", "019f0000-0000-7000-8000-000000007020", "019f0000-0000-7000-8001-000000007020", "recall",
  )));
  assert.deepEqual(
    { outcome: capped.outcome, bucket: capped.bucket, usage: capped.usage, cap: capped.cap },
    { outcome: "capped", bucket: "recall_bot_daily", usage: 20, cap: 20 },
    "completed and compensated Recall effects remain in the daily financial budget",
  );
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events WHERE tenant_id='019f0000-0000-7000-8000-000000000006' AND provider_id='recall' AND service='portal.meeting_bot_session';"), "20");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.provider_effect_reservations
    WHERE tenant_id='${tenantId}' AND provider_id='recall' AND state='committed';`), "6",
  "the daily ledger budget includes paid effects that are still committed");
}

async function assertStaleReservedSweepFencing(databaseUrl) {
  const providerReservation = "019f0000-0000-7000-8000-000000002470";
  const aiReservation = "019f0000-0000-7000-8000-000000002471";
  const aiInFlightReservation = "019f0000-0000-7000-8000-000000002473";
  const recallReservation = "019f0000-0000-7000-8000-000000002475";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantDelta, fixture.agentDelta, "stale-reserved-provider", providerReservation,
    "019f0000-0000-7000-8000-000000003470",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantZeta, fixture.agentZeta, "stale-reserved-recall", recallReservation,
    "019f0000-0000-7000-8000-000000003475", "recall",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '${aiReservation}','019f0000-0000-7000-8000-000000003471','${fixture.tenantDelta}','${fixture.agentDelta}',null,
    'ai-stale-reserved-sweep','brain_generation',20000,512,0.05
  );`)).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '${aiInFlightReservation}','019f0000-0000-7000-8000-000000003473','${fixture.tenantZeta}','${fixture.agentZeta}',null,
    'ai-stale-inflight-sweep','knowledge_query_embedding',1000,0,0.001
  );`)).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${aiInFlightReservation}');`)).acquired, true);
  assertSucceeded(runSql(databaseUrl, `UPDATE public.provider_effect_reservations SET created_at=now()-interval '11 minutes' WHERE id='${providerReservation}';
    UPDATE public.provider_effect_reservations SET created_at=now()-interval '11 minutes' WHERE id='${recallReservation}';
    UPDATE public.ai_usage_reservations SET created_at=now()-interval '11 minutes' WHERE id='${aiReservation}';
    UPDATE public.ai_usage_reservations SET provider_dispatched_at=now()-interval '11 minutes' WHERE id='${aiInFlightReservation}';`), "stale reservation and dispatched-AI sweep fixtures");
  assert.deepEqual(queryJson(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_lease_provider_effect_reconciliation_service('019f0000-0000-7000-8000-000000006700',1,60);")), []);
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${providerReservation}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${recallReservation}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.ai_usage_reservations WHERE id='${aiReservation}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.ai_usage_reservations WHERE id='${aiInFlightReservation}';`), "unknown",
    "process loss after the AI dispatch fence becomes a durable unknown barrier");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${providerReservation}','${"7".repeat(64)}');`)).acquired, false,
  "a swept provider reservation can never cross the dispatch fence");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${recallReservation}');`)).acquired, false,
  "a swept Recall reservation can never cross the generic dispatch fence");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${aiReservation}');`)).acquired, false,
  "a swept AI reservation can never cross the dispatch fence");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '019f0000-0000-7000-8000-000000002474','019f0000-0000-7000-8000-000000003474','${fixture.tenantZeta}','${fixture.agentZeta}',null,
    'ai-after-stale-inflight','knowledge_query_embedding',1000,0,0.001
  );`)).outcome, "blocked_unknown", "an aged dispatched AI effect never reopens spend automatically");

  const racedReservation = "019f0000-0000-7000-8000-000000002472";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantDelta, fixture.agentDelta, "stale-sweep-bind-race", racedReservation,
    "019f0000-0000-7000-8000-000000003472",
  ))).outcome, "reserved");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.provider_effect_reservations SET created_at=now()-interval '11 minutes' WHERE id='${racedReservation}';`), "sweep x bind race fixture");
  const [sweep, bind] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      "SELECT public.portal_lease_provider_effect_reconciliation_service('019f0000-0000-7000-8000-000000006701',1,60);")),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_bind_tavus_webhook_capability_service('${racedReservation}','${"6".repeat(64)}');`)),
  ]);
  assertSucceeded(sweep, "stale reservation sweeper contender");
  assertSucceeded(bind, "provider dispatch fence contender");
  assert.equal(parseLastJson(bind.stdout).acquired, false,
    "an 11-minute-old reservation can never win the provider dispatch fence");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${racedReservation}';`), "released",
    "the stale sweeper is the only legal winner after the dispatch deadline");
}

function reservationInvocationSql(tenantId, agentId, idempotencyKey, reservationId, costEventId, provider = "tavus") {
  const tavus = provider === "tavus";
  return `SELECT public.portal_begin_provider_effect_service(
    '${reservationId}', '${costEventId}', '${tenantId}', '${agentId}', '${idempotencyKey}',
    '${provider}', '${tavus ? "tavus_conversation" : "recall_bot"}', '${tavus ? "tavus_video_daily" : "recall_bot_active"}', null,
    'axtro_conversation_overage', ${tavus ? "600" : "null"}
  );`;
}

function assertUnknownBarrier(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000002020";
  const reserveSql = reservationInvocationSql(
    fixture.tenantBeta, fixture.agentBeta, "unknown-case", reservationId,
    "019f0000-0000-7000-8000-000000003020", "recall",
  );
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reserveSql)).outcome, "reserved");
  const mark = runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');
    SELECT public.portal_mark_provider_effect_unknown_service('${reservationId}', 'ambiguous_timeout');
  `));
  assertSucceeded(mark, "provider reservation unknown transition");
  const blocked = queryJson(databaseUrl, asRoleSql("service_role", null, reserveSql));
  assert.equal(blocked.outcome, "blocked_unknown");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id = '${reservationId}';`), "unknown");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_provider_effect_service('${reservationId}', 'provider_rejected');`)),
  "request-path release rejects any post-dispatch evidence");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_provider_effect_service('${reservationId}', 'not_dispatched');`)), "f",
  "pre-dispatch evidence cannot release an effect after the dispatch fence");
  const bypass = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantBeta, fixture.agentBeta, "unknown-case:retry:1", "019f0000-0000-7000-8000-000000002021", "019f0000-0000-7000-8000-000000003021", "recall",
  )));
  assert.equal(bypass.outcome, "blocked_unknown", "a new command id cannot bypass an unresolved logical effect");
  const reconcileSql = `SELECT public.portal_reconcile_provider_effect_service(
    '019f0000-0000-7000-8000-000000003022','${reservationId}','reconciliation_absent','recall_lookup_absent_0001'
  );`;
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, reconcileSql)), "t", "persisted reconciliation releases unknown");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, reconcileSql)), "t", "same reconciliation receipt replays successfully");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reconcile_provider_effect_service(
    '019f0000-0000-7000-8000-000000003023','${reservationId}','reconciliation_absent','recall_lookup_absent_0001'
  );`)), "conflicting reconciliation receipt is closed");
  const releasedReplay = queryJson(databaseUrl, asRoleSql("service_role", null, reserveSql));
  assert.equal(releasedReplay.state, "released");
  assert.equal(releasedReplay.retryGeneration, 1, "released replay exposes the exact derived-key generation");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.provider_effect_reconciliation_receipts WHERE reservation_id='${reservationId}';`), "1");

  const foreignReservationId = "019f0000-0000-7000-8000-000000002024";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantGamma, fixture.agentGamma, "receipt-ref-global-owner", foreignReservationId,
    "019f0000-0000-7000-8000-000000003024", "recall",
  ))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${foreignReservationId}');`)).acquired, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_unknown_service('${foreignReservationId}','ambiguous_timeout');`)), "t");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reconcile_provider_effect_service(
    '019f0000-0000-7000-8000-000000003025','${foreignReservationId}','reconciliation_absent','recall_lookup_absent_0001'
  );`)), "one provider reconciliation receipt reference cannot release a second tenant reservation");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${foreignReservationId}';`), "unknown",
  "provider receipt reuse conflicts without mutating the foreign reservation");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.provider_effect_reconciliation_receipts
    WHERE provider_receipt_ref='recall_lookup_absent_0001';`), "1");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_reconcile_provider_effect_service(
    '019f0000-0000-7000-8000-000000003026','${foreignReservationId}','reconciliation_absent','recall_lookup_absent_0002'
  );`)), "t", "a distinct provider receipt resolves the foreign reservation without weakening the global uniqueness fence");

  const retry = queryJson(databaseUrl, asRoleSql("service_role", null, reservationInvocationSql(
    fixture.tenantBeta, fixture.agentBeta, "unknown-case:retry:1", "019f0000-0000-7000-8000-000000002021", "019f0000-0000-7000-8000-000000003021", "recall",
  )));
  assert.equal(retry.outcome, "reserved", "the exact released generation suffix acquires a new reservation after reconciliation");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    "SELECT public.portal_release_provider_effect_service('019f0000-0000-7000-8000-000000002021','not_dispatched');")), "t", "request-path pre-dispatch release CAS succeeds only while reserved");
}

function assertFinalizeRollbackAndIdempotency(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000002010";
  const costEventId = "019f0000-0000-7000-8000-000000002011";
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.tenant_subscriptions SET stripe_customer_id='cus_HarnessBeta',stripe_subscription_id='sub_HarnessBeta',
      plan_id='piloto',status='active',current_period_start=date_trunc('month',now()),current_period_end=date_trunc('month',now())+interval '1 month'
      WHERE tenant_id='${fixture.tenantBeta}';
    INSERT INTO public.cost_events (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at) VALUES
      ('${fixture.tenantBeta}','019f0000-0000-7000-8000-000000004102','tavus','overage.fixture','conversation',1,0,0,'estimated',now()),
      ('${fixture.tenantBeta}','019f0000-0000-7000-8000-000000004103','tavus','overage.fixture','conversation',1,0,0,'estimated',now()),
      ('${fixture.tenantBeta}','019f0000-0000-7000-8000-000000004104','tavus','overage.fixture','conversation',1,0,0,'estimated',now());
  `), "active Pilot fixture reaches the overage ordinal before finalize");
  const reserve = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantBeta, fixture.agentBeta, "finalize-case", reservationId, costEventId)));
  assert.equal(reserve.outcome, "reserved");
  assert.equal(reserve.billableOverage, false);
  assert.equal(reserve.customerDeliveryState, "held");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${"8".repeat(64)}');`)).acquired, true,
  "Tavus finalize fixture crosses the provider fence with a callback capability");

  assertSucceeded(runSql(databaseUrl, `ALTER TABLE public.cost_events
    ADD CONSTRAINT harness_reject_finalize_cost CHECK (service <> 'portal.video_conversation') NOT VALID;`), "temporary finalize failure injection");
  const invalidFinalize = runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_commit_provider_effect_service('${reservationId}', 'provider-ref-final', null, null);
  `));
  assertFailed(invalidFinalize, "cost ledger conflict rejects the entire commit transaction");
  assert.equal(queryScalar(databaseUrl, `SELECT state || ':' || coalesce(provider_ref, '') FROM public.provider_effect_reservations WHERE id = '${reservationId}';`), "provider_in_flight:");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.cost_events WHERE tenant_id='${fixture.tenantBeta}' AND id='${costEventId}';`), "0");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id='${reservationId}';`), "0", "cost and billing outbox roll back atomically");
  assertSucceeded(runSql(databaseUrl, "ALTER TABLE public.cost_events DROP CONSTRAINT harness_reject_finalize_cost;"), "remove finalize failure injection");

  const finalized = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_commit_provider_effect_service('${reservationId}', 'provider-ref-final', null, null);
  `));
  assert.equal(finalized.committed, true);
  assert.equal(finalized.replayed, false);
  const replay = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_commit_provider_effect_service('${reservationId}', 'provider-ref-final', null, null);
  `));
  assert.equal(replay.committed, true);
  assert.equal(replay.replayed, true);
  const beginAfterCommit = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantBeta, fixture.agentBeta, "finalize-case", "019f0000-0000-7000-8000-000000002012", "019f0000-0000-7000-8000-000000002013")));
  assert.equal(beginAfterCommit.reservationId, reservationId);
  assert.equal(beginAfterCommit.customerDeliveryState, "held", "crash recovery distinguishes provider commit from customer delivery");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.cost_events WHERE id = '${costEventId}';`), "1");
  assert.equal(queryScalar(databaseUrl, `SELECT customer_delivery_state FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "held");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id='${reservationId}';`), "0", "commit records provider cost without charging before customer delivery");
  registerVideoTranscriptReceipt(databaseUrl, fixture.tenantBeta, fixture.agentBeta, reservationId, "provider-ref-final", "8".repeat(64));
  assertSucceeded(runSql(databaseUrl, `ALTER TABLE public.billing_usage_outbox
    ADD CONSTRAINT harness_reject_activation_outbox CHECK (meter_event_name <> 'axtro_conversation_overage') NOT VALID;`), "temporary activation outbox failure injection");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${reservationId}');`)), "outbox conflict rejects the entire activation transaction");
  assert.equal(queryScalar(databaseUrl, `SELECT customer_delivery_state || ':' || coalesce(stripe_customer_id,'') FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "held:");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id='${reservationId}';`), "0");
  assertSucceeded(runSql(databaseUrl, "ALTER TABLE public.billing_usage_outbox DROP CONSTRAINT harness_reject_activation_outbox;"), "remove activation outbox failure injection");
  const activated = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${reservationId}');`));
  assert.deepEqual(activated, { activated: true, replayed: false, customerDeliveryState: "activated", billableOverage: true });
  const activationReplay = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${reservationId}');`));
  assert.deepEqual(activationReplay, { activated: true, replayed: true, customerDeliveryState: "activated", billableOverage: true });
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id='${reservationId}' AND billing_period_start IS NOT NULL AND meter_event_name='axtro_conversation_overage';`), "1");
  assert.equal(queryScalar(databaseUrl, `SELECT id=cost_event_id AND id='${costEventId}'::app.uuid_v7 FROM public.billing_usage_outbox WHERE reservation_id='${reservationId}';`), "t",
    "billing outbox reuses the application-generated one-to-one cost UUIDv7 identity");
}

function assertActivationBillingSnapshotRollover(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000002150";
  createCommittedEffect(databaseUrl, fixture.tenantBeta, fixture.agentBeta, "billing-rollover", reservationId, "019f0000-0000-7000-8000-000000003150");
  assert.equal(queryScalar(databaseUrl, `SELECT billing_period_start IS NULL AND stripe_customer_id IS NULL FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "t",
    "begin does not poison delivery with a pre-activation billing snapshot");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.tenant_subscriptions SET plan_id='crescimento',stripe_customer_id='cus_HarnessBetaNew',
    current_period_start=date_trunc('day',now()),current_period_end=date_trunc('day',now())+interval '1 month' WHERE tenant_id='${fixture.tenantBeta}';`), "subscription rollover fixture");
  const receipt = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${reservationId}');`));
  assert.equal(receipt.activated, true);
  assert.equal(queryScalar(databaseUrl, `SELECT stripe_customer_id||':'||included_quantity::text FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "cus_HarnessBetaNew:30");
  assert.equal(queryScalar(databaseUrl, `SELECT customer_activated_at=customer_delivery_receipt_at AND meter_event_at=customer_activated_at FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "t");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.tenant_subscriptions SET plan_id='piloto',stripe_customer_id='cus_HarnessBeta',
    current_period_start=date_trunc('month',now()),current_period_end=date_trunc('month',now())+interval '1 month' WHERE tenant_id='${fixture.tenantBeta}';`), "restore Pilot subscription fixture");
}

function assertBillingUsageLifecycle(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000002010";
  const firstToken = "019f0000-0000-7000-8000-000000005001";
  const secondToken = "019f0000-0000-7000-8000-000000005002";
  const thirdToken = "019f0000-0000-7000-8000-000000005003";
  const leased = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_lease_billing_usage_service('${firstToken}',20,60);`));
  assert.equal(leased.length, 1);
  assert.equal(leased[0].reservationId, reservationId);
  assert.equal(leased[0].eventName, "axtro_conversation_overage");
  assert.equal(typeof leased[0].billingPeriodStart, "string");
  assert.equal(typeof leased[0].billingPeriodEnd, "string");
  assert.equal(typeof leased[0].meterEventAt, "string");

  assertSucceeded(runSql(databaseUrl, `UPDATE public.billing_usage_outbox SET lease_until=now()-interval '1 second' WHERE reservation_id='${reservationId}';`), "expire first billing lease deterministically");
  const reclaimed = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_lease_billing_usage_service('${secondToken}',20,60);`));
  assert.equal(reclaimed.length, 1);
  assert.equal(reclaimed[0].attempts, 2);
  const outboxId = reclaimed[0].id;
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_ack_billing_usage_service('${outboxId}','${firstToken}');`)), "f", "stale lease token cannot ack");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_fail_billing_usage_service('${outboxId}','${firstToken}','stale',5,false);`)), "f", "stale lease token cannot fail");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_fail_billing_usage_service('${outboxId}','${secondToken}','stripe_503',5,false);`)), "t");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.billing_usage_outbox SET available_at=now() WHERE id='${outboxId}';`), "advance retry availability deterministically");
  const terminalLease = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_lease_billing_usage_service('${thirdToken}',20,60);`));
  assert.equal(terminalLease.length, 1);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_fail_billing_usage_service('${outboxId}','${thirdToken}','invalid_meter',5,true);`)), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT status FROM public.billing_usage_outbox WHERE id='${outboxId}';`), "dead_letter");

  const voidReservation = createCommittedOverageEffect(databaseUrl, "void-case", "019f0000-0000-7000-8000-000000002040", "019f0000-0000-7000-8000-000000003040");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_void_unleased_billing_usage_service('${voidReservation}','post_provider_delivery_failure');`)), "t");
  assert.equal(queryScalar(databaseUrl, `SELECT customer_delivery_state FROM public.provider_effect_reservations WHERE id='${voidReservation}';`), "voided");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id='${voidReservation}';`), "0", "void before activation cannot create a charge");
  const voidActivation = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${voidReservation}');`));
  assert.deepEqual(voidActivation, { activated: false, replayed: true, customerDeliveryState: "voided", billableOverage: false });
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_void_unleased_billing_usage_service('${voidReservation}','post_provider_delivery_failure');`)), "t", "void receipt is idempotently resolved");

  const ackReservation = createCommittedOverageEffect(databaseUrl, "ack-case", "019f0000-0000-7000-8000-000000002041", "019f0000-0000-7000-8000-000000003041");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${ackReservation}');`)).activated, true);
  const ackToken = "019f0000-0000-7000-8000-000000005004";
  const ackLease = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_lease_billing_usage_service('${ackToken}',20,60);`));
  assert.equal(ackLease.length, 1);
  assert.equal(ackLease[0].reservationId, ackReservation);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_void_unleased_billing_usage_service('${ackReservation}','too_late');`)), "f", "a leased usage unit cannot be voided");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_ack_billing_usage_service('${ackLease[0].id}','${ackToken}');`)), "t");
  const backlog = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_billing_usage_backlog_service();"));
  assert.equal(backlog.pending, 0);
  assert.equal(backlog.deadLetter, 1);
  assert.equal(backlog.oldestAgeSeconds, 0);
  assert.equal(backlog.held, 0);
  assert.equal(backlog.oldestHeldAgeSeconds, 0);
}

function createCommittedOverageEffect(databaseUrl, idempotencyKey, reservationId, costEventId) {
  const reserve = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantBeta, fixture.agentBeta, idempotencyKey, reservationId, costEventId)));
  assert.equal(reserve.outcome, "reserved");
  assert.equal(reserve.billableOverage, false);
  assert.equal(reserve.customerDeliveryState, "held");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${"9".repeat(64)}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','provider-${idempotencyKey}',null,null);`)).committed, true);
  registerVideoTranscriptReceipt(databaseUrl, fixture.tenantBeta, fixture.agentBeta, reservationId, `provider-${idempotencyKey}`, "9".repeat(64));
  return reservationId;
}

async function assertConcurrentActivationOrdinal(databaseUrl) {
  assertSucceeded(runSql(databaseUrl, `
    UPDATE public.tenant_subscriptions SET stripe_customer_id='cus_HarnessGamma',stripe_subscription_id='sub_HarnessGamma',
      plan_id='piloto',status='active',current_period_start=date_trunc('month',now()),current_period_end=date_trunc('month',now())+interval '1 month'
      WHERE tenant_id='${fixture.tenantGamma}';
    ${Array.from({ length: 6 }, (_, index) => `INSERT INTO public.cost_events (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
      VALUES ('${fixture.tenantGamma}','019f0000-0000-7000-8000-${String(4201 + index).padStart(12, "0")}','tavus','activation.ordinal.fixture','conversation',1,0,0,'estimated',now());`).join("\n")}
  `), "activation ordinal fixtures");
  const firstReservation = "019f0000-0000-7000-8000-000000002200";
  const secondReservation = "019f0000-0000-7000-8000-000000002201";
  createCommittedEffect(databaseUrl, fixture.tenantGamma, fixture.agentGamma, "activation-parallel-a", firstReservation, "019f0000-0000-7000-8000-000000003200");
  createCommittedEffect(databaseUrl, fixture.tenantGamma, fixture.agentGamma, "activation-parallel-b", secondReservation, "019f0000-0000-7000-8000-000000003201");
  const backlogBefore = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_billing_usage_backlog_service();"));
  assert.equal(backlogBefore.held, 2, "committed delivery gaps remain observable before activation");
  const [first, second] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_activate_provider_effect_billing_service('${firstReservation}');`)),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_activate_provider_effect_billing_service('${secondReservation}');`)),
  ]);
  assertSucceeded(first, "first concurrent billing activation");
  assertSucceeded(second, "second concurrent billing activation");
  const receipts = [parseLastJson(first.stdout), parseLastJson(second.stdout)];
  assert.deepEqual(receipts.map((row) => row.billableOverage).sort(), [false, true], "tenant serialization assigns the exact Pilot threshold ordinal");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE tenant_id='${fixture.tenantGamma}';`), "1", "two threshold activations produce exactly one overage unit");
}

async function assertTerminalActivationRace(databaseUrl) {
  const recallReservationId = "019f0000-0000-7000-8000-000000002250";
  const tavusReservationId = "019f0000-0000-7000-8000-000000002251";
  const botId = "10000000-0000-4000-8000-000000002250";
  const conversationId = "conversation-terminal-race-2250";
  const deliveryId = "webhook-terminal-before-session-2250";
  const deliveryDigest = "d".repeat(64);
  const deliveryToken = "019f0000-0000-7000-8000-000000006250";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantGamma, fixture.agentGamma, "terminal-recall-race", recallReservationId, "019f0000-0000-7000-8000-000000003250", "recall"))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantGamma, fixture.agentGamma, "terminal-tavus-race", tavusReservationId, "019f0000-0000-7000-8000-000000003251", "tavus"))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${recallReservationId}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${tavusReservationId}','${"c".repeat(64)}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${recallReservationId}','${botId}',null,null);`)).committed, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${tavusReservationId}','${conversationId}','https://tavus.daily.co/terminal-race',null);`)).committed, true);
  const mismatchedBotId = "10000000-0000-4000-8000-000000002259";
  const mismatchedDeliveryId = "webhook-terminal-reservation-mismatch-2259";
  const mismatchedDeliveryToken = "019f0000-0000-7000-8000-000000006259";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_claim_recall_webhook_service(
      '${mismatchedDeliveryId}','${"a".repeat(64)}','${mismatchedDeliveryToken}'
    );
  `)).outcome, "claimed");
  const mismatchedTerminal = queryJson(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_update_meeting_bot_session_status_service(
      '${mismatchedBotId}','ended','${mismatchedDeliveryId}','${mismatchedDeliveryToken}'
    );
  `));
  assert.equal(mismatchedTerminal.found, false);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_record_meeting_bot_session_service(
      '019f0000-0000-7000-8000-000000002259','${fixture.tenantGamma}','${fixture.agentGamma}',
      '${mismatchedBotId}','meeting:${"a".repeat(64)}',null,'${recallReservationId}',null
    );
  `)), "Recall reservation provider_ref must match the bot before late evidence binding",
  /committed Recall reservation mismatch/);
  assert.equal(queryScalar(databaseUrl, `
    SELECT (tenant_id is null)::text||':'||(terminal_resolution is null)::text
    FROM public.recall_webhook_deliveries WHERE delivery_id='${mismatchedDeliveryId}';
  `), "true:true");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.meeting_bot_sessions WHERE recall_bot_id='${mismatchedBotId}';
  `), "0");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_release_recall_webhook_service(
      '${mismatchedDeliveryId}','${"a".repeat(64)}','${mismatchedDeliveryToken}'
    );
  `)), "t");
  const effectStateBeforeInvalidClaims = queryScalar(databaseUrl,
    `SELECT string_agg(id::text||':'||state,',' order by id) FROM public.provider_effect_reservations WHERE id in ('${recallReservationId}','${tavusReservationId}');`);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_update_meeting_bot_session_status_service('${botId}','ended');`)),
  "terminal transition rejects missing delivery evidence");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_update_meeting_bot_session_status_service('${botId}','ended','${deliveryId}',null);`)),
  "terminal transition rejects partial delivery evidence");

  const expiredDeliveryId = "webhook-terminal-expired-2250";
  const expiredToken = "019f0000-0000-7000-8000-000000006251";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_recall_webhook_service('${expiredDeliveryId}','${deliveryDigest}','${expiredToken}');`)).outcome, "claimed");
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.recall_webhook_deliveries SET lease_until=now()-interval '1 second' WHERE delivery_id='${expiredDeliveryId}';`),
  "expire terminal delivery claim");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_update_meeting_bot_session_status_service('${botId}','ended','${expiredDeliveryId}','${expiredToken}');`)),
  "terminal transition rejects an expired claim");
  assert.equal(queryScalar(databaseUrl,
    `SELECT provider_bot_id is null FROM public.recall_webhook_deliveries WHERE delivery_id='${expiredDeliveryId}';`), "t");

  const completedDeliveryId = "webhook-terminal-completed-2250";
  const completedToken = "019f0000-0000-7000-8000-000000006252";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_recall_webhook_service('${completedDeliveryId}','${deliveryDigest}','${completedToken}');`)).outcome, "claimed");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_recall_webhook_service('${completedDeliveryId}','${completedToken}');`)), "t");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_update_meeting_bot_session_status_service('${botId}','ended','${completedDeliveryId}','${completedToken}');`)),
  "terminal transition rejects an already completed claim");
  assert.equal(queryScalar(databaseUrl,
    `SELECT provider_bot_id is null FROM public.recall_webhook_deliveries WHERE delivery_id='${completedDeliveryId}';`), "t");

  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_recall_webhook_service('${deliveryId}','${deliveryDigest}','${deliveryToken}');`)).outcome, "claimed");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_update_meeting_bot_session_status_service('${botId}','ended','${deliveryId}','019f0000-0000-7000-8000-000000006259');`)),
  "terminal transition rejects a wrong claim token");
  assert.equal(queryScalar(databaseUrl,
    `SELECT provider_bot_id is null FROM public.recall_webhook_deliveries WHERE delivery_id='${deliveryId}';`), "t");
  assert.equal(queryScalar(databaseUrl,
    `SELECT string_agg(id::text||':'||state,',' order by id) FROM public.provider_effect_reservations WHERE id in ('${recallReservationId}','${tavusReservationId}');`),
  effectStateBeforeInvalidClaims, "invalid terminal claims roll back every provider-effect mutation");

  const [terminal, registration] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      `SELECT public.portal_update_meeting_bot_session_status_service('${botId}','ended','${deliveryId}','${deliveryToken}');`)),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_record_meeting_bot_session_service(
      '019f0000-0000-7000-8000-000000001250','${fixture.tenantGamma}','${fixture.agentGamma}','${botId}','meeting:${"a".repeat(64)}','${conversationId}','${recallReservationId}','${tavusReservationId}'
    );`)),
  ]);
  assertSucceeded(terminal, "signed terminal receipt contender");
  assertSucceeded(registration, "meeting session registration contender");
  const terminalRaceReceipts = [parseLastJson(terminal.stdout), parseLastJson(registration.stdout)];
  assert.equal(terminalRaceReceipts.filter((receipt) => receipt.notificationOutboxEnqueued === true).length, 1,
    "either terminal transition or late materialization atomically enqueues exactly once");
  assert.equal(queryScalar(databaseUrl, `SELECT status||':'||sentinel_camera_state||':'||(sentinel_camera_started_at is null)::text FROM public.meeting_bot_sessions WHERE recall_bot_id='${botId}';`), "ended:conversation_created:true");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)||':'||min(id::text)||':'||min(meeting_session_id::text)||':'||min(terminal_status)||':'||min(provider_idempotency_key)
    FROM public.meeting_terminal_notification_outbox
    WHERE meeting_session_id='019f0000-0000-7000-8000-000000001250';
  `), "1:019f0000-0000-7000-8000-000000001250:019f0000-0000-7000-8000-000000001250:ended:meeting-terminal:v1:019f0000-0000-7000-8000-000000001250");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.meeting_terminal_notification_payloads
    WHERE notification_id='019f0000-0000-7000-8000-000000001250';
  `), "1");
  assert.equal(queryScalar(databaseUrl, `SELECT state||':'||customer_delivery_state FROM public.provider_effect_reservations WHERE id='${recallReservationId}';`), "completed:voided");
  assert.equal(queryScalar(databaseUrl, `SELECT state||':'||customer_delivery_state FROM public.provider_effect_reservations WHERE id='${tavusReservationId}';`), "cleanup_pending:voided");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${recallReservationId}');`)).activated, false);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${tavusReservationId}');`)).activated, false);
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id in ('${recallReservationId}','${tavusReservationId}');`), "0");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.cost_events WHERE id in ('019f0000-0000-7000-8000-000000003250','019f0000-0000-7000-8000-000000003251');`), "2", "terminal void preserves provider cost evidence");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_recall_webhook_service('${deliveryId}','${deliveryToken}');`)), "t");

  const foreignDeliveryId = "webhook-terminal-foreign-2250";
  const foreignToken = "019f0000-0000-7000-8000-000000006253";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_recall_webhook_service('${foreignDeliveryId}','${deliveryDigest}','${foreignToken}');`)).outcome, "claimed");
  assertSucceeded(runSql(databaseUrl,
    `UPDATE public.recall_webhook_deliveries SET tenant_id='${fixture.tenantAlpha}' WHERE delivery_id='${foreignDeliveryId}';`),
  "cross-tenant terminal claim fixture");
  const sessionStateBeforeForeignClaim = queryScalar(databaseUrl,
    `SELECT status||':'||sentinel_camera_state FROM public.meeting_bot_sessions WHERE recall_bot_id='${botId}';`);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_update_meeting_bot_session_status_service('${botId}','ended','${foreignDeliveryId}','${foreignToken}');`)),
  "terminal transition rejects a delivery claimed by another tenant");
  assert.equal(queryScalar(databaseUrl,
    `SELECT status||':'||sentinel_camera_state FROM public.meeting_bot_sessions WHERE recall_bot_id='${botId}';`),
  sessionStateBeforeForeignClaim, "cross-tenant terminal claim cannot mutate the meeting session");

  const exactReplay = queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_record_meeting_bot_session_service(
    '019f0000-0000-7000-8000-000000001250','${fixture.tenantGamma}','${fixture.agentGamma}','${botId}','meeting:${"a".repeat(64)}','${conversationId}','${recallReservationId}','${tavusReservationId}'
  );`));
  assert.equal(exactReplay.replayed, true, "exact meeting receipt replays after terminal lifecycle progression");
  assert.equal(exactReplay.terminal, true);
  assert.equal(exactReplay.notificationOutboxEnqueued, false,
    "exact meeting replay cannot duplicate the durable terminal notification");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM public.meeting_terminal_notification_outbox
    WHERE meeting_session_id='019f0000-0000-7000-8000-000000001250';
  `), "1");
  const stateBeforeConflict = queryScalar(databaseUrl, `SELECT status||':'||sentinel_camera_state FROM public.meeting_bot_sessions WHERE recall_bot_id='${botId}';`);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_record_meeting_bot_session_service(
    '019f0000-0000-7000-8000-000000001251','${fixture.tenantGamma}','${fixture.agentGamma}','${botId}','meeting:${"a".repeat(64)}','${conversationId}','${recallReservationId}','${tavusReservationId}'
  );`)), "post-terminal replay rejects an altered immutable session id");
  assert.equal(queryScalar(databaseUrl, `SELECT status||':'||sentinel_camera_state FROM public.meeting_bot_sessions WHERE recall_bot_id='${botId}';`), stateBeforeConflict,
    "post-terminal replay conflict cannot mutate the durable session");
}

function createCommittedEffect(databaseUrl, tenantId, agentId, idempotencyKey, reservationId, costEventId) {
  const reserve = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(tenantId, agentId, idempotencyKey, reservationId, costEventId)));
  assert.equal(reserve.outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${"9".repeat(64)}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','provider-${idempotencyKey}',null,null);`)).committed, true);
  registerVideoTranscriptReceipt(databaseUrl, tenantId, agentId, reservationId, `provider-${idempotencyKey}`, "9".repeat(64));
}

function registerVideoTranscriptReceipt(databaseUrl, tenantId, agentId, transcriptId, providerRef, capabilityHash) {
  const observedAt = new Date().toISOString();
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_register_provider_transcript_service('${transcriptId}','${tenantId}','${agentId}','video','${providerRef}');`)),
  "durable video transcript placeholder");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_claim_tavus_webhook_service(
    '${transcriptId}','${providerRef}','${capabilityHash}',
    '${"d".repeat(64)}','${transcriptId}','${observedAt}'::timestamptz
  );`)).outcome, "claimed", "the customer-delivery fixture acquires the real callback lease");
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_append_transcript_turns_service('video','${providerRef}','[{"role":"user","content":"human participant spoke"}]'::jsonb,now());
    SELECT public.portal_record_tavus_customer_delivery_service('${transcriptId}','${providerRef}','${"d".repeat(64)}','application.transcription_ready','${observedAt}'::timestamptz);
  `)), "durable video transcript customer-delivery receipt");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_tavus_webhook_service('${transcriptId}','${"d".repeat(64)}','${transcriptId}');`)), "t",
  "the customer-delivery callback completes and revokes its bearer");
}

function assertRecallWebhookLeaseFencing(databaseUrl) {
  const deliveryId = "webhook-delivery-fence-0001";
  const digest = "a".repeat(64);
  const conflictingDigest = "b".repeat(64);
  const firstToken = "019f0000-0000-7000-8000-000000006001";
  const secondToken = "019f0000-0000-7000-8000-000000006002";
  const claim = (token, selectedDigest = digest) => queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_recall_webhook_service('${deliveryId}','${selectedDigest}','${token}');`));
  assert.equal(claim(firstToken).outcome, "claimed");
  assert.equal(claim(secondToken).outcome, "busy");
  assert.equal(claim(secondToken, conflictingDigest).outcome, "conflict", "digest conflict remains closed during processing");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.recall_webhook_deliveries SET lease_until=now()-interval '1 second' WHERE delivery_id='${deliveryId}';`), "expire webhook claim deterministically");
  assert.equal(claim(secondToken).outcome, "claimed", "same digest reclaims an expired processing lease");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_recall_webhook_service('${deliveryId}','${firstToken}');`)), "f", "stale webhook token cannot complete");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_recall_webhook_service('${deliveryId}','${digest}','${firstToken}');`)), "f", "stale webhook token cannot release");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_recall_webhook_service('${deliveryId}','${secondToken}');`)), "t");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_recall_webhook_service('${deliveryId}','${secondToken}');`)), "f", "completion receipt is a strict CAS boolean");
  assert.equal(claim(firstToken).outcome, "replayed");
  assert.equal(claim(firstToken, conflictingDigest).outcome, "conflict", "digest conflict remains closed after completion");

  const releaseDelivery = "webhook-delivery-release-0002";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_recall_webhook_service('${releaseDelivery}','${digest}','${firstToken}');`)).outcome, "claimed");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_recall_webhook_service('${releaseDelivery}','${digest}','${firstToken}');`)), "t");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_claim_recall_webhook_service('${releaseDelivery}','${digest}','${secondToken}');`)).outcome, "claimed", "released webhook work is recoverable without deleting replay evidence");
}

async function assertTavusWebhookCapabilityFencing(databaseUrl) {
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenant_subscriptions
      (id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
    VALUES ('019f0000-0000-7000-8000-000000004300','${fixture.tenantDelta}','cus_HarnessDelta','sub_HarnessDelta','escala','active',date_trunc('month',now()),date_trunc('month',now())+interval '1 month');
  `), "Tavus webhook capability subscription fixture");
  const reservationId = "019f0000-0000-7000-8000-000000002300";
  const costEventId = "019f0000-0000-7000-8000-000000003300";
  const reserve = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantDelta, fixture.agentDelta, "tavus-bind-race", reservationId, costEventId)));
  assert.equal(reserve.outcome, "reserved");
  const hashA = "a".repeat(64);
  const hashB = "b".repeat(64);
  const [first, second] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${hashA}');`)),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${hashB}');`)),
  ]);
  assertSucceeded(first, "first Tavus webhook bind contender");
  assertSucceeded(second, "second Tavus webhook bind contender");
  assert.deepEqual([parseLastJson(first.stdout).acquired, parseLastJson(second.stdout).acquired].sort(), [false, true]);
  const winningBind = [parseLastJson(first.stdout), parseLastJson(second.stdout)].find((receipt) => receipt.acquired === true);
  assert.equal(typeof winningBind.capabilityExpiresAt, "string");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "provider_in_flight");
  assert.equal(queryScalar(databaseUrl, `SELECT tavus_webhook_capability_expires_at=provider_dispatched_at+make_interval(secs=>max_duration_seconds+900)
    FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "t",
  "the callback capability expires at the server-owned duration plus the fixed retry margin");
  const winnerHash = queryScalar(databaseUrl, `SELECT tavus_webhook_capability_hash FROM public.provider_effect_reservations WHERE id='${reservationId}';`);
  assert.ok(winnerHash === hashA || winnerHash === hashB);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${"c".repeat(64)}');`)).acquired, false,
  "a crash after bind remains fenced and cannot rebind");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_provider_effect_in_flight_service('${reservationId}');`)).acquired, false,
  "generic acquire cannot bypass the Tavus capability fence");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${reservationId}','${"0".repeat(64)}');`)).outcome, "unauthorized");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.provider_effect_reservations
    SET provider_dispatched_at=now()-interval '25 minutes',tavus_webhook_capability_expires_at=now(),updated_at=now()
    WHERE id='${reservationId}';`), "expire the Tavus capability while preserving its duration invariant");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${reservationId}','${winnerHash}');`)).outcome, "unauthorized",
  "an expired callback capability cannot authorize provider-controlled bytes");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_reconcile_provider_effect_service(
      '019f0000-0000-7000-8000-000000006301','${reservationId}','reconciliation_absent','tavus_test_no_dispatch_2300'
    );
  `)), "t", "the capability-fence fixture is closed with explicit provider-absence evidence");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${reservationId}','${winnerHash}');`)).outcome, "unauthorized",
  "provider absence reconciliation revokes the callback capability");
}

function assertTavusDeliveryAndStageCapabilities(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000002320";
  const costEventId = "019f0000-0000-7000-8000-000000003320";
  const providerRef = "provider-tavus-delivery-stage";
  const reserve = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantDelta, fixture.agentDelta, "tavus-delivery-stage", reservationId, costEventId)));
  assert.equal(reserve.outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${reservationId}','${"e".repeat(64)}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${reservationId}','${providerRef}','https://tavus.daily.co/private-stage-room',null);`)).committed, true);
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_register_provider_transcript_service('${reservationId}','${fixture.tenantDelta}','${fixture.agentDelta}','video','${providerRef}');
  `)), "Tavus held transcript placeholder");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${reservationId}','${"e".repeat(64)}');`)).outcome, "authorized");
  const lowerBoundObservedAt = queryScalar(databaseUrl,
    `SELECT (provider_dispatched_at-interval '5 minutes 1 second')::text FROM public.provider_effect_reservations WHERE id='${reservationId}';`);
  const afterExpiryObservedAt = queryScalar(databaseUrl,
    `SELECT (tavus_webhook_capability_expires_at+interval '1 second')::text FROM public.provider_effect_reservations WHERE id='${reservationId}';`);
  for (const [suffix, observedAt] of [["1", lowerBoundObservedAt], ["2", new Date(Date.now() + 301_000).toISOString()], ["3", afterExpiryObservedAt]]) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_claim_tavus_webhook_service(
      '${reservationId}','${providerRef}','${"e".repeat(64)}','${suffix.repeat(64)}','019f0000-0000-7000-8000-00000000632${suffix}','${sqlLiteral(observedAt)}'::timestamptz
    );`)).outcome, "unauthorized", "out-of-window provider evidence is rejected before durable mutation");
  }
  assert.equal(queryScalar(databaseUrl,
    `SELECT count(*) FROM public.tavus_webhook_deliveries WHERE reservation_id='${reservationId}';`), "0");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${reservationId}');`)),
  "placeholder alone never proves Tavus customer delivery");
  assert.equal(queryScalar(databaseUrl, `SELECT customer_delivery_state FROM public.provider_effect_reservations WHERE id='${reservationId}';`), "held");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id='${reservationId}';`), "0");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_record_tavus_no_delivery_service('${reservationId}','${providerRef}','${"0".repeat(64)}','transcript_without_user_turn',now());`)),
  "an in-progress placeholder cannot be forged into final no-delivery evidence");

  const noDeliveryObservedAt = new Date().toISOString();
  const noDeliveryDigest = "f".repeat(64);
  const firstNoDeliveryClaim = "019f0000-0000-7000-8000-000000006324";
  const secondNoDeliveryClaim = "019f0000-0000-7000-8000-000000006325";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_claim_tavus_webhook_service(
    '${reservationId}','${providerRef}','${"e".repeat(64)}','${noDeliveryDigest}','${firstNoDeliveryClaim}','${noDeliveryObservedAt}'::timestamptz
  );`)).outcome, "claimed");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_tavus_webhook_service('${reservationId}','${noDeliveryDigest}','${firstNoDeliveryClaim}');`)), "t");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${reservationId}','${"e".repeat(64)}');`)).outcome, "authorized",
  "a retryable processing release preserves the callback capability");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_claim_tavus_webhook_service(
    '${reservationId}','${providerRef}','${"e".repeat(64)}','${noDeliveryDigest}','${secondNoDeliveryClaim}','${noDeliveryObservedAt}'::timestamptz
  );`)).outcome, "claimed");

  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_append_transcript_turns_service('video','${providerRef}','[{"role":"assistant","content":"greeting only"}]'::jsonb,now());
  `)), "assistant-only final transcript");
  const noDelivery = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_record_tavus_no_delivery_service('${reservationId}','${providerRef}','${noDeliveryDigest}','transcript_without_user_turn','${noDeliveryObservedAt}'::timestamptz);`));
  assert.deepEqual(noDelivery, { voided: true, replayed: false, customerDeliveryState: "voided" });
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_tavus_webhook_service('${reservationId}','${noDeliveryDigest}','${secondNoDeliveryClaim}');`)), "t");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${reservationId}','${"e".repeat(64)}');`)).outcome, "replayed_terminal");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE reservation_id='${reservationId}';`), "0");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.tavus_customer_delivery_receipts SET observed_at=now()-interval '8 days' WHERE reservation_id='${reservationId}';`),
    "age the durable no-delivery receipt past the first-observation freshness window");
  const persistedNoDeliveryObservedAt = queryScalar(databaseUrl,
    `SELECT observed_at::text FROM public.tavus_customer_delivery_receipts WHERE reservation_id='${reservationId}';`);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_record_tavus_no_delivery_service(
    '${reservationId}','${providerRef}','${noDeliveryDigest}','transcript_without_user_turn',
    '${sqlLiteral(persistedNoDeliveryObservedAt)}'::timestamptz
  );`)).replayed, true, "an exact durable no-delivery receipt replays indefinitely");

  const deliveredId = "019f0000-0000-7000-8000-000000002321";
  const deliveredRef = "provider-tavus-human-delivered";
  const delivered = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantDelta, fixture.agentDelta, "tavus-human-delivered", deliveredId, "019f0000-0000-7000-8000-000000003321")));
  assert.equal(delivered.outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_bind_tavus_webhook_capability_service('${deliveredId}','${"1".repeat(64)}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_provider_effect_service('${deliveredId}','${deliveredRef}','https://tavus.daily.co/private-human-room',null);`)).committed, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${deliveredId}','${"1".repeat(64)}');`)).outcome, "authorized");
  const webhookClaimToken = "019f0000-0000-7000-8000-000000006321";
  const webhookObservedAt = new Date().toISOString();
  const webhookDigest = "6".repeat(64);
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_register_provider_transcript_service('${deliveredId}','${fixture.tenantDelta}','${fixture.agentDelta}','video','${deliveredRef}');
  `)), "Tavus human transcript placeholder");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_claim_tavus_webhook_service(
    '${deliveredId}','${deliveredRef}','${"1".repeat(64)}','${webhookDigest}','${webhookClaimToken}','${webhookObservedAt}'::timestamptz
  );`)).outcome, "claimed");
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_append_transcript_turns_service('video','${deliveredRef}','[{"role":"user","content":"human participant spoke"}]'::jsonb,now());
    SELECT public.portal_record_tavus_customer_delivery_service('${deliveredId}','${deliveredRef}','${webhookDigest}','application.transcription_ready','${webhookObservedAt}'::timestamptz);
  `)), "durable Tavus human delivery receipt");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_complete_tavus_webhook_service('${deliveredId}','${webhookDigest}','${webhookClaimToken}');`)), "t");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_preflight_tavus_webhook_service('${deliveredId}','${"1".repeat(64)}');`)).outcome, "replayed_terminal",
  "a completed callback narrows the matching bearer to a body-free terminal acknowledgement");
  assert.equal(queryScalar(databaseUrl,
    `SELECT tavus_webhook_capability_revoked_at IS NOT NULL FROM public.provider_effect_reservations WHERE id='${deliveredId}';`), "t",
  "terminal completion durably revokes all non-terminal callback authority");
  assertSucceeded(runSql(databaseUrl, `UPDATE public.tavus_customer_delivery_receipts SET observed_at=now()-interval '8 days' WHERE reservation_id='${deliveredId}';`),
    "age the durable customer-delivery receipt past the first-observation freshness window");
  const deliveredObservedAt = queryScalar(databaseUrl,
    `SELECT observed_at::text FROM public.tavus_customer_delivery_receipts WHERE reservation_id='${deliveredId}';`);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_record_tavus_customer_delivery_service(
    '${deliveredId}','${deliveredRef}','${webhookDigest}','application.transcription_ready',
    '${sqlLiteral(deliveredObservedAt)}'::timestamptz
  );`)).replayed, true, "an exact durable customer-delivery receipt replays indefinitely");
  const activation = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${deliveredId}');`));
  assert.equal(activation.activated, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_activate_provider_effect_billing_service('${deliveredId}');`)).replayed, true,
  "first authenticated Tavus human receipt activates exactly once");

  const roomUrl = "https://tavus.daily.co/private-human-room";
  const firstHash = "2".repeat(64);
  const rotatedHash = "3".repeat(64);
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_create_tavus_stage_capability_service('${fixture.tenantBeta}','${fixture.agentBeta}','${deliveredId}','${firstHash}','${roomUrl}');`)),
  "cross-tenant stage capability creation is rejected");
  const created = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_create_tavus_stage_capability_service('${fixture.tenantDelta}','${fixture.agentDelta}','${deliveredId}','${firstHash}','${roomUrl}');`));
  assert.equal(created.created, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_resolve_tavus_stage_capability_service('${"4".repeat(64)}');`)).found, false,
  "a foreign capability hash cannot resolve another tenant room");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_resolve_tavus_stage_capability_service('${firstHash}');`)).roomUrl, roomUrl);
  const rotated = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_create_tavus_stage_capability_service('${fixture.tenantDelta}','${fixture.agentDelta}','${deliveredId}','${rotatedHash}','${roomUrl}');`));
  assert.equal(rotated.rotated, true, "lost raw capability can be replaced after process death");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_resolve_tavus_stage_capability_service('${firstHash}');`)).found, false,
  "rotation invalidates the previously exposed capability");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_resolve_tavus_stage_capability_service('${rotatedHash}');`)).found, true);
  assertSucceeded(runSql(databaseUrl, `UPDATE public.tavus_stage_capabilities SET expires_at=now()-interval '1 second' WHERE reservation_id='${deliveredId}';`), "expire stage capability deterministically");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_resolve_tavus_stage_capability_service('${rotatedHash}');`)).found, false,
  "expired stage capability is fail-closed");
}

function assertProviderReconciliationLease(databaseUrl) {
  const reservationId = "019f0000-0000-7000-8000-000000002020";
  // Existing unknown-barrier fixture was released; create a fresh durable
  // unknown row and lease only the worker, never the provider-effect state.
  const target = "019f0000-0000-7000-8000-000000002310";
  const reserve = queryJson(databaseUrl, asRoleSql("service_role", null,
    reservationInvocationSql(fixture.tenantGamma, fixture.agentGamma, "reconcile-lease", target, "019f0000-0000-7000-8000-000000003310", "recall")));
  assert.equal(reserve.outcome, "reserved");
  assertSucceeded(runSql(databaseUrl, asRoleSql("service_role", null, `
    SELECT public.portal_mark_provider_effect_in_flight_service('${target}');
    SELECT public.portal_mark_provider_effect_unknown_service('${target}','timeout');
  `)), "unknown reconciliation fixture");
  const token = "019f0000-0000-7000-8000-000000006100";
  const leased = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_lease_provider_effect_reconciliation_service('${token}',20,60);`));
  const row = leased.find((candidate) => candidate.reservationId === target);
  assert.ok(row);
  assert.equal(row.state, "unknown");
  assert.equal(row.leaseToken, token);
  assert.equal(typeof row.nextAttemptAt, "string");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${target}';`), "unknown",
    "worker lease never releases the financial barrier");
  const receipt = "019f0000-0000-7000-8000-000000006101";
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_ack_provider_effect_reconciliation_service('${target}','${token}','${receipt}','reconciliation_absent','recall_lookup_absent_310');`)), "t");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_ack_provider_effect_reconciliation_service('${target}','${token}','${receipt}','reconciliation_absent','recall_lookup_absent_310');`)), "t",
    "ack ambiguity replays the exact durable receipt after the lease is cleared");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.provider_effect_reservations WHERE id='${target}';`), "released");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.provider_effect_reconciliation_receipts WHERE reservation_id='${target}';`), "1");
  assert.equal(reservationId.length, target.length);
}

async function assertAiUsageConcurrencyCap(databaseUrl) {
  const aiMutationNames = [
    "portal_begin_ai_usage_reservation",
    "portal_mark_ai_usage_in_flight",
    "portal_commit_ai_usage",
    "portal_mark_ai_usage_unknown",
    "portal_release_ai_usage",
  ];
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN (${aiMutationNames.map((name) => `'${name}'`).join(",")});`), "0",
  "there are no browser-authenticated AI ledger wrappers to call");

  const rowsBeforeAttack = queryScalar(databaseUrl, "SELECT count(*) FROM public.ai_usage_reservations;");
  const costsBeforeAttack = queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events WHERE provider_id='openrouter';");
  assertFailed(runSql(databaseUrl, asRoleSql("authenticated", fixture.userAlpha, `SELECT public.portal_begin_ai_usage_reservation_service(
    '019f0000-0000-7000-8000-000000002890','019f0000-0000-7000-8000-000000003890','${fixture.tenantAlpha}','${fixture.agentAlpha}',null,
    'ai-auth-forged-envelope','chat_generation',2000000,2000000,10
  );`)), "authenticated caller cannot forge an AI token/cost envelope through the service RPC");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.ai_usage_reservations;"), rowsBeforeAttack,
    "denied authenticated AI mutation writes zero reservation rows");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events WHERE provider_id='openrouter';"), costsBeforeAttack,
    "denied authenticated AI mutation writes zero cost rows");

  const aiReservationsBeforeInvalidUuid = queryScalar(databaseUrl, "SELECT count(*) FROM public.ai_usage_reservations;");
  const aiCostsBeforeInvalidUuid = queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events;");
  for (const [label, reservationId, costEventId] of [
    ["reservation id", "11111111-1111-4111-8111-111111111111", "019f0000-0000-7000-8000-000000003942"],
    ["cost event id", "019f0000-0000-7000-8000-000000002942", "11111111-1111-4111-8111-111111111111"],
  ]) {
    assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
      '${reservationId}','${costEventId}','${fixture.tenantAlpha}','${fixture.agentAlpha}',null,
      'ai-invalid-uuid-${label}','chat_generation',20000,512,0.05
    );`)), `AI reservation rejects UUIDv4 ${label}`);
  }
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.ai_usage_reservations;"), aiReservationsBeforeInvalidUuid,
    "UUIDv4 AI reservation inputs write zero reservation rows");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events;"), aiCostsBeforeInvalidUuid,
    "UUIDv4 AI reservation inputs write zero cost rows");

  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '019f0000-0000-7000-8000-000000002891','019f0000-0000-7000-8000-000000003891','${fixture.tenantAlpha}','${fixture.agentBeta}',null,
    'ai-cross-tenant-agent','chat_generation',20000,512,0.05
  );`)), "service boundary rejects an agent from another tenant");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.ai_usage_reservations WHERE id='019f0000-0000-7000-8000-000000002891';"), "0",
    "cross-tenant rejection writes no reservation");

  const usageMissingReservation = "019f0000-0000-7000-8000-000000002889";
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_begin_ai_usage_reservation_service(
    '${usageMissingReservation}','019f0000-0000-7000-8000-000000003889','${fixture.tenantEpsilon}','${fixture.agentEpsilon}',null,
    'ai-missing-provider-usage','brain_generation',20000,512,0.05
  );`)).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${usageMissingReservation}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${usageMissingReservation}',0,0,null);`)).committed, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${usageMissingReservation}',0,0,null);`)).replayed, true,
  "the same missing-usage tuple replays after worst-case normalization");
  assert.equal(queryScalar(databaseUrl, "SELECT quantity::bigint::text||':'||source FROM public.cost_events WHERE id='019f0000-0000-7000-8000-000000003889';"),
    "20512:estimated", "missing provider usage commits the reserved worst-case envelope instead of zero spend");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events WHERE id='019f0000-0000-7000-8000-000000003889';"), "1");

  // A committed reservation must consume ACTUAL tokens, not retain its max
  // envelope. 458k + 100 actual + two exact 20,512-token envelopes remains
  // under 500k; retaining the first max envelope would reject the third begin.
  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.cost_events
    (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
    VALUES ('${fixture.tenantBeta}','019f0000-0000-7000-8000-000000004890','openrouter','ai.actual-cap.fixture','token',458000,0,0,'estimated',now());`),
  "AI actual-token capacity fixture");
  const actualReservation = "019f0000-0000-7000-8000-000000002892";
  const heldReservation = "019f0000-0000-7000-8000-000000002893";
  const preUnknownReservation = "019f0000-0000-7000-8000-000000002894";
  const beginBeta = (id, costId, key) => `SELECT public.portal_begin_ai_usage_reservation_service(
    '${id}','${costId}','${fixture.tenantBeta}','${fixture.agentBeta}',null,'${key}','chat_generation',20000,512,0.05
  );`;
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    beginBeta(actualReservation, "019f0000-0000-7000-8000-000000003892", "ai-actual-commit"))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${actualReservation}');`)).acquired, true);
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${actualReservation}',60,40,null);`)).committed, true);
  const exactCommitReplay = queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${actualReservation}',60,40,null);`));
  assert.equal(exactCommitReplay.replayed, true, "an exact AI commit replay returns the original receipt");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_commit_ai_usage_service('${actualReservation}',61,39,null);`)),
  "AI commit replay with different measured evidence conflicts");
  assert.equal(queryScalar(databaseUrl, "SELECT quantity::bigint::text FROM public.cost_events WHERE id='019f0000-0000-7000-8000-000000003892';"), "100",
    "AI cost evidence records actual committed tokens");
  assert.equal(queryScalar(databaseUrl, `SELECT actual_input_tokens::text||':'||actual_output_tokens::text
    FROM public.ai_usage_reservations WHERE id='${actualReservation}';`), "60:40",
  "a conflicting AI commit replay cannot rewrite measured usage");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.cost_events WHERE id='019f0000-0000-7000-8000-000000003892';"), "1",
  "AI commit replay leaves exactly one ledger row");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    beginBeta(heldReservation, "019f0000-0000-7000-8000-000000003893", "ai-after-actual"))).outcome, "reserved",
  "unused max envelope is returned to daily capacity at commit");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    beginBeta(preUnknownReservation, "019f0000-0000-7000-8000-000000003894", "ai-pre-unknown"))).outcome, "reserved");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${heldReservation}');`)).acquired, true);
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_unknown_service('${heldReservation}','ambiguous_timeout');`)), "t");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_unknown_service('${heldReservation}','ambiguous_timeout');`)), "t",
  "lost unknown receipt replays idempotently without changing the barrier");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_mark_ai_usage_in_flight_service('${preUnknownReservation}');`)).acquired, false,
  "an unknown outcome fences reservations that were acquired earlier but not dispatched");
  assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null,
    beginBeta("019f0000-0000-7000-8000-000000002895", "019f0000-0000-7000-8000-000000003895", "ai-after-unknown"))).outcome, "blocked_unknown",
  "an unresolved ambiguous inference blocks every new AI effect for the tenant");
  assert.equal(queryScalar(databaseUrl, "SELECT count(*) FROM public.ai_usage_reservations WHERE id='019f0000-0000-7000-8000-000000002895';"), "0");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_ai_usage_service('${preUnknownReservation}','not_dispatched');`)), "t");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_ai_usage_service('${preUnknownReservation}','not_dispatched');`)), "t",
  "lost pre-dispatch release receipt replays idempotently");
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_ai_usage_service('${heldReservation}','not_dispatched');`)), "f",
  "pre-dispatch evidence cannot release an effect that crossed the fence");
  assertFailed(runSql(databaseUrl, asRoleSql("service_role", null,
    `SELECT public.portal_release_ai_usage_service('${heldReservation}','reconciliation_absent');`)),
  "M5-01 has no unaudited OpenRouter reconciliation escape hatch");
  assert.equal(queryScalar(databaseUrl, `SELECT state FROM public.ai_usage_reservations WHERE id='${heldReservation}';`), "unknown",
    "ambiguous OpenRouter usage remains a durable tenant barrier");

  assertSucceeded(runSql(databaseUrl, `INSERT INTO public.cost_events
    (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
    VALUES ('${fixture.tenantGamma}','019f0000-0000-7000-8000-000000004900','openrouter','ai.cap.fixture','token',479488,0,0,'estimated',now());`),
  "AI daily cap-1 fixture");
  const begin = (id, costId, key) => `SELECT public.portal_begin_ai_usage_reservation_service(
    '${id}','${costId}','${fixture.tenantGamma}','${fixture.agentGamma}',null,'${key}','brain_generation',20000,512,0.05
  );`;
  const [first, second] = await Promise.all([
    runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      begin("019f0000-0000-7000-8000-000000002900", "019f0000-0000-7000-8000-000000003900", "ai-cap-parallel-a"))),
    runSqlAsync(databaseUrl, asRoleSql("service_role", null,
      begin("019f0000-0000-7000-8000-000000002901", "019f0000-0000-7000-8000-000000003901", "ai-cap-parallel-b"))),
  ]);
  assertSucceeded(first, "first concurrent AI reservation");
  assertSucceeded(second, "second concurrent AI reservation");
  const receipts = [parseLastJson(first.stdout), parseLastJson(second.stdout)];
  assert.deepEqual(receipts.map((row) => row.outcome).sort(), ["capped", "reserved"],
    "tenant serialization admits exactly one AI reservation at the daily token boundary");
  const winner = receipts[0].outcome === "reserved"
    ? { key: "ai-cap-parallel-a", id: "019f0000-0000-7000-8000-000000002900" }
    : { key: "ai-cap-parallel-b", id: "019f0000-0000-7000-8000-000000002901" };
  const replay = queryJson(databaseUrl, asRoleSql("service_role", null,
    begin("019f0000-0000-7000-8000-000000002909", "019f0000-0000-7000-8000-000000003909", winner.key)));
  assert.equal(replay.outcome, "replayed");
  assert.equal(replay.reservationId, winner.id, "AI replay keeps the original reservation identity");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.ai_usage_reservations WHERE tenant_id='${fixture.tenantGamma}' AND idempotency_key IN ('ai-cap-parallel-a','ai-cap-parallel-b');`), "1",
    "AI token cap cannot be oversubscribed by concurrent begins");
}

// O portao de prontidao do app exige a uniao inteira de capabilities de
// route.ts, nao so as que as migrations recentes publicam. A lista e lida do
// proprio arquivo do portao para o harness nunca divergir dele.
function readinessGateCapabilityNames() {
  const source = readFileSync(join(repositoryRoot, "apps", "portal", "src", "app", "api", "ready", "route.ts"), "utf8");
  const names = [];
  for (const match of source.matchAll(/const \w*SCHEMA_CAPABILITIES = Object\.freeze\(\[([\s\S]*?)\] as const\)/g)) {
    const body = match[1].replace(/\/\/[^\n]*/g, "");
    for (const name of body.matchAll(/"([A-Za-z0-9]+)"/g)) names.push(name[1]);
  }
  const unique = [...new Set(names)];
  assert.ok(unique.length >= 60, `the readiness gate list must be parsed in full, got ${unique.length}`);
  return unique;
}

// ADR-051 etapa 2 (0079): recibo duravel da admissao da closer da Billion. Aditiva: nao move a
// versao publicada. Prova isolamento do papel, teto diario por conta, revogacao e a reserva de video.
function assertBillionCloserAdmissionsPhase(databaseUrl) {
  const service = (sql) => queryJson(databaseUrl, asRoleSql("service_role", null, sql));
  const agent = fixture.agentAlpha;
  const adm = (n) => `019f0000-0079-4000-8000-${String(n).padStart(12, "0")}`;
  const hashA = "a".repeat(32);
  const hashB = "b".repeat(32);
  const issue = (id, hash, max = 6) => service(`SELECT public.portal_issue_billion_closer_admission_service('${id}'::uuid,'${agent}'::app.uuid_v7,'${hash}','portuguese','crm','trial','ai-label-2026-10-v1',now(),now()+interval '2 hours',${max});`).outcome;

  const capabilities = service("SELECT public.portal_schema_capabilities_service();");
  assert.equal(capabilities.version, 77, "0079 does not move the published version");
  assert.deepEqual(readinessGateCapabilityNames().filter((name) => capabilities[name] !== true), [], "0079 keeps every readiness capability true");

  for (const signature of [
    "public.portal_issue_billion_closer_admission_service(uuid,app.uuid_v7,text,text,text,text,text,timestamptz,timestamptz,integer)",
    "public.portal_check_billion_closer_admission_service(uuid)",
    "public.portal_reserve_billion_closer_video_service(uuid,integer)",
    "public.portal_revoke_billion_closer_account_service(text)",
  ]) {
    assert.equal(queryScalar(databaseUrl, `SELECT app.portal_service_role_only('${signature}');`), "t", `${signature} is service_role only`);
  }
  assert.equal(queryScalar(databaseUrl, "SELECT app.portal_table_locked_down('public.billion_closer_admissions'::regclass);"), "t", "the receipt table is locked down");

  assert.equal(issue(adm(1), hashA), "issued");
  assert.deepEqual(service(`SELECT public.portal_check_billion_closer_admission_service('${adm(1)}'::uuid);`), { valid: true, reason: "ok", agentId: agent });
  assert.equal(service(`SELECT public.portal_check_billion_closer_admission_service('${adm(99)}'::uuid);`).reason, "not_found");

  // Teto diario por conta: o quarto pedido com teto 3 e recusado, e outra conta nao e afetada.
  assert.equal(issue(adm(2), hashA, 3), "issued");
  assert.equal(issue(adm(3), hashA, 3), "issued");
  assert.equal(issue(adm(4), hashA, 3), "limit");
  assert.equal(issue(adm(5), hashB, 3), "issued");

  // Video: reserva uma vez por admissao, e a conta tem teto diario de salas.
  assert.equal(service(`SELECT public.portal_reserve_billion_closer_video_service('${adm(1)}'::uuid,1);`).outcome, "reserved");
  assert.equal(service(`SELECT public.portal_reserve_billion_closer_video_service('${adm(1)}'::uuid,1);`).outcome, "already");
  assert.equal(service(`SELECT public.portal_reserve_billion_closer_video_service('${adm(2)}'::uuid,1);`).outcome, "limit");
  assert.equal(service(`SELECT public.portal_reserve_billion_closer_video_service('${adm(99)}'::uuid,1);`).outcome, "invalid");

  // Revogacao: derruba as vigentes e bloqueia nova emissao por 24h.
  assert.equal(queryScalar(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_revoke_billion_closer_account_service('${hashA}');`)), "3");
  assert.equal(service(`SELECT public.portal_check_billion_closer_admission_service('${adm(1)}'::uuid);`).reason, "revoked");
  assert.equal(issue(adm(6), hashA), "revoked");
  assert.equal(service(`SELECT public.portal_reserve_billion_closer_video_service('${adm(3)}'::uuid,5);`).outcome, "invalid");

  // Expirada: a admissao deixa de valer mesmo sem revogacao.
  assertSucceeded(runSql(databaseUrl, `UPDATE public.billion_closer_admissions SET issued_at=now()-interval '3 hours', expires_at=now()-interval '1 hour' WHERE id='${adm(5)}';`), "expire a receipt for the test");
  assert.equal(service(`SELECT public.portal_check_billion_closer_admission_service('${adm(5)}'::uuid);`).reason, "expired");

  // Entrada invalida e recusada pelo banco, e a tabela nao e legivel por papeis de cliente.
  const badHash = runSql(databaseUrl, asRoleSql("service_role", null, `SELECT public.portal_issue_billion_closer_admission_service('${adm(7)}'::uuid,'${agent}'::app.uuid_v7,'not-hex','portuguese','crm','trial','v',now(),now()+interval '1 hour',6);`));
  assert.notEqual(badHash.status, 0, "a malformed account hash is refused by the table constraint");
  for (const role of ["anon", "authenticated", "service_role"]) {
    const read = runSql(databaseUrl, asRoleSql(role, null, "SELECT count(*) FROM public.billion_closer_admissions;"));
    assert.notEqual(read.status, 0, `${role} cannot read the receipt table directly`);
  }
}

// ADR-051 etapa 3 (0080): isencao de cobranca para tenant interno. Prova que (1) sem isencao e sem
// assinatura a reserva continua recusada, (2) com a isencao a sala e reservada sem assinatura, (3) os
// tetos de seguranca (salas sem entrega por periodo) continuam valendo, (4) a lista e travada e (5) o
// isento nao ganha assinatura nem cobranca.
function assertBillingExemptionPhase(databaseUrl) {
  const service = (sql) => queryJson(databaseUrl, asRoleSql("service_role", null, sql));
  // Tenant proprio da fase: sem assinatura, sem reservas e sem interferencia das outras fases.
  const tenant = "019f0000-0080-7000-8000-0000000000a1";
  const agent = "019f0000-0080-7000-8000-0000000000a2";
  assertSucceeded(runSql(databaseUrl, `
    INSERT INTO public.tenants (id, slug, legal_name, status, home_region, default_language, default_timezone)
    VALUES ('${tenant}', 'billing-exemption-fixture', 'Billing Exemption Fixture', 'active', 'local', 'en', 'UTC');
    INSERT INTO public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
    VALUES ('${tenant}','${agent}','Exemption fixture','sales','active','default');
  `), "exemption fixture tenant and agent");
  const id = (n) => `019f0000-0080-7000-8000-${String(n).padStart(12, "0")}`;
  const reserve = (n) => service(reservationInvocationSql(tenant, agent, `exemption-case-${n}`, id(n), id(n + 100), "tavus"));

  assert.equal(queryScalar(databaseUrl, "SELECT app.portal_table_locked_down('public.portal_billing_exemptions'::regclass);"), "t", "the exemption list is locked down");
  assert.equal(queryScalar(databaseUrl, "SELECT app.portal_service_role_only('public.portal_begin_provider_effect_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer)');"), "t", "the reservation RPC stays service_role only");

  const before = reserve(1);
  assert.equal(before.outcome, "capped", "without subscription or exemption the reservation is refused");
  assert.equal(before.status, "no_subscription");

  const grant = runSql(databaseUrl, `INSERT INTO public.portal_billing_exemptions(exempt_tenant, reason) VALUES ('${tenant}', 'harness: internal tenant of the product owner');`);
  assertSucceeded(grant, "grant the exemption as the database operator");
  assert.equal(reserve(2).outcome, "reserved", "an exempt tenant reserves a room without a subscription");
  assert.equal(reserve(3).outcome, "reserved");
  assert.equal(reserve(4).outcome, "reserved");
  const fourth = reserve(5);
  assert.equal(fourth.outcome, "capped", "the unproven-delivery safety cap still applies to an exempt tenant");
  assert.equal(fourth.bucket, "tavus_no_delivery_period");

  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.tenant_subscriptions WHERE tenant_id='${tenant}';`), "0", "no subscription row was invented");
  assert.equal(queryScalar(databaseUrl, `SELECT count(*) FROM public.billing_usage_outbox WHERE tenant_id='${tenant}';`), "0", "no billable usage exists for an exempt tenant");
  for (const role of ["anon", "authenticated", "service_role"]) {
    const read = runSql(databaseUrl, asRoleSql(role, null, "SELECT count(*) FROM public.portal_billing_exemptions;"));
    assert.notEqual(read.status, 0, `${role} cannot read or write the exemption list directly`);
  }
  // Limpa o que esta fase criou para nao mudar o estado das fases seguintes.
  assertSucceeded(runSql(databaseUrl, `
    DELETE FROM public.provider_effect_reservations WHERE tenant_id='${tenant}';
    DELETE FROM public.cost_events WHERE tenant_id='${tenant}';
    DELETE FROM public.portal_billing_exemptions WHERE exempt_tenant='${tenant}';
    DELETE FROM public.agents WHERE tenant_id='${tenant}';
    DELETE FROM public.tenants WHERE id='${tenant}';
  `), "clean the exemption fixtures");
}

function assertBusinessActionGrantsCapabilityRepairPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 77, "0078 keeps the published version the app accepts");
  const failing = readinessGateCapabilityNames().filter((name) => capabilities[name] !== true);
  assert.deepEqual(failing, [], "the final schema publishes every capability the readiness gate requires");
  assert.equal(capabilities.businessActionGrants, true);
  assert.equal(queryScalar(databaseUrl, `
    SELECT app.portal_service_role_only('public.portal_set_business_action_agent_settings_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,boolean,boolean)');
  `), "t", "the proof names the live five-argument signature");
  assert.equal(queryScalar(databaseUrl, `
    SELECT to_regprocedure('public.portal_set_business_action_agent_settings_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,boolean)') IS NULL;
  `), "t", "the four-argument overload stays removed");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='app' AND p.proname IN ('portal_schema_capabilities_v73','portal_schema_capabilities_v77');
  `), "2", "the previous capability functions stay chained under the app schema");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM information_schema.routine_privileges
    WHERE specific_schema='public' AND routine_name='portal_schema_capabilities_service'
      AND grantee IN ('PUBLIC','anon','authenticated');
  `), "0", "only service_role may read the published capabilities");
  // A flag continua provando algo: sem a funcao de cinco argumentos ela cai.
  // A mutacao roda numa transacao que sempre termina em ROLLBACK.
  const rows = queryRows(databaseUrl, `
    BEGIN;
    DROP FUNCTION public.portal_set_business_action_agent_settings_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,boolean,boolean);
    SELECT public.portal_schema_capabilities_service()->>'businessActionGrants';
    ROLLBACK;
  `).filter((line) => line === "true" || line === "false");
  assert.equal(rows.at(-1), "false", "businessActionGrants falls when the live settings RPC is gone");
}

function assertSchemaCapabilityPublicationPhase(databaseUrl) {
  const capabilities = queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"));
  assert.equal(capabilities.version, 77);
  for (const name of READINESS_INTEGRATION_CAPABILITIES) {
    assert.equal(capabilities[name], true, `${name} must be published true by the final schema`);
  }
  assert.equal(capabilities.portalTextPreviewAuthorityRepair, true, "the authority repair proof is inherited");
  assert.equal(capabilities.aiUsageTimeoutSettlementEnabled, false, "inherited flags keep their values");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='app' AND p.proname='portal_schema_capabilities_v73';
  `), "1", "the previous capability function stays chained under the app schema");
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*) FROM information_schema.routine_privileges
    WHERE specific_schema='public' AND routine_name='portal_schema_capabilities_service'
      AND grantee IN ('PUBLIC','anon','authenticated');
  `), "0", "only service_role may read the published capabilities");
  // Cada flag cai quando o objeto que ela prova some. A mutação roda numa
  // transação que sempre termina em ROLLBACK, então o catálogo não muda.
  const flagWithin = (mutation, flag) => queryRows(databaseUrl, `
    BEGIN; ${mutation} SELECT public.portal_schema_capabilities_service()->>'${flag}'; ROLLBACK;
  `).filter((line) => line === "true" || line === "false").at(-1);
  assert.equal(flagWithin("DROP INDEX public.knowledge_chunks_simple_fts;", "hybridKnowledgeRetrieval"), "false",
    "hybridKnowledgeRetrieval falls when the FTS index is gone");
  assert.equal(flagWithin("DROP FUNCTION public.portal_search_knowledge_hybrid_service(app.uuid_v7,text,jsonb,integer);", "hybridKnowledgeRetrieval"), "false",
    "hybridKnowledgeRetrieval falls when the service RPC is gone");
  assert.equal(flagWithin("ALTER TABLE public.conversation_turns DISABLE TRIGGER conversation_turns_append_only;", "conversationTurnRedactionProjector"), "false",
    "conversationTurnRedactionProjector falls when the append-only guard is disabled");
  for (const signature of [
    "public.portal_begin_ai_usage_reservation_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,integer,integer,numeric)",
    "public.portal_mark_ai_usage_in_flight_service(app.uuid_v7)",
    "public.portal_commit_ai_usage_service(app.uuid_v7,integer,integer,numeric)",
    "public.portal_release_ai_usage_service(app.uuid_v7,text)",
    "public.portal_mark_ai_usage_unknown_service(app.uuid_v7,text)",
  ]) {
    assert.equal(flagWithin(`ALTER FUNCTION ${signature} RESET lock_timeout;`, "aiLedgerTimeoutsBounded"), "false", `aiLedgerTimeoutsBounded falls when ${signature} loses its lock_timeout`);
  }
  for (const name of SCHEMA_PUBLICATION_CAPABILITIES) {
    assert.equal(queryJson(databaseUrl, asRoleSql("service_role", null, "SELECT public.portal_schema_capabilities_service();"))[name], true, `${name} is intact after the rolled-back mutations`);
  }
}

// CREATE OR REPLACE FUNCTION troca a configuração por função (proconfig) pela
// que a nova definição declara. A 0049 publicou lock_timeout/statement_timeout
// nas cinco RPCs de mutação do ledger de IA; 0067, 0073 e 0074 redefiniram
// begin, commit e mark sem repetir o SET. Esta asserção roda no fim, depois de
// todas as redefinições, para que a próxima omissão falhe aqui e não em produção.
function assertAiLedgerTimeoutsSurviveLaterRedefinitions(databaseUrl) {
  assert.equal(queryScalar(databaseUrl, `
    SELECT count(*)
    FROM (VALUES
      ('public.portal_begin_ai_usage_reservation_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,integer,integer,numeric)'::regprocedure),
      ('public.portal_mark_ai_usage_in_flight_service(app.uuid_v7)'::regprocedure),
      ('public.portal_commit_ai_usage_service(app.uuid_v7,integer,integer,numeric)'::regprocedure),
      ('public.portal_release_ai_usage_service(app.uuid_v7,text)'::regprocedure),
      ('public.portal_mark_ai_usage_unknown_service(app.uuid_v7,text)'::regprocedure)
    ) AS expected(oid)
    JOIN pg_proc p ON p.oid=expected.oid
    WHERE coalesce(p.proconfig,'{}'::text[])
      @> ARRAY['lock_timeout=2s','statement_timeout=15s'];
  `), "5", "all AI ledger mutation RPCs still publish bounded server-side timeouts after the latest migration");
}

function dailyCostFixturesSql(count) {
  return Array.from({ length: count }, (_, index) => {
    const id = `019f0000-0000-7000-8000-${String(4000 + index).padStart(12, "0")}`;
    return `INSERT INTO public.cost_events (tenant_id,id,provider_id,service,unit_type,quantity,unit_cost_usd,amount_usd,source,occurred_at)
      VALUES ('${fixture.tenantAlpha}','${id}','tavus','cap.fixture','conversation',1,0,0,'estimated',now());`;
  }).join("\n");
}

function authPreludeSql() {
  return `
    -- Papeis sao do cluster, nao do banco de teste. Com um banco externo compartilhado (a CI roda os tres
    -- perfis em sequencia no mesmo Postgres), o segundo perfil encontrava os papeis do primeiro e falhava com
    -- "role already exists". Criar so quando falta mantem o primeiro uso identico e o segundo idempotente.
    DO $roles$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT BYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
        CREATE ROLE supabase_auth_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT BYPASSRLS;
      END IF;
    END
    $roles$;
    CREATE SCHEMA auth AUTHORIZATION postgres;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now(),
      -- Espelham as colunas reais do Supabase. Precisam existir aqui porque o
      -- dominio grava a claim de ator em raw_app_meta_data (0064), e um stub
      -- sem elas deixaria o harness verde contra um schema que producao nao
      -- tem -- exatamente o tipo de divergencia que o harness existe pra pegar.
      raw_app_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path = ''
    AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    REVOKE ALL ON SCHEMA auth FROM PUBLIC;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, supabase_auth_admin;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, supabase_auth_admin;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT USAGE ON SEQUENCES TO anon, authenticated, service_role;
  `;
}

function postPortablePreludeSql() {
  return `
    GRANT USAGE ON SCHEMA public, app TO anon, authenticated, supabase_auth_admin;
    GRANT USAGE ON TYPE app.uuid_v7 TO anon, authenticated, supabase_auth_admin;
    INSERT INTO auth.users (id, email) VALUES
      ('${fixture.userAlpha}', 'alpha@example.test'),
      ('${fixture.userBeta}', 'beta@example.test'),
      ('${fixture.userGamma}', 'gamma@example.test'),
      ('${fixture.userDelta}', 'delta@example.test');
    INSERT INTO public.tenants (id, slug, legal_name, status, home_region, default_language, default_timezone) VALUES
      ('${fixture.tenantAlpha}', 'portal-harness-alpha', 'Portal Harness Alpha', 'active', 'local', 'en', 'UTC'),
      ('${fixture.tenantBeta}', 'portal-harness-beta', 'Portal Harness Beta', 'active', 'local', 'en', 'UTC'),
      ('${fixture.tenantGamma}', 'portal-harness-gamma', 'Portal Harness Gamma', 'active', 'local', 'en', 'UTC'),
      ('${fixture.tenantDelta}', 'portal-harness-delta', 'Portal Harness Delta', 'active', 'local', 'en', 'UTC'),
      ('${fixture.tenantEpsilon}', 'portal-harness-epsilon', 'Portal Harness Epsilon', 'active', 'local', 'en', 'UTC'),
      ('${fixture.tenantZeta}', 'portal-harness-zeta', 'Portal Harness Zeta', 'active', 'local', 'en', 'UTC');
    INSERT INTO public.agents (tenant_id, id, name, role_type, status, disclosure_profile_id) VALUES
      ('${fixture.tenantAlpha}', '${fixture.agentAlpha}', 'Harness Agent Alpha', 'sales', 'active', 'default'),
      ('${fixture.tenantBeta}', '${fixture.agentBeta}', 'Harness Agent Beta', 'sales', 'active', 'default'),
      ('${fixture.tenantGamma}', '${fixture.agentGamma}', 'Harness Agent Gamma', 'sales', 'active', 'default'),
      ('${fixture.tenantDelta}', '${fixture.agentDelta}', 'Harness Agent Delta', 'sales', 'active', 'default'),
      ('${fixture.tenantEpsilon}', '${fixture.agentEpsilon}', 'Harness Agent Epsilon', 'sales', 'active', 'default'),
      ('${fixture.tenantZeta}', '${fixture.agentZeta}', 'Harness Agent Zeta', 'sales', 'active', 'default'),
      ('${fixture.tenantAlpha}', '019f6de0-0000-7000-8000-0000000a0001', 'Rafaela Harness Seed', 'sales', 'active', 'default');
    CREATE TABLE public.axtro_supabase_test_migrations (
      version integer PRIMARY KEY,
      filename text NOT NULL,
      checksum_sha256 text NOT NULL CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
      applied_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.axtro_supabase_test_barriers (
      name text PRIMARY KEY
    );
  `;
}

// Minimal stand-in for the real Supabase Vault (pgsodium-backed) extension,
// which does not exist in a vanilla local PostgreSQL 17 cluster. Mirrors
// only the surface 0052's and 0053's RPCs call (vault.create_secret,
// vault.secrets for direct delete, vault.decrypted_secrets for the 0053
// read) so those migrations can be proven end to end locally; there is no
// encryption at rest here (fine for a disposable test cluster torn down at
// the end of this run) and production runs against the real managed Vault,
// never this stub. secrets_name_idx replicates the real Vault's own unique
// partial index on name -- without it this stub is unfaithful in exactly the
// way that let portal_connect_google_calendar_service's original
// create-before-delete ordering bug (reconnect collides on the tenant's
// deterministic secret name) pass the harness silently; see the reconnect
// assertions below, which now depend on this index actually being enforced.
//
// vault.decrypted_secrets: this view's column shape (id, name, description,
// secret, decrypted_secret, created_at, updated_at -- omitting the real
// extension's key_id/nonce, internal encryption metadata 0053's RPC never
// reads) matches the real column set confirmed empirically against this
// project's own hosted Supabase instance (ovctadcrvnfpgxzplupp) via
// information_schema.columns -- see 0053's own header comment. Since this
// stub's vault.secrets never actually encrypts anything (secret is already
// plaintext, same disposable-cluster rationale as above), decrypted_secret
// here is simply secret verbatim -- faithful to the real view's *shape*,
// not its cryptography.
function vaultPreludeSql() {
  return `
    CREATE SCHEMA vault AUTHORIZATION postgres;
    CREATE TABLE vault.secrets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text,
      description text NOT NULL DEFAULT '',
      secret text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX secrets_name_idx ON vault.secrets(name) WHERE name IS NOT NULL;
    CREATE OR REPLACE FUNCTION vault.create_secret(new_secret text, new_name text DEFAULT NULL, new_description text DEFAULT NULL)
    RETURNS uuid LANGUAGE plpgsql AS $$
    DECLARE v_id uuid;
    BEGIN
      INSERT INTO vault.secrets(name, description, secret) VALUES (new_name, coalesce(new_description, ''), new_secret) RETURNING id INTO v_id;
      RETURN v_id;
    END $$;
    CREATE VIEW vault.decrypted_secrets AS
      SELECT id, name, description, secret, secret AS decrypted_secret, created_at, updated_at
      FROM vault.secrets;
    REVOKE ALL ON SCHEMA vault FROM PUBLIC;
  `;
}

function asRoleSql(role, userId, sql) {
  const claim = userId === null ? "" : `SET request.jwt.claim.sub = '${userId}';`;
  return `SET ROLE ${role}; ${claim} ${sql} RESET ROLE;`;
}

async function resolveBaseDatabaseUrl() {
  if (externalDatabaseUrl !== undefined) {
    if (process.env.AXTRO_ALLOW_LOCAL_DATABASE_URL !== "1") {
      throw new Error("AXTRO_LOCAL_DATABASE_URL requires AXTRO_ALLOW_LOCAL_DATABASE_URL=1");
    }
    return database.parseLocalDatabaseUrl(externalDatabaseUrl);
  }
  if (postgresBin === null) throw new Error("PostgreSQL 17 binaries are required for the Supabase portal integration test");
  assertPostgres17WithPgvector(postgresBin);
  temporaryDirectory = mkdtempSync(join(tmpdir(), "axtro-portal-postgres-"));
  const port = await reserveLocalPort();
  run(join(postgresBin, "initdb"), [
    "--no-locale", "--encoding=UTF8", "--username=postgres", "--auth=trust",
    "--set", "shared_memory_type=mmap", "--set", "dynamic_shared_memory_type=mmap",
    "--pgdata", temporaryDirectory,
  ], "cluster initialization");
  run(join(postgresBin, "pg_ctl"), [
    "--pgdata", temporaryDirectory,
    "--log", join(temporaryDirectory, "postgres.log"),
    "--options", `-h 127.0.0.1 -p ${port}`,
    "--wait", "start",
  ], "cluster startup");
  cluster = { pgCtl: join(postgresBin, "pg_ctl"), dataDirectory: temporaryDirectory };
  return `postgresql://postgres@127.0.0.1:${port}/postgres`;
}

function runFile(databaseUrl, path) {
  return spawnSync(psqlPath, psqlArgs(databaseUrl, ["--file", path]), { encoding: "utf8", env: childEnvironment() });
}

function runSql(databaseUrl, sql) {
  return spawnSync(psqlPath, psqlArgs(databaseUrl, ["--command", sql]), { encoding: "utf8", env: childEnvironment() });
}

function runSqlAsync(databaseUrl, sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(psqlPath, psqlArgs(databaseUrl, ["--command", sql]), { env: childEnvironment() });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function waitForMilliseconds(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function runConcurrentSqlBehindBarrier(databaseUrl, entries, barrierName) {
  const promises = entries.map(({ lockId, sql }) => runSqlAsync(databaseUrl, `
    BEGIN;
    SELECT pg_advisory_xact_lock(${lockId});
    DO $barrier$
    DECLARE
      deadline timestamptz := clock_timestamp() + interval '5 seconds';
    BEGIN
      LOOP
        EXIT WHEN EXISTS (
          SELECT 1 FROM public.axtro_supabase_test_barriers WHERE name='${sqlLiteral(barrierName)}'
        );
        IF clock_timestamp() >= deadline THEN
          RAISE EXCEPTION 'concurrency barrier timeout';
        END IF;
        PERFORM pg_sleep(0.01);
      END LOOP;
    END
    $barrier$;
    ${sql}
    COMMIT;
  `));
  try {
    await Promise.all(entries.map(({ lockId }) => waitForAdvisoryLockHolder(databaseUrl, lockId)));
    assertSucceeded(runSql(databaseUrl,
      `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${sqlLiteral(barrierName)}') ON CONFLICT DO NOTHING;`),
    `release ${barrierName} barrier`);
    return await Promise.all(promises);
  } finally {
    runSql(databaseUrl,
      `INSERT INTO public.axtro_supabase_test_barriers(name) VALUES ('${sqlLiteral(barrierName)}') ON CONFLICT DO NOTHING;`);
    await Promise.allSettled(promises);
    runSql(databaseUrl,
      `DELETE FROM public.axtro_supabase_test_barriers WHERE name='${sqlLiteral(barrierName)}';`);
  }
}

async function waitForApplicationWait(databaseUrl, applicationName, waitEvent) {
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    const waiting = queryScalar(databaseUrl, `
      SELECT EXISTS(
        SELECT 1
        FROM pg_stat_activity
        WHERE datname=current_database()
          AND application_name='${sqlLiteral(applicationName)}'
          AND state='active'
          AND wait_event='${sqlLiteral(waitEvent)}'
      );
    `);
    if (waiting === "t") return;
    assert.equal(waiting, "f", `unexpected application waiter probe for ${applicationName}`);
    await waitForMilliseconds(10);
  }
  throw new Error(`timed out waiting for ${applicationName} on ${waitEvent}`);
}

async function waitForBlockedApplicationLocks(databaseUrl, applicationNames) {
  const deadline = Date.now() + 3_000;
  const expected = [...applicationNames].sort();
  const namesSql = applicationNames.map((name) => `'${sqlLiteral(name)}'`).join(",");
  while (Date.now() < deadline) {
    const blocked = queryRows(databaseUrl, `
      SELECT DISTINCT a.application_name
      FROM pg_stat_activity a
      JOIN pg_locks l ON l.pid=a.pid
      WHERE a.datname=current_database()
        AND a.application_name IN (${namesSql})
        AND a.state='active'
        AND a.wait_event_type='Lock'
        AND NOT l.granted
      ORDER BY a.application_name;
    `);
    if (blocked.length === expected.length && blocked.every((name, index) => name === expected[index])) return;
    await waitForMilliseconds(10);
  }
  throw new Error(`timed out waiting for blocked application locks ${expected.join(",")}`);
}

async function waitForAdvisoryLockHolder(databaseUrl, lockId) {
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    const acquired = queryScalar(databaseUrl, `SELECT pg_try_advisory_lock(${lockId});`);
    if (acquired === "f") return;
    assert.equal(acquired, "t", `unexpected advisory lock probe result for ${lockId}`);
    await waitForMilliseconds(10);
  }
  throw new Error(`timed out waiting for advisory lock ${lockId}`);
}

function psqlArgs(databaseUrl, tail) {
  return ["--no-psqlrc", "--no-password", "--tuples-only", "--no-align", "--set", "ON_ERROR_STOP=1", "--dbname", databaseUrl, ...tail];
}

function queryScalar(databaseUrl, sql) {
  const result = runSql(databaseUrl, sql);
  assertSucceeded(result, `scalar query: ${sql.trim().slice(0, 100)}`);
  return result.stdout.trim().split("\n").filter((line) => line !== "SET" && line !== "RESET").at(-1) ?? "";
}

function queryRows(databaseUrl, sql) {
  const result = runSql(databaseUrl, sql);
  assertSucceeded(result, "row query");
  return result.stdout.trim().split("\n").filter(Boolean);
}

function queryJson(databaseUrl, sql) {
  const result = runSql(databaseUrl, sql);
  assertSucceeded(result, "JSON query");
  return parseLastJson(result.stdout);
}

function parseLastJson(output) {
  const line = output.trim().split("\n").filter((value) => value.startsWith("{") || value.startsWith("[")).at(-1);
  if (line === undefined) throw new Error(`Expected JSON output, received: ${output.trim()}`);
  return JSON.parse(line);
}

function firstOutcome(output) {
  return parseLastJson(output).outcome;
}

function assertSucceeded(result, phase) {
  if (result.status !== 0) {
    const detail = [result.stderr, result.stdout].filter(Boolean).join("\n").trim();
    throw new Error(`Supabase portal integration failed during ${phase}${detail === "" ? "" : `: ${detail}`}`);
  }
}

function assertFailed(result, phase, expectedDetail = null) {
  if (result.status === 0) throw new Error(`Supabase portal integration expected failure during ${phase}`);
  if (expectedDetail !== null) {
    const detail = [result.stderr, result.stdout].filter(Boolean).join("\n");
    assert.match(detail, expectedDetail, `${phase} must fail with the expected SQLSTATE`);
  }
}

function createDatabase(baseUrl, executable, name) {
  const result = spawnSync(executable, psqlArgs(baseUrl, ["--command", `CREATE DATABASE ${quoteIdentifier(name)};`]), { encoding: "utf8", env: childEnvironment() });
  assertSucceeded(result, "test database creation");
}

function dropDatabase(baseUrl, executable, name) {
  const result = spawnSync(executable, psqlArgs(baseUrl, ["--command", `DROP DATABASE IF EXISTS ${quoteIdentifier(name)} WITH (FORCE);`]), { encoding: "utf8", env: childEnvironment() });
  assertSucceeded(result, "test database cleanup");
}

function databaseUrlFor(baseUrl, databaseName) {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

function databaseUrlWithUser(databaseUrl, username) {
  const parsed = new URL(databaseUrl);
  parsed.username = username;
  parsed.password = "";
  return parsed.toString();
}

function quoteIdentifier(value) {
  return `"${value.replaceAll('"', '""')}"`;
}

function sqlLiteral(value) {
  return value.replaceAll("'", "''");
}

function childEnvironment() {
  // No macOS o postmaster aborta com "became multithreaded during startup" quando
  // nenhum locale válido está definido (shell sem LANG/LC_ALL, como os do
  // agente), e o pg_ctl só devolve "não pode iniciar o servidor". Só afeta o
  // cluster temporário local; o CI usa AXTRO_LOCAL_DATABASE_URL.
  const source = process.platform === "darwin" && !process.env.LC_ALL
    ? { ...process.env, LC_ALL: "en_US.UTF-8" }
    : process.env;
  return database.createSanitizedPsqlEnvironment(source);
}

function resolvePostgresBin() {
  const configured = process.env.AXTRO_POSTGRES_BIN;
  if (configured !== undefined) return configured;
  const homebrewPostgres17 = "/opt/homebrew/opt/postgresql@17/bin";
  return existsSync(join(homebrewPostgres17, "initdb")) ? homebrewPostgres17 : null;
}

function assertPostgres17WithPgvector(directory) {
  const version = spawnSync(join(directory, "postgres"), ["--version"], { encoding: "utf8", env: childEnvironment() });
  if (version.status !== 0 || !/\b17\./.test(version.stdout ?? "")) throw new Error("AXTRO_POSTGRES_BIN must contain PostgreSQL 17 binaries");
  const sharedir = spawnSync(join(directory, "pg_config"), ["--sharedir"], { encoding: "utf8", env: childEnvironment() });
  if (sharedir.status !== 0 || !existsSync(join((sharedir.stdout ?? "").trim(), "extension", "vector.control"))) {
    throw new Error("PostgreSQL 17 with pgvector is required. Install matching pgvector or set AXTRO_POSTGRES_BIN.");
  }
}

function reserveLocalPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close(() => reject(new Error("Unable to reserve a local PostgreSQL port")));
        return;
      }
      server.close((error) => error === undefined ? resolve(address.port) : reject(error));
    });
  });
}

function run(executable, args, phase) {
  const result = spawnSync(executable, args, { encoding: "utf8", env: childEnvironment() });
  if (result.status !== 0) {
    const detail = [result.stderr, result.stdout].filter(Boolean).join("\n").trim();
    throw new Error(`Local PostgreSQL ${phase} failed${detail === "" ? "" : `: ${detail}`}`);
  }
}

function cleanupResources() {
  if (cleanupStarted) return [];
  cleanupStarted = true;
  const errors = [];
  if (baseDatabaseUrl !== undefined && testDatabaseName !== undefined) {
    try { dropDatabase(baseDatabaseUrl, psqlPath, testDatabaseName); } catch (error) { errors.push(error instanceof Error ? error.message : "test database cleanup failed"); }
    const dropProbe = runSql(baseDatabaseUrl, "DROP ROLE IF EXISTS portal_runtime_probe;");
    if (dropProbe.status !== 0) errors.push("portal runtime probe role cleanup failed");
  }
  let clusterStopped = cluster === undefined;
  if (cluster !== undefined) {
    const stop = spawnSync(cluster.pgCtl, ["--pgdata", cluster.dataDirectory, "--wait", "--mode", "immediate", "stop"], { encoding: "utf8", env: childEnvironment() });
    if (stop.status === 0) clusterStopped = true;
    else errors.push("temporary PostgreSQL cluster did not stop cleanly");
  }
  if (temporaryDirectory !== undefined && clusterStopped) {
    try { rmSync(temporaryDirectory, { recursive: true, force: true }); } catch (error) { errors.push(error instanceof Error ? error.message : "temporary directory cleanup failed"); }
  } else if (temporaryDirectory !== undefined) {
    errors.push(`temporary PostgreSQL directory retained for inspection: ${temporaryDirectory}`);
  }
  return errors;
}
