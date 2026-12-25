# Phase 0 Research: Taxi Management Module

Resolves the NEEDS CLARIFICATION items in the plan's Technical Context. Each entry follows
Decision / Rationale / Alternatives considered.

---

## R1. Authentication mechanism for the first release

**Decision**: Local **email + password** credential auth. Passwords hashed with **argon2id**.
On successful login the server creates an **opaque session** row (`Session`: random 256-bit id,
`employeeId`, `createdAt`, `expiresAt`, `revokedAt?`) and sets an **httpOnly, `SameSite=Lax`,
`Secure`** cookie holding only the session id. `GET /api/auth/me` returns the current employee +
derived roles. Logout revokes the session and clears the cookie. Sliding expiry: 8 hours idle,
30 days absolute. All of this sits behind an `AuthProvider` interface
(`verifyCredentials(email, password)` today; `beginSso()` / `completeSso()` reserved) so the
platform's SSO/identity module can replace it without touching route code.

**Rationale**:
- The spec (FR-015) allows "credentials **or** SSO"; credentials are fully self-contained and
  need no external IdP for a first release, matching constitution II's "standalone now".
- Opaque DB sessions (vs stateless JWT) give real server-side revocation — important for a
  compliance-sensitive app where "log this person out now" must actually work — and make the
  session table a natural audit surface.
- argon2id is the current OWASP password-hashing recommendation; the `argon2` npm package ships
  prebuilt binaries for Node 22 on Linux.
- httpOnly + `SameSite=Lax` + `Secure` + CSRF-safe verbs covers the standard SPA session threat
  model without a token-in-JS XSS exposure.

**Alternatives considered**:
- *Stateless JWT in a cookie* — rejected: revocation requires a denylist anyway, so the
  statelessness benefit is lost while key-rotation and clock-skew complexity is added.
- *Platform SSO / OIDC now* — rejected for v1: needs an IdP the module cannot assume yet; kept
  as the documented next step behind the same seam.
- *Keep `X-Employee-Id` with a shared secret* — rejected: the clarification explicitly requires
  real authentication replacing the picker.

**CSRF**: with `SameSite=Lax` cookies and a JSON-only API that rejects
non-`application/json` bodies on state-changing routes, cross-site form posts cannot forge
authenticated calls. Add a double-submit CSRF token only if a future embed needs `SameSite=None`.

---

## R2. Datastore move to PostgreSQL

**Decision**: Use **PostgreSQL 16 in every environment** — local dev (via `docker-compose`), CI
(service container), and production. Convert the five enum-shaped string fields to **native
Prisma `enum` types** (`ReasonCode`, `RequestStatus`, `RecoveryMethod`, `ChargeStatus`,
`MatchStatus`) whose members are exactly the current string values, so `lib/*` and route call
sites are unchanged. `lib/enums.ts` becomes a thin re-export of the generated Prisma enums plus
the existing `as*` narrowing helpers (kept for the seam). Generate a **fresh initial migration**
for Postgres; the existing SQLite migration under `prisma/migrations/` is deleted (it never ran
in production). Provide `docker-compose.yml` (Postgres 16, named volume) and update
`server/.env.example` with a `postgresql://` `DATABASE_URL`.

**Rationale**:
- The clarification requires a multi-user server RDBMS for concurrent employee/approver/HR use
  and asks for the enum-shaped fields to "become real database enums".
- Prisma supports exactly **one datasource provider per schema**; native `enum` blocks are not
  valid for SQLite. Keeping SQLite wired *and* native enums is impossible without a second
  schema file and constant drift risk. Running Postgres locally via Docker gives dev/CI/prod
  parity for the cost of one `docker compose up`.
- Enum values are unchanged strings, so this is a storage-layer change only — no data-shape
  churn in TypeScript.

**Alternatives considered**:
- *Dual provider (schema.prisma + schema.sqlite.prisma)* — rejected: doubles migration
  maintenance and invites "works on SQLite, breaks on Postgres" bugs; contradicts test-first
  confidence.
- *Postgres but keep enum-shaped fields as `String`* — rejected: the clarification explicitly
  asked for native enums, and they give DB-level integrity for the workflow's valid values
  (constitution I/IV).
- *Managed Postgres for dev instead of Docker* — viable but not assumed; `docker-compose` keeps
  onboarding offline-friendly. Teams may point `DATABASE_URL` at a managed instance freely.

**Alignment with the spec**: the spec's Clarifications log and Assumptions were updated to match
this decision (PostgreSQL in every environment, native enums, SQLite retired). No functional
requirement changed — only the datastore detail.

---

## R3. Test tooling and CI

**Decision**: **Vitest** as the single test runner in both packages.
- **Server unit** tests: pure functions in `lib/` (`bookingRules`, `reasonCodes`, `matching`,
  `notifications`, `authorize`) — no DB.
- **Server integration** tests: build the Express `app` (export it from `index.ts` without
  `listen`), drive it with **Supertest**, against a **dedicated Postgres test database**
  (`DATABASE_URL` from `.env.test`). Schema applied once per run via `prisma migrate deploy`;
  each test file/`beforeEach` truncates all tables and re-seeds the minimal fixtures it needs.
- **Client smoke** tests: **@testing-library/react** + **jsdom**, one render-and-assert test per
  screen (`NewRequest`, `MyRequests`, `Approvals`, `HrMonitoring`, `Login`) with `api/client`
  mocked; assert the screen renders its primary control and, for New Request, that the FR-013
  banner is present.
- **CI** (`.github/workflows/ci.yml`): matrix-free single job — `npm ci`, `npm run lint`
  (oxlint), `npm run typecheck` (`tsc -b` both packages), `npm run test` (server then client),
  with a `postgres:16` service container and `DATABASE_URL` pointed at it. Coverage reported via
  `vitest run --coverage` (v8 provider); the SC-008 bar (every FR rule has pass+fail tests, one
  integration test per story, one smoke test per screen) is a review checklist item, not a raw
  % gate.

**Rationale**:
- One runner, one config style, one assertion library across packages minimises cognitive load
  and CI wiring. Vitest runs TypeScript and ESM/CJS without a separate transform step and is
  fast enough to keep red-green-refactor tight.
- Supertest against the real Express app with a real Postgres gives honest coverage of Zod
  validation, Prisma transactions, and the audit-in-same-transaction rule — things a mocked DB
  would not catch.
- Truncate-between-tests is simpler and less flaky than per-test transactions with Prisma
  (which does not support nested interactive transactions cleanly for this use).

**Alternatives considered**:
- *Jest* — rejected: needs `ts-jest`/babel transform config; slower cold start; no real
  advantage here.
- *Node's built-in `node:test`* — rejected: thinner ecosystem for React component testing and
  coverage ergonomics.
- *Testcontainers for the DB* — nice isolation but heavier than a Compose service / CI service
  container; can be adopted later without changing test code.
- *Playwright end-to-end* — out of scope for v1 (SC-008 asks for smoke tests, not full E2E);
  the seam is left open.

---

## R4. Closing the append-only audit-trail gaps (constitution III)

**Decision**: **One polymorphic append-only `AuditEvent` table** covers every state transition
and every authorisation action — request-scoped and monitoring alike. Fields:
`entityType` (`REQUEST` | `INVOICE_BATCH` | `INVOICE_LINE` | `PERSONAL_USE_CHARGE`), `entityId`,
`actorId`, `action` (short verb, e.g. `SUBMIT`, `APPROVE`, `WORK_ATTENDANCE_CLEARED`,
`BATCH_VALIDATED`, `LINE_MATCHED`, `LINE_DISPUTED`, `CHARGE_CONFIRMED`, `CHARGE_RECOVERED`),
`fromStatus?` / `toStatus?` (set only when `entityType == REQUEST`), `note?`, `createdAt`.
`requestId` stays as a nullable FK (set when `entityType == REQUEST`) so existing request-detail
queries and relations keep working. `AuditEvent` is insert-only: no update/delete route, no
`updatedAt`.

Every mutating operation writes its `AuditEvent` inside the **same `prisma.$transaction`** as
the change. Two helpers:
- `applyRequestTransition({ tx, requestId, from, to, actorId, action, note, extraData })` —
  request status change + its `AuditEvent` in one call (covers submit, approve, reject, cancel,
  book, complete, flag-for-review, clear-review, confirm-personal-use, and the
  currently-missing `clear-work-attendance`, recorded with `fromStatus == toStatus`).
- `recordEntityAudit({ tx, entityType, entityId, actorId, action, note })` — for
  invoice-batch / invoice-line / charge actions.

The pre-existing convenience columns `validatedByHRId` / `validatedAt` and `escalatedToManCom`
on `TaxiVendorInvoiceBatch` stay (existing UI reads them) but are **not** the compliance record
— the `AuditEvent` row is. No **new** mutable actor columns are added.

**Rationale**:
- Constitution III is non-negotiable: "every request state transition **and every authorisation
  action** → immutable record, same transaction." Invoice validate/escalate, line match/dispute,
  and charge confirm/recover are HR authorisation actions on a compliance-sensitive workflow, so
  they belong in the same append-only trail — mutable per-row actor columns can be overwritten
  on a re-action and are not an immutable record.
- One table, one helper pair, one query surface for "show me everything that happened to X".
- Centralising the write removes the class of bug where a route updates state but forgets the
  audit row (the present state of the codebase).

**Alternatives considered**:
- *Self-auditing actor/timestamp columns for monitoring actions* — rejected: columns are
  updatable, so they do not satisfy Principle III's "never edited" requirement; and they
  fragment the trail across many shapes.
- *Separate `MonitoringAuditEvent` table* — rejected: two near-identical append-only tables and
  two query paths for no benefit over one polymorphic table.
- *Database triggers for audit* — rejected: hides the rule from the application code the
  constitution says must be reviewable, and complicates the test story.

---

## R5. Role model and authorisation enforcement (FR-016)

**Decision**: Derive the four roles from employee data, no new role-name table:
- **Employee** — any authenticated user, acting on their **own** requests.
- **N+1 Manager** — `request.employee.managerId == currentUser.id`.
- **ManCom member** — `currentUser.isManCom == true` (existing field).
- **HR** — **new `Employee.isHR` boolean** (parallel to `isManCom`); set in seed for the HR
  Manager. Gates all invoice import/match/validate/escalate and personal-use flag/confirm/
  clear/recover endpoints.

Enforcement lives in `lib/authorize.ts` as small guard functions
(`requireCurrentUser`, `requireSelf(requestOwnerId)`, `requireApproverFor(request)`,
`requireManCom`, `requireHR`) used as route middleware or first-line checks. Denials return
**403** with `{ error: "not permitted" }` and cause **no state change and no audit row** beyond
normal request logging (spec Edge Case).

**Rationale**:
- Three of the four roles are already expressed in the org data; only HR was missing (the
  current invoice/personal-use routes are unguarded — a real gap). A boolean mirrors the
  existing `isManCom` pattern and keeps the org-data seam shape intact.
- Guard functions in one module keep the rules testable in isolation (unit tests) and auditable
  against FR-016 in one place.

**Alternatives considered**:
- *`roles String[]` on Employee* — more general but not SQLite-compatible (moot post-R2) and
  overkill for four well-known roles; revisit when the shared Employee module lands.
- *Casbin / policy engine* — disproportionate for this rule set.

---

## R6. Notification-recipient resolution (FR-014, spec §6, Assumptions)

**Decision**: A pure function `resolveRecipients(event, request): { employeeId, reason }[]` in
`lib/notifications.ts`, called at each lifecycle transition inside the same transaction, writing
**`NotificationIntent`** rows (`event`, `requestId`, `recipientId`, `reason`, `createdAt`,
`deliveredAt?`). The module **decides**; it does not send. Events and recipients:
- `REQUEST_SUBMITTED` → resolved approver (N+1 or ManCom).
- `APPROVAL_DEADLINE_APPROACHING` → approver + employee (computed by a later scheduled job; the
  resolver is ready now).
- `REQUEST_APPROVED` / `REQUEST_REJECTED` → employee.
- `PERSONAL_USE_CHARGE_RAISED` → employee + their N+1.
- `INVOICE_LINES_UNMATCHED` → all HR.

`GET /api/requests/:id` includes the request's `notificationIntents`; a future delivery worker
consumes undelivered rows and stamps `deliveredAt`.

**Rationale**:
- The spec Assumption is explicit: this feature "only needs to determine who should be notified
  at each step, not how". Persisting intents makes that decision **testable** (unit tests on the
  resolver, integration assertions that a transition produced the right intent rows) and gives
  the eventual delivery capability a clean queue to read — a thin seam (constitution II).
- FR-014's approver-count and history-visibility requirements are satisfied by existing
  endpoints (`?forApproval=true`, `GET /:id` with `auditEvents`); this adds the "who to notify"
  half without a delivery dependency.

**Alternatives considered**:
- *Fire an in-process event emitter only* — rejected: nothing persisted means nothing testable
  or resumable.
- *Full email/Teams delivery now* — out of scope per the Assumption; would couple the module to
  a transport it is meant to stay independent of.

---

## R7. Hybrid reason-code eligibility model (FR-001a / FR-001b)

**Decision**: Extend the `reasonCodes` data table with an `eligibility` block per reason:
- `dataVerifiable`: predicates checked against `Employee` / request timing that **hard-block**
  submission when unmet. Reason **A (Overtime)**: `!hasCompanyVehicle && !hasTransportAllowance`.
  Reason **C (Appointment)**: `!hasCompanyVehicle`.
- `declaredConditions`: named boolean/number inputs the form **must collect** and the request
  **must store**, which **do not block** but are **flagged to the approver** when not
  affirmed / below threshold. Examples: A → `authorisedOvertimeHours` (≥ 2) + `finishesAfter1630`;
  B → `publicTransportUnavailableOrCeased`; D, E → `messengerDriversUnavailable`; E →
  (weekend/holiday) `bookedTwoDaysAhead` is already the late-booking flag, not re-collected.

New request fields (see `data-model.md`): `eligibilityDeclarations Json` (the collected values)
and `eligibilityShortfalls String[]` (names of unmet declared conditions, computed at submit,
shown on Approvals). Medical (F) has neither block nor declarations (urgency overrides).

**Rationale**:
- Matches the clarified answer exactly: machine-enforce only what the system can actually verify
  from data it holds; record the rest and let the N+1 exercise the judgement the policy assigns
  them.
- Keeping it in the `reasonCodes` table (not route `if`s) preserves constitution I traceability.

**Alternatives considered**:
- *Hard-gate everything* — rejected by the clarification (needs data the system cannot verify;
  would produce false blocks on genuine cases).
- *Free-text justification only* — rejected: unstructured, not checkable, weakens the approver's
  signal and the audit record.

---

## R8. Invoice-line auto-match tolerance (FR-009 / SC-004)

**Decision**: Auto-match a `TaxiVendorInvoiceLine` to a `BOOKED`/`COMPLETED`
`TaxiBookingRequest` when, after **normalising** both endpoints, exactly one candidate on the
**same calendar day** has both endpoints equal and no existing line. Normalisation
(`normalisePlace(s)` in `lib/matching.ts`): trim, lowercase, collapse internal whitespace, strip
punctuation (`.,;:'"()-/`), then apply a curated **alias map** (`lib/placeAliases.ts`:
`{ "hq": "head office, port louis", "airport": "sir seewoosagur ramgoolam international airport", … }`)
before comparison. Zero or >1 candidates → left `UNMATCHED` (never guessed). A pickup-time
proximity check is **not** used for matching (vendor lines carry a trip date, not a booking
window); the same-day filter plus route equality is the rule.

`autoMatchBatch` returns `{ totalLines, matched, unmatched }`. A match-rate integration test
runs the matcher over `server/tests/fixtures/sample-invoice-realistic.csv` (≥ 20 lines with
typical spelling/format variance against a seeded set of requests) and asserts **≥ 90 %**
matched — the SC-004 gate.

**Rationale**:
- SC-004 targets ≥ 90 % auto-match. Exact string equality on raw vendor text will miss common
  variants (`HQ` vs `Head Office`, trailing `.`, case). Normalisation + a small curated alias
  map closes most of that gap without fuzzy scoring (which risks wrong matches — worse than an
  unmatched line for a reconciliation tool).
- Keeping the alias map as data (`placeAliases.ts`) lets HR extend it as new vendor spellings
  appear, without code changes to the matcher.

**Alternatives considered**:
- *Levenshtein / trigram fuzzy match* — rejected for v1: tuning a similarity threshold that is
  safe against false positives is its own project; the alias map is deterministic and auditable.
- *Match on employee name too* — rejected: vendor lines do not reliably carry an employee
  identifier; date + normalised route is what the data supports.

---

## Resolved unknowns summary

| Plan unknown | Resolution |
|---|---|
| Auth mechanism | Local email+password, argon2id, opaque DB sessions, httpOnly cookie, `AuthProvider` seam (R1) |
| Session storage | `Session` table; 8 h idle / 30 d absolute; server-side revocation (R1) |
| Storage / enums | Postgres 16 everywhere via docker-compose; native Prisma enums; SQLite retired (R2) |
| Test framework | Vitest both packages; Supertest integration on real Postgres; RTL smoke; GH Actions CI (R3) |
| Audit gaps | One polymorphic append-only `AuditEvent` (`entityType`/`entityId`) for request AND batch/line/charge actions, written in the same transaction (R4) |
| Role model | Derive from org data; add `Employee.isHR`; guards in `lib/authorize.ts`; 403 on denial (R5) |
| Notifications | `resolveRecipients` pure fn + `NotificationIntent` rows; decide-not-deliver seam (R6) |
| Eligibility model | `eligibility` block in `reasonCodes` table; hard-block data-verifiable, store+flag declared (R7) |
| Match tolerance | Endpoint normalisation + curated alias map + same-day + single-candidate; ≥ 90 % rate test (R8) |

No unresolved NEEDS CLARIFICATION remain.
