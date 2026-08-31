---

description: "Task list for Taxi Management Module — first production release"
---

# Tasks: Taxi Management Module

**Input**: Design documents from `/specs/001-taxi-management/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: INCLUDED and TDD-ordered — the spec (SC-008) and constitution Principle IV require automated
tests for every functional-requirement business rule, one integration test per user story, and a smoke
test per screen. Write tests first; they must fail before the matching implementation task.

**Organization**: Tasks are grouped by user story. Auth, the PostgreSQL move, the test harness, and the
shared audit/notification plumbing are cross-cutting and land in Phase 2 (Foundational) because every
user story depends on them.

**Context**: Most domain logic and UI already exist as a skeleton (`server/src/**`, `client/src/**`).
Tasks say "extend/rewrite <existing file>" where that is the case, and "create <file>" only for new files.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 / US2 / US3 for user-story phases; no label for Setup / Foundational / Polish

## Path Conventions

Web app, two packages: `server/` (Express + Prisma API) and `client/` (React + Vite SPA), orchestrated
from the repo-root `package.json`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Toolchain, local database, CI — nothing domain-specific.

- [X] T001 Add `docker-compose.yml` at repo root with a `db` service (`postgres:16`, user/pass/db `taxi`, port `5432`, named volume `taxi-pgdata`)
- [X] T002 Update repo-root `package.json`: add `"typecheck"` (`tsc -b` in both packages), `"lint"` (delegate to each package), and `"test"` (`npm --prefix server test && npm --prefix client test`) scripts
- [X] T003 [P] Add server test + auth deps in `server/package.json` (`argon2`, `cookie-parser`, `helmet`, and devDeps `vitest`, `supertest`, `@types/supertest`, `@types/cookie-parser`, `@vitest/coverage-v8`); add `"test": "vitest run"` and `"test:watch": "vitest"` scripts
- [X] T004 [P] Add client test deps in `client/package.json` (`vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `jsdom`); add `"test": "vitest run"` script
- [X] T005 [P] Create `server/vitest.config.ts` (node environment, `setupFiles: ['tests/setup.ts']`, coverage v8, `.env.test` loaded) and `client/vitest.config.ts` (jsdom environment, `setupFiles` for `@testing-library/jest-dom`, globals on)
- [X] T006 [P] Create `.github/workflows/ci.yml`: single job on push/PR — `npm ci` (root + both packages), `npm run lint`, `npm run typecheck`, `npm test`, with a `postgres:16` service container and `DATABASE_URL`/`.env.test` wired

**Checkpoint**: `docker compose up -d db` works; `npm test` runs (0 tests) in both packages.
> ⚠️ Implementation note: Docker Desktop is not running in the current environment, so tasks that
> need a live database — T010 (`prisma migrate dev`), T013 (`seed`), and every integration test
> (T017, T043, T044, T059, T066) — have their **code/files written** but are **not executed here**.
> Run `docker compose up -d db` then `npm --prefix server run prisma:migrate && npm --prefix server run seed`
> and `npm test` to complete them.

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: No user-story work can begin until this phase is complete. Covers the PostgreSQL move,
authentication + authorisation (FR-015/FR-016), the same-transaction audit helper (constitution III),
notification-intent plumbing, and the client auth shell.

### Database & schema (blocks everything Prisma-typed)

- [X] T007 Rewrite `server/prisma/schema.prisma`: set `datasource.provider = "postgresql"`; add native `enum` blocks `ReasonCode`, `RequestStatus`, `RecoveryMethod`, `ChargeStatus`, `MatchStatus`, `NotificationEvent`, `AuditEntityType` (members per [data-model.md](./data-model.md#enums)); switch the enum-shaped string fields to their enum type
- [X] T008 In `server/prisma/schema.prisma` add new models `AuthAccount`, `Session`, `NotificationIntent` and field `Employee.isHR Boolean @default(false)` with relations — per [data-model.md](./data-model.md#entities)
- [X] T009 In `server/prisma/schema.prisma`: add `TaxiBookingRequest.eligibilityDeclarations Json @default("{}")`, `eligibilityShortfalls String[] @default([])`, `workAttendanceClearedById String?`; make `AuditEvent` polymorphic — add `entityType AuditEntityType`, `entityId String`, `action String`; make `requestId`, `fromStatus`, `toStatus` nullable. **No** new columns on `TaxiVendorInvoiceBatch` / `TaxiVendorInvoiceLine` / `PersonalUseCharge` — per [data-model.md](./data-model.md#auditevent-polymorphic-append-only--constitution-iii-r4)
- [~] T010 Delete `server/prisma/migrations/*` (SQLite baseline) and run `prisma migrate dev --name init_postgres` to generate one fresh PostgreSQL baseline migration — **SQLite migration deleted; the fresh Postgres baseline SQL is generated at `server/prisma/migrations/20260901000000_init_postgres/migration.sql` (via `prisma migrate diff`) with `migration_lock.toml` set to `postgresql`. `prisma migrate deploy` will apply it once a database is reachable (Docker not running here).**
- [X] T011 Rewrite `server/src/lib/enums.ts` to re-export the generated Prisma enums (values unchanged) plus keep the `asReasonCode` / `asRequestStatus` narrowing helpers
- [X] T012 Update `server/.env.example`: `DATABASE_URL` (postgresql URL), `SESSION_SECRET`, `AUTH_STRATEGY=local`; create `server/.env.test` pointing at a separate test database
- [X] T013 Extend `server/prisma/seed.ts`: set `isHR: true` on the HR Manager, and create an `AuthAccount` (argon2id hash of a dev password) for every seeded employee

### Test harness

- [X] T014 Create `server/tests/setup.ts`: load `.env.test`, `prisma migrate deploy` once, and a `truncateAll()` helper (TRUNCATE every table, RESTART IDENTITY, CASCADE) called in `beforeEach`
- [X] T015 [P] Create `server/tests/fixtures/seed.ts` (factory helpers: `makeEmployee`, `makeManager`, `makeManCom`, `makeHR`, `makeRequest`), `server/tests/fixtures/sample-invoice.csv` (one matchable line, one non-matchable line), and `server/tests/fixtures/sample-invoice-realistic.csv` (≥20 lines with typical spelling/format variance for the SC-004 match-rate test)

### Authentication (FR-015) — TDD

- [X] T016 [P] Create `server/tests/unit/session.test.ts`: a `Session` is valid only when `revokedAt` is null AND `expiresAt` > now AND `lastSeenAt` > now − 8h; expired/idle/revoked all invalid — MUST FAIL
- [X] T017 [P] Create `server/tests/integration/auth.test.ts` covering [contracts/auth.md](./contracts/auth.md): unauthenticated `/api/requests` → 401; `POST /api/auth/login` bad password → 401 (identical message for unknown email / disabled); good login → 200 + `Set-Cookie ttx_session`; `GET /api/auth/me` → 200 with `roles`; `POST /api/auth/logout` → 204 then `/api/auth/me` → 401 — MUST FAIL
- [X] T018 Create `server/src/auth/AuthProvider.ts` (interface: `verifyCredentials(email, password): Promise<{ employeeId } | null>`; SSO methods reserved) and `server/src/auth/localStrategy.ts` (argon2id verify against `AuthAccount`, respects `disabledAt`, constant-time generic failure)
- [X] T019 Create `server/src/auth/session.ts`: `createSession(employeeId)` (256-bit id, 8h idle / 30d absolute), `readSession(id)`, `touchSession(id)`, `revokeSession(id)`; httpOnly `Secure` `SameSite=Lax` cookie helpers for `ttx_session`
- [X] T020 Create `server/src/auth/routes.ts`: `POST /api/auth/login` (Zod email+password, 10-attempts/15-min per-email throttle, 429), `POST /api/auth/logout` (idempotent 204), `GET /api/auth/me` (200 employee+roles / 401); role derivation `EMPLOYEE|MANAGER|MANCOM|HR`
- [X] T021 Rewrite `server/src/lib/currentUser.ts`: resolve the employee from the `ttx_session` cookie via `readSession`, bump `lastSeenAt`, set `req.currentEmployeeId`; 401 `{ "error": "not authenticated" }` otherwise; stop reading `X-Employee-Id`
- [X] T022 Update `server/src/index.ts`: add `helmet()`, `cookie-parser`, mount `authRouter` at `/api/auth` before the guarded routers, keep the 500 handler; export the `app` (no `listen`) for Supertest, `listen` only when run directly

### Authorisation (FR-016) — TDD

- [X] T023 [P] Create `server/tests/unit/authorize.test.ts`: `requireSelf`, `requireApproverFor` (N+1 for A–F, ManCom for G/H), `requireManCom`, `requireHR` — pass/deny cases per [contracts/auth.md](./contracts/auth.md#authorisation-matrix) — MUST FAIL
- [X] T024 Create `server/src/lib/authorize.ts`: the guard functions above; denial throws a typed `NotPermittedError` → 403 `{ "error": "not permitted" }` with no state change / no audit row
- [X] T025 Add `requireCurrentUser` to `server/src/routes/employees.ts` (currently unguarded)

### Audit & notification plumbing (constitution III, FR-014) — TDD

- [X] T026 [P] Create `server/tests/unit/notifications.test.ts`: `resolveRecipients(event, request)` returns the right recipient set + reason for each `NotificationEvent` per [research.md](./research.md#r6) — MUST FAIL
- [X] T027 Extend `server/src/lib/audit.ts`: keep `recordAuditEvent`; add `applyRequestTransition({ tx, requestId, from, to, actorId, action, note?, extraData? })` (updates request status + inserts a `REQUEST` `AuditEvent` on the passed txn client; refuses transitions not on the state machine — 409-mappable) and `recordEntityAudit({ tx, entityType, entityId, actorId, action, note? })` for `INVOICE_BATCH` / `INVOICE_LINE` / `PERSONAL_USE_CHARGE` actions — per [research.md](./research.md#r4)
- [X] T028 Create `server/src/lib/notifications.ts`: `resolveRecipients(event, request)` (pure) and `writeIntents(tx, event, { request?, batchId? })` that inserts `NotificationIntent` rows on the transaction client

### Client auth shell (blocks all screens)

- [X] T029 [P] Create `client/tests/LoginPage.test.tsx`: renders email/password fields and a submit button; calls the mocked `login()` on submit — MUST FAIL
- [X] T030 Rewrite `client/src/api/client.ts`: remove `X-Employee-Id` and the `currentEmployeeId` localStorage helpers; send `credentials: "include"`; on any `401` clear state and redirect to `/login`
- [X] T031 Create `client/src/auth/AuthContext.tsx`: loads `GET /api/auth/me` on mount; exposes `currentUser`, `roles`, `loading`, `login(email,password)`, `logout()`
- [X] T032 [P] Create `client/src/auth/RequireAuth.tsx`: renders children when authenticated, else `<Navigate to="/login">`
- [X] T033 [P] Create `client/src/pages/LoginPage.tsx`: MUI form, inline error on 401, redirect to the original route on success, theme tokens + visible focus states
- [X] T034 Update `client/src/App.tsx`: add `/login` route; wrap the `Layout` route element in `<RequireAuth>`
- [X] T035 Update `client/src/main.tsx`: replace `IdentityProvider` with `AuthProvider`; then delete `client/src/identity/IdentityContext.tsx`
- [X] T036 Rewrite the identity area of `client/src/components/Layout.tsx`: remove the "log in as" `<Select>`; show current user name + role + a Logout button; collapse the nav to a menu below ~768px (keep the Approvals badge)

### Shared UI primitives (used by US1–US3 screens)

- [X] T037 [P] Create `client/src/components/ConfirmDialog.tsx` (MUI dialog; title, body, confirm/cancel; used for reject/cancel/dispute)
- [X] T038 [P] Create `client/src/components/StatusStepper.tsx` (horizontal `RequestStatus` progress: Draft → Submitted → Approved → Booked → Completed, with reject/cancel/flag branches)
- [X] T039 [P] Create `client/src/components/HistoryTimeline.tsx` (renders an `AuditEvent[]` as a collapsible timeline: actor, action, from→to, note, timestamp)
- [X] T040 [P] Update `client/src/components/StatusBadge.tsx` + `client/src/theme.ts`: move the local status-colour map into semantic theme tokens (`palette` extension e.g. `status.pending` … or CSS vars) and have `StatusBadge` consume them; add a per-status icon and text-weight cue so status is not conveyed by colour alone (constitution V)

**Checkpoint**: `npm test` shows failing auth/authorize/notification tests; login works end to end; every
`/api/*` route requires a session; the SPA gates on auth. User stories can now start (in parallel).

---

## Phase 3: User Story 1 — Employee books and tracks a taxi (Priority: P1) 🎯 MVP

**Goal**: An employee submits a booking (reasons A–F) with the hybrid eligibility model, the N+1 approves,
the employee books and completes it, and every step is on the immutable audit trail.

**Independent Test**: Log in as an employee, submit an Overtime request, have the N+1 approve it, book it
with a taxi number, mark it completed — status walks Draft→…→Completed and the History panel shows every
actor + timestamp. Negative: an employee with a company vehicle is blocked from Overtime with a named
reason.

### Tests for User Story 1 (write first — MUST FAIL)

- [X] T041 [P] [US1] `server/tests/unit/bookingRules.test.ts`: `assertDeclarationSatisfied` (F exempt), `assertDataVerifiableEligibility` (A needs no vehicle+no allowance, C needs no vehicle), `computeEligibilityShortfalls`, `isLateBooking` (weekday overtime 16:00 late / 14:00 not; weekend variants), `findShareWindow`/`sameLocality`
- [X] T042 [P] [US1] `server/tests/unit/reasonCodes.test.ts`: every `ReasonCode` has an `eligibility` block; `getReasonMeta` throws on unknown; A/C carry `dataVerifiable`, F carries neither gate nor declarations
- [X] T043 [P] [US1] `server/tests/integration/us1-booking.test.ts` — happy path: create draft → submit (reason A, declarations affirmed) → approve as N+1 → book → complete; assert one `AuditEvent` per transition and a `REQUEST_SUBMITTED` + `REQUEST_APPROVED` `NotificationIntent`
- [X] T044 [P] [US1] `server/tests/integration/us1-rules.test.ts` — FR-001a (reason A with `hasCompanyVehicle` → 422 naming the condition), FR-001b (A with `authorisedOvertimeHours: 1` → 200 + `eligibilityShortfalls` contains it), FR-002 (C without declaration → 422; F without → 200), FR-005 (late flag), FR-006 (cancel from PENDING_APPROVAL ok, from APPROVED → 409), FR-007 (no update/delete audit route), FR-008 (second overlapping A request returned in `shareCandidates`, rows stay separate)
- [X] T045 [P] [US1] `client/tests/NewRequestPage.test.tsx` — renders the persistent "business use only" banner (FR-013), the reason picker, and field-level validation messages
- [X] T046 [P] [US1] `client/tests/MyRequestsPage.test.tsx` — renders the status stepper and an actionable empty state linking to New Request

### Implementation for User Story 1

- [X] T047 [US1] Extend `server/src/lib/reasonCodes.ts`: add the `eligibility` block per reason (`dataVerifiable`, `declaredConditions` with type/threshold/label) per [contracts/rest-api.md](./contracts/rest-api.md#reason-codes) and [research.md](./research.md#r7)
- [X] T048 [US1] Extend `server/src/lib/bookingRules.ts`: add `assertDataVerifiableEligibility(reasonCode, employee)` (422 `RuleViolation` naming the failed condition) and `computeEligibilityShortfalls(reasonCode, declarations)` returning the unmet declared-condition names
- [X] T049 [US1] Update `server/src/routes/requests.ts` create/patch: accept + persist `eligibilityDeclarations` (Zod), keep position/department snapshots
- [X] T050 [US1] Update `server/src/routes/requests.ts` `POST /:id/submit`: add `requireSelf`; run `assertDataVerifiableEligibility` then `computeEligibilityShortfalls` (store, non-blocking); wrap status change + `AuditEvent` + `REQUEST_SUBMITTED` intent in one `prisma.$transaction` via `applyRequestTransition` + `writeIntents`; keep late-booking + reason-A share-candidate response
- [X] T051 [US1] Update `server/src/routes/requests.ts` `approve`/`reject`: add `requireApproverFor`; move status change + `AuditEvent` + (`REQUEST_APPROVED`/`REQUEST_REJECTED`) intent into one transaction
- [X] T052 [US1] Update `server/src/routes/requests.ts` `cancel`/`book`/`complete`: add `requireSelf` (book/complete also allow `requireHR`); route every status change through `applyRequestTransition` in a transaction
- [X] T053 [US1] Update `server/src/routes/requests.ts` `GET /:id`: include `notificationIntents`; restrict the detail payload to requester / approver / HR (403 otherwise)
- [X] T054 [P] [US1] Rewrite `client/src/pages/NewRequestPage.tsx`: reason-code cards with always-visible descriptions; conditional declared-condition inputs; inline (on-blur) validation with `aria-describedby`; smart default for `journeyFrom`; 24-hour-friendly time input; draft autosave (localStorage, cleared on submit); persistent FR-013 banner; theme tokens only
- [X] T055 [P] [US1] Rewrite `client/src/pages/MyRequestsPage.tsx`: `StatusStepper` per request; collapsible `HistoryTimeline` from `auditEvents`; actionable empty state; `ConfirmDialog` on cancel
- [X] T056 [US1] Extend `client/src/pages/ApprovalsPage.tsx` (base): list `forApproval` requests for the N+1, show `eligibilityShortfalls` as a warning chip, `Approve` / `Reject` (Reject via `ConfirmDialog` + reason); currency/date via shared formatters
- [X] T057 [P] [US1] Add `client/src/api/types.ts` fields: `eligibilityDeclarations`, `eligibilityShortfalls`, `workAttendanceClearedById`, `notificationIntents`; add `ReasonCodeMeta.eligibility`

**Checkpoint**: US1 tests green. An employee can complete the full booking lifecycle; eligibility gates and
declarations behave per FR-001a/FR-001b; audit trail complete.

---

## Phase 4: User Story 2 — ManCom authorises emergency and exceptional taxi use (Priority: P2)

**Goal**: Reasons G/H route to a ManCom member; reason G requires a separate "cleared to attend work"
authorisation before the booking approval, both recorded.

**Independent Test**: Submit an Emergency Work request → blocked until a ManCom member clears work
attendance (History shows `WORK_ATTENDANCE_CLEARED`) → submit succeeds → the same ManCom member approves as
a distinct second action. An Exceptional Case request cannot be approved by a plain N+1.

### Tests for User Story 2 (write first — MUST FAIL)

- [X] T058 [P] [US2] `server/tests/unit/approverEligibility.test.ts`: `assertApproverEligible` rejects a non-ManCom approver for G/H and a non-N+1 non-ManCom approver for A–F
- [X] T059 [P] [US2] `server/tests/integration/us2-mancom.test.ts` — FR-003 (H by a report of a non-ManCom N+1 routes to ManCom, `forApproval` for the N+1 excludes it), FR-004 (G `submit` before `clear-work-attendance` → 422; after → 200; `clear-work-attendance` writes an `AuditEvent` and sets `workAttendanceClearedById`; approve is still a separate call), and non-ManCom calling `clear-work-attendance` → 403

### Implementation for User Story 2

- [X] T060 [US2] Update `server/src/routes/requests.ts` `POST /:id/clear-work-attendance`: add `requireManCom`; set `workAttendanceClearedAt` + `workAttendanceClearedById` and write an `AuditEvent` (`fromStatus == toStatus`, note `WORK_ATTENDANCE_CLEARED`) in one transaction
- [X] T061 [US2] Update `server/src/routes/requests.ts` `GET /?forApproval=true` filter: for ManCom members include G/H plus their own reports' A–F; for non-ManCom include only their reports' A–F (verify against [contracts/rest-api.md](./contracts/rest-api.md#requests))
- [X] T062 [US2] Confirm `assertApproverEligible` in `server/src/lib/bookingRules.ts` is invoked in `approve` for G/H and returns 422 when the approver is not ManCom (add the check if the guard alone is insufficient)
- [X] T063 [P] [US2] Extend `client/src/pages/ApprovalsPage.tsx`: a distinct "Clearance to attend work" section for reason-G items needing it (calls `clear-work-attendance`), visually separate from the booking `Approve` action; show G/H items only to ManCom users
- [X] T064 [P] [US2] Update `client/src/pages/NewRequestPage.tsx`: for reason G show the two-step notice and, when `workAttendanceClearedAt` is null, explain submission is blocked until ManCom clearance; keep the existing ManCom-approver banner for G/H

**Checkpoint**: US1 + US2 both pass independently. The reason-G two-gate flow is enforced server-side and
legible in the UI.

---

## Phase 5: User Story 3 — HR reconciles vendor invoices and recovers personal-use costs (Priority: P3)

**Goal**: HR imports a monthly vendor invoice, auto-matches unambiguous lines, works the rest manually,
and — on confirmed personal use — raises a recoverable charge with the repeat-abuse flag.

**Independent Test**: As HR, create a batch, import the sample CSV, run auto-match (one line matches, one
stays unmatched), match/dispute the remainder via a name-search combobox, then flag a completed request,
confirm personal use (salary deduction requires a consent ref), and confirm a second charge for the same
employee within 12 months carries `disciplinaryFlag = true`.

### Tests for User Story 3 (write first — MUST FAIL)

- [X] T065 [P] [US3] `server/tests/unit/matching.test.ts`: `normalisePlace` (trim/case/whitespace/punctuation/alias map); `autoMatchBatch` matches only when exactly one BOOKED/COMPLETED same-day request has both normalised endpoints equal and no existing line; 0 or >1 candidates → `UNMATCHED`; `HQ` vs `Head Office` matches via alias
- [X] T066 [P] [US3] `server/tests/integration/us3-reconciliation.test.ts` — FR-009 (CSV import totals; auto-match result; each matched line writes an `INVOICE_LINE`/`LINE_MATCHED` `AuditEvent`; `INVOICE_LINES_UNMATCHED` intents for HR when any remain), **SC-004** (run `autoMatchBatch` over `sample-invoice-realistic.csv` vs a seeded request set → ≥ 90 % matched), FR-010 (`SALARY_DEDUCTION` without consent → 422; with consent → charge + `PERSONAL_USE_CONFIRMED` + `CHARGE_CONFIRMED` audit + intents to requester and their N+1), FR-011 (second charge in 12 months → `disciplinaryFlag`), FR-016 (non-HR on any invoice/personal-use mutation → 403, no row created), FR-007 (`validate`/`escalate`/`dispute`/`recover` each write one append-only `AuditEvent` of the right `entityType`/`action`)
- [X] T067 [P] [US3] `client/tests/HrMonitoringPage.test.tsx` — renders the batches table, a right-aligned currency column, and the manual-match request combobox (not a raw id field)

### Implementation for User Story 3

- [X] T068 [US3] Update `server/src/routes/invoices.ts`: add `requireHR` to every mutation (`batches` create, `lines` import, `match`, `lines/:id/match`, `lines/:id/dispute`, `validate`, `escalate`)
- [X] T069 [US3] Update `server/src/routes/invoices.ts`: wrap each of `validate` / `escalate` / `lines/:id/dispute` in a `prisma.$transaction` that makes the change **and** calls `recordEntityAudit` (`INVOICE_BATCH`/`BATCH_VALIDATED`, `INVOICE_BATCH`/`BATCH_ESCALATED`, `INVOICE_LINE`/`LINE_DISPUTED` with reason in note); on batch `match` write `INVOICE_LINES_UNMATCHED` intents for all HR when unmatched lines remain
- [X] T070 [US3] Create `server/src/lib/placeAliases.ts` (curated `{ raw → canonical }` map) and add `normalisePlace(s)` to `server/src/lib/matching.ts`; `autoMatchBatch` matches on normalised endpoints + same day + single candidate, and for each matched line writes an `INVOICE_LINE`/`LINE_MATCHED` `AuditEvent` (actor id passed in) in the same transaction; apply the same to the manual `lines/:id/match` route
- [X] T071 [US3] Update `server/src/routes/personalUse.ts` `flag-for-review` / `clear-review`: add `requireHR`; route the status change + `AuditEvent` through `applyRequestTransition` in one transaction
- [X] T072 [US3] Update `server/src/routes/personalUse.ts` `confirm-personal-use`: add `requireHR`; keep the consent-ref 422 and the 12-month `disciplinaryFlag` count; in one transaction create the `PersonalUseCharge`, transition the request to `PERSONAL_USE_CONFIRMED` (`applyRequestTransition`), write a `PERSONAL_USE_CHARGE`/`CHARGE_CONFIRMED` `AuditEvent` (`recordEntityAudit`), and write `PERSONAL_USE_CHARGE_RAISED` intents (requester + their N+1)
- [X] T073 [US3] Update `server/src/routes/personalUse.ts` `PATCH /personal-use-charges/:id/recover`: add `requireHR`; in one transaction set `status = RECOVERED` and write a `PERSONAL_USE_CHARGE`/`CHARGE_RECOVERED` `AuditEvent`
- [X] T074 [P] [US3] Rewrite `client/src/pages/HrMonitoringPage.tsx`: `@mui/x-data-grid` with column sort / text filter / status filter / pagination for the booked-trips and personal-use tables; a searchable request combobox (employee name → candidate requests) replacing the raw `requestId` text field for manual match; bulk-match selected lines; right-aligned `tabular-nums` currency cells; a dispute-reason field
- [X] T075 [P] [US3] Update `client/src/api/types.ts`: extend `AuditEvent` with `entityType`, `entityId`, `action` and make `requestId`/`fromStatus`/`toStatus` nullable; no new invoice/charge columns

**Checkpoint**: All three user stories pass independently. HR reconciliation is HR-gated and scales past a
handful of lines.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Accessibility, responsiveness, localisation, and the release gate ([quickstart.md](./quickstart.md)).

- [X] T076 [P] Create `client/src/lib/format.ts`: `formatMoney` (`Rs 1,234.00`, `en-MU`) and `formatDate` (`DD/MM/YYYY`); replace ad-hoc `toLocaleDateString()` / raw float rendering across all four pages
- [X] T077 [P] Add `client/src/lib/format.test.tsx` (or extend a client test) asserting `Rs` grouping and `DD/MM/YYYY`
- [X] T078 [P] Accessibility pass across `client/src/pages/*` and `client/src/components/*`: visible `:focus-visible` rings (add to `client/src/theme.ts`), `aria-required` / `aria-describedby` on every form field + error, keyboard operability of the reason cards and HR grid
- [X] T079 [P] Verify status-badge colour pairs in `client/src/components/StatusBadge.tsx` / `client/src/theme.ts` meet WCAG AA contrast; adjust tokens if not
- [X] T080 [P] Responsive pass: `NewRequestPage` and `MyRequestsPage` usable at 360px width; confirm the `Layout` nav collapse (T036); leave `HrMonitoringPage` desktop-first
- [X] T081 [P] Add `Mauritius phone format` hint + light validation (`+230 5xxx xxxx`) to the `taxiContactNumber` field in the book action UI
- [X] T082 [P] Add a Vitest coverage step to `.github/workflows/ci.yml` and a short `specs/001-taxi-management/coverage-checklist.md` mapping each FR row in [contracts/rest-api.md](./contracts/rest-api.md#contract-test-checklist) to its test (SC-008 review gate)
- [X] T083 Update `docs/ui-ux-design-requirements.md` and add a `README.md` section: new auth flow, Postgres/`docker compose` setup, `npm test`; remove references to the retired "log in as" picker and `X-Employee-Id`
- [X] T084 Grep the repo for `X-Employee-Id`, `currentEmployeeId` localStorage, and hardcoded hex in `client/src/pages|components` — remove/replace; confirm `server/.env.example` lists every variable the server reads
- [ ] T085 Run [quickstart.md](./quickstart.md) Scenarios A–D from a clean clone (`docker compose up`, migrate, seed, `npm run dev`); fix any gap; tick the Definition of Done checklist

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: no dependencies
- **Foundational (Phase 2)**: depends on Setup — **blocks all user stories**. Internal order:
  DB/schema (T007–T013) → test harness (T014–T015) → auth (T016–T022) → authorisation (T023–T025) →
  audit/notification plumbing (T026–T028) → client auth shell (T029–T036) → shared UI primitives (T037–T040)
- **User Stories (Phase 3–5)**: each depends only on Foundational; independent of each other, can run in parallel
- **Polish (Phase 6)**: depends on the user stories it touches (T076–T081 after US1–US3; T082–T085 last)

### User-story dependencies

- **US1 (P1)**: Foundational only. MVP.
- **US2 (P2)**: Foundational only. Shares `ApprovalsPage` and `requests.ts` with US1 — sequence T060–T064 after T050–T056 to avoid edit collisions, or coordinate if parallel.
- **US3 (P3)**: Foundational only. Touches `invoices.ts` / `personalUse.ts` / `matching.ts` / `HrMonitoringPage.tsx` — no file overlap with US1/US2, fully parallelisable.

### Within each user story

- Test tasks (Txxx marked "MUST FAIL") before their implementation tasks
- `lib/*` rule functions before the routes that call them
- Server routes before / alongside the client pages that consume them
- Story checkpoint green before starting the next priority (unless staffed in parallel)

### Parallel opportunities

- Setup: T003, T004, T005, T006 in parallel (T001, T002 first)
- Foundational: within each sub-group the `[P]` tasks parallelise (e.g. T016+T017, T029+T032+T033, T037–T040); sub-groups are mostly sequential
- All of US1's test tasks (T041–T046) in parallel; then `[P]` implementation tasks (T054, T055, T057) in parallel with server work on separate files
- US3 (T065–T075) can proceed start-to-finish in parallel with US1/US2 once Foundational is done
- Polish T076–T081 all `[P]`

---

## Parallel Example: User Story 1 tests

```bash
# After Foundational checkpoint, launch US1's failing tests together:
Task: T041 server/tests/unit/bookingRules.test.ts
Task: T042 server/tests/unit/reasonCodes.test.ts
Task: T043 server/tests/integration/us1-booking.test.ts
Task: T044 server/tests/integration/us1-rules.test.ts
Task: T045 client/tests/NewRequestPage.test.tsx
Task: T046 client/tests/MyRequestsPage.test.tsx
```

---

## Implementation Strategy

### MVP first (User Story 1 only)

1. Phase 1 Setup
2. Phase 2 Foundational — the whole phase (auth + Postgres + harness are non-negotiable prerequisites)
3. Phase 3 US1 — write T041–T046 (fail), then T047–T057
4. **STOP and VALIDATE**: run quickstart Scenario A + Scenario D; demo the employee booking lifecycle on PostgreSQL with real login

### Incremental delivery

1. Setup + Foundational → foundation ready (auth, DB, CI, plumbing)
2. US1 → validate → demo (MVP)
3. US2 → validate → demo (ManCom flow)
4. US3 → validate → demo (HR reconciliation)
5. Polish → run full quickstart Scenarios A–D + Definition of Done

### Parallel team strategy

After Foundational: Dev A → US1, Dev B → US2 (coordinating on `requests.ts` / `ApprovalsPage.tsx`),
Dev C → US3 (no file overlap). Reconvene for Phase 6.

---

## Notes

- `[P]` = different files, no dependency on an incomplete task
- Every task names an exact file path
- Tests marked "MUST FAIL" are written and confirmed red before their implementation task (constitution IV)
- Every request status change goes through `applyRequestTransition` inside a `prisma.$transaction` with its `AuditEvent` (constitution III)
- No hardcoded hex in client components — theme tokens only (constitution V)
- Commit after each task or logical group; stop at any checkpoint to validate a story independently
