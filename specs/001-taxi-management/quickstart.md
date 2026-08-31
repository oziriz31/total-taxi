# Quickstart & Validation Guide: Taxi Management Module

How to run the module locally and prove the first release works end to end. Details of shapes and
rules live in [data-model.md](./data-model.md) and [contracts/](./contracts/); this guide is the
runnable checklist.

---

## Prerequisites

- Node.js 22 LTS, npm 10+
- Docker (for local PostgreSQL) — or a reachable PostgreSQL 16 instance
- Repo cloned; run all commands from the repo root unless stated

---

## One-time setup

```bash
# 1. Start Postgres (docker-compose.yml — added by this release)
docker compose up -d db

# 2. Server env
cp server/.env.example server/.env
#   DATABASE_URL=postgresql://taxi:taxi@localhost:5432/taxi?schema=public
#   SESSION_SECRET=<any long random string>
#   AUTH_STRATEGY=local

# 3. Install
npm install
npm --prefix server install
npm --prefix client install

# 4. Schema + seed (employees, org chart, isHR/isManCom flags, dev AuthAccounts)
npm --prefix server run prisma:migrate
npm --prefix server run seed
```

Seed logins (all dev password `password123`): an employee with no vehicle/allowance, an N+1
manager, a ManCom member, and an HR Manager (`isHR` + `isManCom`).

---

## Run

```bash
npm run dev          # concurrently: server on :4000, client on :5173 (Vite proxies /api)
```

Open `http://localhost:5173` → you land on **/login** (the "log in as" picker is gone).

---

## Test suites

```bash
npm run lint            # oxlint (client) + server lint
npm run typecheck       # tsc -b for both packages
npm test                # server Vitest (unit + Supertest integration) then client Vitest (RTL smoke)
npm --prefix server test -- --coverage
```

CI (`.github/workflows/ci.yml`) runs the same four steps with a `postgres:16` service container.
The release is "done" (SC-008) when: every FR row in
[contracts/rest-api.md](./contracts/rest-api.md#contract-test-checklist) has a passing and a
failing test, each user story has one happy-path integration test, and each of the five screens
has a smoke test — all green in CI.

---

## Manual end-to-end validation

### Scenario A — Employee booking, P1 (spec User Story 1)

1. Log in as the **employee**. Go to **New Request**.
2. Confirm the red **"Taxi services are strictly for business use only…"** banner is visible and
   stays visible while scrolling (FR-013).
3. Choose reason **Overtime**. The reason picker shows cards with descriptions; selecting
   Overtime reveals the declared-condition inputs (`authorisedOvertimeHours`, `finishes after
   16:30`) and the declaration checkbox.
4. Enter `authorisedOvertimeHours = 1`, journey + date + evening pick-up time, tick the
   declaration, **Submit**.
   - Expected: submission **succeeds** (not blocked — FR-001b), request is `PENDING_APPROVAL`.
5. Log in as the **N+1 manager** → **Approvals**. The request shows a **shortfall flag**
   ("authorised overtime hours below 2"). Approve it.
6. Back as the **employee** → **My Requests**: status stepper shows `Approved`. Enter a taxi
   contact number → **Book**; then **Mark completed**.
   - Expected: `Approved → Booked → Completed`; the collapsible **History** panel lists every
     transition with actor + timestamp (FR-007 / FR-014).

**Negative check (FR-001a):** as an employee who *has* a company vehicle, try to submit an
Overtime request → blocked with a message naming the failed condition.

### Scenario B — ManCom emergency, P2 (spec User Story 2)

1. As the **employee**, create a reason **Emergency Work** request, **Submit**.
   - Expected: `422` — "requires ManCom clearance to attend work" (FR-004 gate 1).
2. As the **ManCom member** → the request appears under work-attendance clearance →
   **Clear to attend work**. Confirm a History entry `WORK_ATTENDANCE_CLEARED` is recorded.
3. As the **employee**, **Submit** again → now `PENDING_APPROVAL`.
4. As the **ManCom member** → **Approvals** → **Approve** (a distinct, second action).
5. Try approving a reason **Exceptional Case** request as the plain N+1 manager → not offered /
   `403` (FR-003).

### Scenario C — HR reconciliation, P3 (spec User Story 3)

1. As **HR** → **HR Monitoring** → **New batch** (`month = 2026-09`).
2. Import `server/tests/fixtures/sample-invoice.csv` (one line matching Scenario A's completed
   trip by date + route, one line matching nothing).
3. **Run auto-match**.
   - Expected: the matching line → `MATCHED` and an `INVOICE_LINE` / `LINE_MATCHED` `AuditEvent`
     is written; the other stays `UNMATCHED`; an `INVOICE_LINES_UNMATCHED` notification intent
     exists for HR (FR-009).
4. On the unmatched line use the **searchable request combobox** (type an employee name, not a
   cuid) to match or **Dispute** it.
5. On a completed request, **Flag for review** → **Confirm personal use**: amount + method
   `SALARY_DEDUCTION` **without** a consent ref → `422`; add the ref → a `PersonalUseCharge` is
   created, request → `PERSONAL_USE_CONFIRMED`, notification intents for the employee + their
   N+1 (FR-010).
6. Repeat the flag→confirm on a second completed request for the **same** employee within 12
   months → the new charge has `disciplinaryFlag = true` (FR-011).
7. Verify money columns render right-aligned as `Rs 1,234.00` and tables sort/filter/paginate.

### Scenario D — Auth & roles (SC-007 / FR-015 / FR-016)

1. With no session, `curl -i http://localhost:4000/api/requests` → `401`.
2. `POST /api/auth/login` with a seed account → `200` + `ttx_session` cookie; the same GET now
   `200`.
3. `POST /api/auth/logout` → `204`; the GET is `401` again.
4. As a non-HR user, `POST /api/invoices/batches` → `403 { "error": "not permitted" }`, and no
   batch row is created.
5. As an employee, `POST /api/requests/:id/approve` on your own request → `403`, status
   unchanged, no new `AuditEvent`.

---

## Definition of Done (release gate)

- [ ] `docker compose up`, migrate, seed, `npm run dev` works from a clean clone
- [ ] `npm run lint`, `npm run typecheck`, `npm test` all green locally and in CI
- [ ] Scenarios A–D pass by hand
- [ ] SC-008 test-coverage checklist complete (every FR row + per-story integration + per-screen smoke)
- [ ] No `X-Employee-Id` references remain; no hardcoded hex in client components; New Request
      banner persistent; destructive actions have a confirm step
- [ ] `server/.env.example` lists every variable the server reads; no secrets committed
