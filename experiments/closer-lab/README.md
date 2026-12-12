# Closer evidence lab

IMP-01 and ADR-049. This is an executable synthetic regression lab. It does not
call a closer model, grade natural conversation quality or authorize promotion.
It is outside the pnpm workspace and outside the synchronous audio path.

Run the default report without installing optional tooling:

```sh
pnpm quality:closer
node --test tests/golden/*.test.mjs
```

`quality:closer` builds existing workspace packages, then prints deterministic
JSON matching `report.schema.json`. The corpus intentionally contains missing
disclosure, late consent, cross-tenant and ambiguous-effect negatives. Its
aggregate decision is blocked. Exit zero means report generation succeeded,
not that a candidate passed a promotion gate. Promptfoo separately asserts
the expected block or human-review result for each of ten fixed scenarios.
No raw result, subject reference, checkout URL, transcript or tenant/session
identifier is included in the report.

The read-only canonical projection joins ActionIntent and ToolExecutionReceipt
by tenant, session and intent, checks the exact recognized tool/action pairing,
success semantics, chronology, result shape and canonical effect hash. It
distinguishes lead registration, dispatched meeting and created checkout link.
Reservation, pending approval, provider ambiguity and model completion claims
cannot establish these effects. Payment confirmation has no canonical tool
result producer here and stays unavailable. No checkout result proves payment.

Disclosure and subject/purpose-specific consent use canonical records and
version/chronology checks. An evaluation annotation is never their authority.
Later revocation/expiry conservatively removes current consent authority. The
projection is not a historical audit of whether past effects were lawful.
Duplicate records replay idempotently; conflicting identities fail closed.
Inputs must be supplied by authenticated canonical storage. Structural shape
and a hash do not authenticate arbitrary model-created receipts. Current Portal
business-action bridge receipts use another shape and have no consumer or
adapter wired to this projection. Production funnel/dashboard integration is
still a separate governed task.

Comparisons require identical scenario expectations, tenant/session/subject,
reference clock, disclosure/consent proofs, locale and evaluator version.
Executions can differ across version candidates. Critical violations,
regressions and unresolved effects block the candidate. Human review is always
required. The lab explicitly uses evaluator 2.0.0: naturalness is unmeasured and
excluded from its five-dimension numerical mean. Historical evaluator major 0/1
retains the legacy six-dimension mean for reproducibility, including its human
review marker. This legacy average is not a new measured quality claim. Existing
result fields remain available, but malformed results and non-finite scores or
costs no longer cross the pilot gate. Different evaluator versions are rejected
within a candidate comparison; advancing the algorithm requires an explicit
version change and re-evaluation, without rewriting historical results.

## Optional Promptfoo integration

Tooling is isolated development-only and exact-pinned in this directory. The
evaluated Promptfoo 0.123.1 was rejected because full registry audit reported
unpatched node-forge `GHSA-86w9-cpqp-85rv` through jks-js. On 2026-11-16 the
0.116.7 pin itself started failing the high-severity audit (zod, openai and the
@adaline providers it pulls in), so the pin moved to Promptfoo 0.125.1 (MIT),
which no longer depends on node-forge. That audit only covered packages
available on that date. Transitive overrides in the lab manifest follow.

| Dependency | Exact version | Reason |
| --- | --- | --- |
| basic-ftp | 6.2.6 | Directory parser CPU denial of service and later advisories through 6.2.3 |
| drizzle-orm | 0.45.2 | Identifier escaping SQL injection |
| mathjs | 15.2.0 | Unsafe object property setters |
| sharp | 0.35.5 | libvips/libheif advisories |
| tmp | 0.2.7 | Path traversal, including bypass in 0.2.6 |
| csv-parse | 7.0.2 | Prototype replacement via columns |
| fast-xml-parser | 5.12.1 | XML comment/CDATA injection and later advisories through 5.11.2 |
| uuid | 11.1.1 | Buffer bounds checks |
| better-sqlite3 | 13.0.3 | Historical override, absent from the 0.125.1 dependency tree |

Compatibility evidence covers only the local custom provider and structural
assertions used here. These overrides do not establish compatibility of the
unused cloud, database, image or model providers. Full local registry audit on
2026-10-01 found zero advisories across the final 633-package isolated tree.
Future installation must rerun the live audit, without advisory suppressions.

```sh
cd experiments/closer-lab
npm ci --ignore-scripts --no-fund --no-audit
npm audit --audit-level=high
```

The default tests and app build do not need this tree. Keep npm lifecycle
scripts disabled. Include optional packages for the platform. Promptfoo 0.125.1
uses `@libsql/client` 0.18.0, `libsql` 0.5.29 and its native platform package
(e.g. `@libsql/darwin-arm64` 0.5.29). No manual source build is necessary.
Run from the repository root after the workspace build and optional install.

```sh
node experiments/closer-lab/run.mjs --promptfoo
```

Before spawning the CLI, the runner checks the package versions, npm's installed
integrity records against the committed lock, resolution paths, CLI entrypoint
and native binding for this OS and architecture. Those checks assume a trusted
local install. npm validates archive bytes at installation time. The runner
cannot verify arbitrary changes made inside installed packages afterward.

The 2026-12-12 local smoke used Node 26.10.0 and Promptfoo 0.125.1 on macOS
arm64. It passed ten offline assertions. The runner checks each unique scenario
ID, expected decision, local provider and actual grading result. It rejects an
incomplete set even when the totals claim ten successes.

The CLI runs inside a temporary working directory with an isolated config and
`--no-share --no-cache --no-write --no-table --no-progress-bar --max-concurrency 1`.
Temporary CLI database/config/output files are removed afterward. Only the
content-free comparison artifact is printed. The child receives an explicit
environment allowlist, telemetry/update/remote-generation disable flags, and no
provider credentials, proxy, NODE_OPTIONS or cloud credentials.

The preload rejects fetch, common Node HTTP/TCP/TLS/UDP/HTTP2/DNS paths,
subprocesses and workers. The tests exercise direct and promise/resolver
paths. This defense covers fixed trusted tooling. It supplies no OS sandbox
or guarantee for arbitrary native code. No external provider is configured.
The CLI has a 60-second deadline and bounded output. Provider failure, mismatch,
timeout or failed assertions return a failure.

Official sources include [Promptfoo](https://github.com/promptfoo/promptfoo),
[0.125.1 package](https://github.com/promptfoo/promptfoo/blob/0.125.1/package.json),
[libSQL bindings](https://github.com/tursodatabase/libsql-js) and the
[node-forge advisory](https://github.com/advisories/GHSA-86w9-cpqp-85rv).
