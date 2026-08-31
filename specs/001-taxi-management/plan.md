# Implementation Plan: Taxi Management Module

**Branch**: `001-taxi-management` | **Date**: 2026-08-31 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-taxi-management/spec.md`

## Summary

Deliver the Taxi Management module — the digital replacement for the paper "Taxi Booking Form"
(CR-PROC-MU-RH-12 v3) — as its first production release covering all three user stories:
employee booking + N+1 approval + book/complete (P1), ManCom emergency/exceptional authorisation
with the two-step reason-G gate (P2), and HR monthly invoice reconciliation + personal-use cost
recovery (P3).

Most of the domain logic and UI already exists as a functional skeleton (Express + Prisma + Zod
API, React 19 + MUI SPA). This release **hardens** that skeleton to spec: it adds real
authentication and role-based authorisation (replacing the "log in as" picker), moves the
datastore to PostgreSQL with native enum types, closes the append-only audit-trail gaps, adds
the hybrid reason-code eligibility model (hard gates for data-verifiable conditions, recorded
declarations + approver flags for the rest), makes notification-recipient resolution explicit,
brings the UI up to the accessibility / responsiveness / token bar, and — per the constitution's
test-first principle and SC-008 — introduces an automated test suite covering the pass and fail
path of every functional-requirement business rule plus one integration test per user story and
a smoke test per screen.

## Technical Context

**Language/Version**: TypeScript 5.6 (server, CommonJS) · TypeScript ~6.0 with React 19 (client,
per `client/package.json`). Node.js 22+ (24 in the current dev environment).

**Primary Dependencies**:
- Server: Express 4, Prisma 5 (`@prisma/client`), Zod 3, `csv-parse`, `multer`; **new**:
  `argon2` (password hashing), `cookie-parser`, `helmet`, and an opaque server-side session
  table (no `express-session` — see research.md R1)
- Client: React 19, `react-router-dom` 7, MUI 9 (`@mui/material`, `@mui/icons-material`,
  `@mui/x-data-grid`, `@mui/x-date-pickers`), `dayjs`, Vite 8
- Test: Vitest (both packages), Supertest (server HTTP), `@testing-library/react` + jsdom
  (client smoke)

**Storage**: PostgreSQL 16 for local dev, CI, and production (via `docker-compose` locally).
Prisma ORM with native `enum` types for `ReasonCode`, `RequestStatus`, `RecoveryMethod`,
`ChargeStatus`, `MatchStatus`. The prior SQLite dev database is retired (see research.md —
Prisma's single-provider constraint plus the native-enum and concurrency requirements).

**Testing**: Vitest across both packages. Server: unit tests for `lib/*` rule functions;
integration tests driving the Express app with Supertest against a disposable Postgres test
database (schema pushed once, tables truncated between tests). Client: React Testing Library
smoke tests for each screen (New Request, My Requests, Approvals, HR Monitoring, Login) with the
API layer mocked. CI runs lint + typecheck + both suites with a Postgres service container.

**Target Platform**: Linux (Node.js) server behind a reverse proxy; modern evergreen browsers
(SPA). Employee-facing screens (New Request, My Requests) usable at mobile widths.

**Project Type**: Web application — existing `client/` (SPA) + `server/` (REST API) packages
under a root npm workspace-style orchestrator.

**Performance Goals**: Interactive web app for a single-site organisation (order of a few hundred
employees). No high-throughput target. SC-001 (submit a request in < 3 min) and SC-003 (retrieve
full history "in seconds") are the binding targets; request/approval endpoints should respond in
< 500 ms p95 under expected concurrency (tens of simultaneous users).

**Constraints**:
- Every request state transition and every batch/line/charge authorisation action writes an
  **append-only `AuditEvent`** (polymorphic: `entityType` + `entityId`) in the **same database
  transaction** as the change (constitution III). No update/delete path on `AuditEvent`.
- All eligibility / declaration / deadline / approver-resolution / role rules enforced
  server-side on Zod-validated input; the client never the sole check (constitution IV).
- Per-reason rules stay as data (`lib/reasonCodes.ts` table), comparable to the policy row by
  row (constitution I).
- Auth, notification delivery, employee/org data, and payroll recovery remain thin injected
  seams — no auth logic, delivery, org-management, or payroll processing beyond the seam
  (constitution II).
- UI consumes theme tokens (no hardcoded hex); visible focus states, status not by colour
  alone, `aria` linkage on field errors, WCAG AA contrast; the "business use only" banner is
  always visible on the booking form (constitution V, FR-013).
- Secrets never committed; `server/.env.example` kept in sync.

**Scale/Scope**: 5 screens (4 role screens + Login), 8 reason codes, 10-state request workflow,
monthly vendor invoice batches of tens–low-hundreds of lines, ~5 primary entities plus
auth/session/notification-intent tables. 18 functional requirements (FR-001…FR-016, incl.
FR-001a/FR-001b).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Constitution v1.0.0 — five principles.

| Principle | Gate | Status |
|---|---|---|
| **I. Policy Fidelity & Traceability** | Per-reason eligibility, deadline, and routing rules held as data and traceable to CR-PROC-MU-RH-12; deviations documented. | **PASS** — `lib/reasonCodes.ts` already a data table; this plan extends it with the eligibility-condition set (FR-001/001a/001b) rather than inline `if`s. Late-booking "accept but flag" deviation already documented in spec Edge Cases + FR-005. |
| **II. Standalone Module, Thin Seams** | Auth, notifications, employee/org, payroll are injected ports; no logic beyond the seam. | **PASS with design note** — new auth is built behind an `AuthProvider` seam (local credential strategy now, OIDC/platform SSO later) and kept in its own `AuthAccount`/`Session` tables separate from org data. Notification-recipient resolution is a pure `lib/notifications.ts` port that only *decides* recipients (persisted as `NotificationIntent`), never delivers. Employee/org stays a local stub table. Payroll hand-off for salary-deduction recovery emits a record, does not process. |
| **III. Append-Only Audit Trail (NON-NEGOTIABLE)** | Every request state transition + authorisation action writes an immutable audit event in the same transaction. | **PASS — plan commits to closing current gaps.** Today `clear-work-attendance`, invoice `match`/`dispute`/`validate`/`escalate`, and charge `recover` do not emit audit rows and several mutations are not wrapped in a transaction with their audit write. Phase 1 data-model + Phase 2 tasks make every mutation `prisma.$transaction([...change..., ...audit...])`. `AuditEvent` becomes **polymorphic** (`entityType` ∈ REQUEST / INVOICE_BATCH / INVOICE_LINE / PERSONAL_USE_CHARGE, `entityId`, nullable `requestId`) so batch/line/charge authorisation actions land in the **same append-only trail** as request transitions — no reliance on mutable per-row actor columns. `AuditEvent` has no update/delete route and no `updatedAt`. |
| **IV. Server-Authoritative Validation, Test-First** | Rules enforced server-side on validated input; tests written before implementation; enum lists are the single source of truth. | **PASS — plan commits to remediation.** Repo currently has zero tests (a standing violation). This plan introduces the Vitest harness first, then follows red-green-refactor for every new/changed rule, and back-fills tests for existing rules to reach SC-008. Enum values move to native Prisma enums whose string values match `lib/enums.ts`, keeping one source of truth. |
| **V. Role-Tailored, Token-Based UI** | Screens designed per role; theme tokens not hardcoded hex; accessibility baseline; mandatory banner always visible. | **PASS with work items** — `theme.ts` tokens exist and MUI is in use; this plan adds the a11y pass (focus rings, `aria-describedby` on errors, contrast check of status colours), responsive behaviour for the two employee screens + nav collapse, confirmation on destructive actions, and verifies the FR-013 banner is a persistent element on New Request. |

**No violations require Complexity Tracking.** The datastore move, auth, and test harness are
mandated by the clarified spec and the constitution itself, not added complexity.

**Post-Phase 1 re-check**: see "Constitution Re-Check" at the end of this file.

## Project Structure

### Documentation (this feature)

```text
specs/001-taxi-management/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output — decisions on auth, Postgres move, testing, audit, notifications
├── data-model.md        # Phase 1 output — entities, new fields, enums, state machine, transaction rules
├── quickstart.md        # Phase 1 output — how to run and validate the release end to end
├── contracts/
│   ├── rest-api.md      # REST endpoint contracts (requests, approvals, invoices, personal-use, employees)
│   └── auth.md          # Login / logout / session / current-user contract + authorisation matrix
├── checklists/
│   └── requirements.md  # Spec quality checklist (already present)
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code (repository root)

```text
package.json                     # root orchestrator (concurrently dev; add: test, lint, typecheck)
docker-compose.yml               # NEW — local Postgres 16 for dev + parity with CI/prod

server/
├── .env.example                 # add DATABASE_URL (postgres), SESSION_SECRET, AUTH_STRATEGY
├── prisma/
│   ├── schema.prisma            # provider -> postgresql; native enums; + AuthAccount, Session,
│   │                            #   NotificationIntent; + Employee.isHR; + eligibility-declaration
│   │                            #   fields on TaxiBookingRequest; AuditEvent -> polymorphic
│   │                            #   (entityType/entityId, nullable requestId)
│   ├── migrations/              # fresh initial Postgres migration (SQLite migration retired)
│   └── seed.ts                  # + isHR flags; + AuthAccount rows (dev passwords)
├── src/
│   ├── index.ts                 # + cookie/session middleware, helmet, /api/auth routes, 401 shape
│   ├── auth/                    # NEW — the auth seam
│   │   ├── AuthProvider.ts      #   interface: verifyCredentials(), (later) verifySso()
│   │   ├── localStrategy.ts     #   argon2 credential check against AuthAccount
│   │   ├── session.ts           #   create/read/revoke Session; cookie helpers
│   │   └── routes.ts            #   POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me
│   ├── lib/
│   │   ├── currentUser.ts       # rewritten — resolve employee from session cookie, not X-Employee-Id
│   │   ├── authorize.ts         # NEW — role guards: requireSelf, requireApprover, requireHR, requireManCom
│   │   ├── reasonCodes.ts       # + eligibilityConditions per reason (data-verifiable vs declared)
│   │   ├── bookingRules.ts      # + assertDataVerifiableEligibility(); declaration-shortfall computation
│   │   ├── audit.ts             # recordAuditEvent stays; + helper to compose change+audit in one txn
│   │   ├── notifications.ts     # NEW — resolveRecipients(event, request) -> NotificationIntent[]
│   │   ├── matching.ts          # unchanged logic; called within HR-guarded route
│   │   └── enums.ts             # re-exports Prisma enums (values unchanged); keeps the seam
│   └── routes/
│       ├── requests.ts          # + eligibility gate on submit; every transition in a txn with audit;
│       │                        #   emit NotificationIntents; clear-work-attendance emits audit
│       ├── invoices.ts          # + requireHR on all mutations; append-only AuditEvent rows on
│       │                        #   validate/escalate/match/dispute (entityType INVOICE_*)
│       ├── personalUse.ts       # + requireHR; confirm/recover write append-only AuditEvent rows
│       └── employees.ts         # + requireCurrentUser (currently unguarded)
└── tests/                       # NEW
    ├── setup.ts                 # test DB bootstrap + truncate-between-tests
    ├── unit/                    # bookingRules, reasonCodes, matching, notifications, authorize
    ├── integration/             # one happy-path per user story + fail-path per FR via Supertest
    └── fixtures/                # seed helpers, sample invoice CSV

client/
├── src/
│   ├── main.tsx                 # wrap in <AuthProvider> instead of bare IdentityProvider
│   ├── api/client.ts            # drop X-Employee-Id; send cookies; on 401 -> redirect to /login
│   ├── auth/                    # NEW
│   │   ├── AuthContext.tsx      #   currentUser from GET /api/auth/me; login()/logout()
│   │   └── RequireAuth.tsx      #   route guard wrapper
│   ├── identity/IdentityContext.tsx  # REMOVED (picker retired) — replaced by AuthContext
│   ├── pages/
│   │   ├── LoginPage.tsx        # NEW
│   │   ├── NewRequestPage.tsx   # inline validation; reason cards; declared-eligibility inputs;
│   │   │                        #   persistent FR-013 banner; autosave draft; a11y
│   │   ├── MyRequestsPage.tsx   # status stepper; collapsible history (audit); actionable empty state
│   │   ├── ApprovalsPage.tsx    # eligibility-shortfall flags; two-gate reason-G UI; confirm on reject
│   │   └── HrMonitoringPage.tsx # DataGrid sort/filter/paginate; searchable request combobox for
│   │                            #   manual match; currency formatting; bulk match
│   ├── components/
│   │   ├── Layout.tsx           # remove "log in as" Select; show current user + logout; nav collapse
│   │   ├── StatusBadge.tsx      # + icon/text so status is not colour-only
│   │   ├── StatusStepper.tsx    # NEW
│   │   ├── HistoryTimeline.tsx  # NEW — renders AuditEvent list
│   │   └── ConfirmDialog.tsx    # NEW
│   └── theme.ts                 # verify AA contrast on status tokens; add focus-visible styles
└── tests/                       # NEW — RTL smoke tests for the 4 screens + LoginPage

.github/workflows/ci.yml         # NEW/updated — lint, tsc -b, server + client tests w/ Postgres service
```

**Structure Decision**: Keep the existing two-package web-app layout (`client/` SPA + `server/`
REST API) orchestrated from the root `package.json`. All new server code lands under
`server/src/{auth,lib,routes}` and `server/tests/`; all new client code under
`client/src/{auth,pages,components}` and `client/tests/`. No new top-level packages — the auth
and notification "modules" are directories behind interface seams, not separate deployables,
consistent with constitution II ("thin seams", not extra projects).

## Complexity Tracking

*No constitution violations to justify — this section intentionally left empty.*

## Constitution Re-Check (post-Phase 1 design)

Re-evaluated after `data-model.md` and `contracts/` were written:

- **I. Policy Fidelity** — PASS. `data-model.md` keeps every per-reason condition in the
  `reasonCodes` table with a `source` note referencing the policy clause; no rule moved into
  route code.
- **II. Thin Seams** — PASS. `contracts/auth.md` defines the auth surface as four endpoints
  backed by a swappable `AuthProvider`; `AuthAccount`/`Session` tables hold only credentials and
  session state, never org attributes. `NotificationIntent` records decisions only.
- **III. Audit Trail** — PASS. `data-model.md` §"Transaction & audit rules" enumerates every
  mutating operation and its required same-transaction append-only `AuditEvent` write. The
  table is polymorphic (`entityType`/`entityId`) so request, invoice-batch, invoice-line, and
  charge authorisation actions share one immutable trail; `AuditEvent` is insert-only (no
  update/delete endpoints, no `updatedAt`). No compliance record depends on a mutable column.
- **IV. Server-Authoritative + Test-First** — PASS. Contracts specify server-side validation and
  status codes for every rule; the test plan in `quickstart.md` and the Phase 2 task ordering
  put the Vitest harness and failing tests before implementation.
- **V. Role-Tailored, Token-Based UI** — PASS. Design keeps MUI theme tokens as the only colour
  source, adds the named a11y work items, and preserves the persistent FR-013 banner on New
  Request.

No new violations introduced by the design.
