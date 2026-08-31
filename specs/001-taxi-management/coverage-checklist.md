# SC-008 Test Coverage Checklist

Maps each functional-requirement business rule to the automated test(s) that cover its pass and
fail paths, per SC-008. The suite must be green in CI before the release is "done".

| FR | Test(s) | Kind |
|----|---------|------|
| FR-001 (reasons held as data) | `server/tests/unit/reasonCodes.test.ts` | unit |
| FR-001a (data-verifiable hard gates) | `server/tests/unit/bookingRules.test.ts` · `server/tests/integration/us1-rules.test.ts` | unit + integration |
| FR-001b (declared conditions + shortfall flag) | `server/tests/unit/bookingRules.test.ts` · `server/tests/integration/us1-rules.test.ts` · `us1-booking.test.ts` | unit + integration |
| FR-002 (declaration gate, F exempt) | `server/tests/unit/bookingRules.test.ts` · `server/tests/integration/us1-rules.test.ts` | unit + integration |
| FR-003 (routing to ManCom for G/H) | `server/tests/integration/us2-mancom.test.ts` | integration |
| FR-004 (two-step reason-G gate) | `server/tests/integration/us2-mancom.test.ts` | integration |
| FR-005 (late-booking flag) | `server/tests/unit/bookingRules.test.ts` · `server/tests/integration/us1-rules.test.ts` | unit + integration |
| FR-006 (lifecycle + cancel window) | `server/tests/integration/us1-booking.test.ts` · `us1-rules.test.ts` | integration |
| FR-007 (append-only audit, no update/delete) | `server/tests/integration/us1-*.test.ts` · `us2-mancom.test.ts` · `us3-reconciliation.test.ts` | integration |
| FR-008 (share candidates, no auto-merge) | `server/tests/unit/bookingRules.test.ts` · `server/tests/integration/us1-rules.test.ts` | unit + integration |
| FR-009 (import + normalised auto-match) | `server/tests/unit/matching.test.ts` · `server/tests/integration/us3-reconciliation.test.ts` | unit + integration |
| SC-004 (≥90% auto-match on a realistic batch) | `server/tests/integration/us3-reconciliation.test.ts` (realistic fixture) | integration |
| FR-010 (flag/confirm/charge/consent) | `server/tests/integration/us3-reconciliation.test.ts` | integration |
| FR-011 (12-month repeat → disciplinary flag) | `server/tests/integration/us3-reconciliation.test.ts` | integration |
| FR-012 (Appendix-1 fields persisted) | `server/tests/integration/us1-booking.test.ts` (draft create) | integration |
| FR-013 (business-use banner always visible) | `client/tests/NewRequestPage.test.tsx` | client smoke |
| FR-014 (approver count + history visibility) | `server/tests/integration/us1-booking.test.ts` (auditEvents on GET /:id) | integration |
| FR-015 (auth + sessions + attribution) | `server/tests/unit/session.test.ts` · `server/tests/integration/auth.test.ts` | unit + integration |
| FR-016 (role enforcement, 403 no state change) | `server/tests/unit/authorize.test.ts` · `server/tests/integration/us2-mancom.test.ts` · `us3-reconciliation.test.ts` | unit + integration |

## Per-user-story integration test

| Story | Test |
|-------|------|
| US1 — Employee books and tracks a taxi | `server/tests/integration/us1-booking.test.ts` |
| US2 — ManCom emergency / exceptional | `server/tests/integration/us2-mancom.test.ts` |
| US3 — HR reconciliation & recovery | `server/tests/integration/us3-reconciliation.test.ts` |

## Per-screen smoke test

| Screen | Test |
|--------|------|
| New Request | `client/tests/NewRequestPage.test.tsx` |
| My Requests | `client/tests/MyRequestsPage.test.tsx` |
| Approvals | `client/tests/ApprovalsPage.test.tsx` |
| HR Monitoring | `client/tests/HrMonitoringPage.test.tsx` |
| Login | `client/tests/LoginPage.test.tsx` |

## Running

```bash
docker compose up -d db
npm --prefix server run prisma:migrate          # dev DB
npm --prefix server run test:unit               # no DB needed
npm --prefix server run test:integration        # needs Postgres + .env.test
npm --prefix client test
```

CI (`.github/workflows/ci.yml`) runs lint + typecheck + `npm test` (both packages) + server
coverage against a `postgres:16` service container.
