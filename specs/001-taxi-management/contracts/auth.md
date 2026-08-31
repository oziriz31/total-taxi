# Contract: Authentication & Authorisation

Backs FR-015 / FR-016 / SC-007. All endpoints are under `/api/auth`. Sessions are opaque
server-side rows referenced by an **httpOnly, `Secure`, `SameSite=Lax`** cookie named
`ttx_session`. JSON only. See [research.md](../research.md) R1/R5.

---

## POST /api/auth/login

Authenticate with email + password, start a session.

**Request body**
```json
{ "email": "jean.marie@totalenergies.mu", "password": "string" }
```

| Response | When | Body |
|---|---|---|
| `200` + `Set-Cookie: ttx_session=…` | credentials valid, account enabled | `{ "employee": Employee, "roles": Role[] }` |
| `400` | body fails schema (`email` not an email, `password` empty) | `{ "error": <zod flatten> }` |
| `401` | unknown email, wrong password, or `AuthAccount.disabledAt` set | `{ "error": "invalid credentials" }` (identical for all three — no enumeration) |
| `429` | > 10 failed attempts for one email in 15 min | `{ "error": "too many attempts, try later" }` |

`Role` ∈ `"EMPLOYEE" | "MANAGER" | "MANCOM" | "HR"`. `EMPLOYEE` is always present; `MANAGER` is
present iff the employee has ≥ 1 report; `MANCOM`/`HR` mirror `isManCom`/`isHR`.

---

## POST /api/auth/logout

Revoke the current session. Idempotent.

| Response | When | Body |
|---|---|---|
| `204` + `Set-Cookie: ttx_session=; Max-Age=0` | always (even with no/invalid cookie) | — |

---

## GET /api/auth/me

Return the authenticated employee. Used by the SPA on load and after login.

| Response | When | Body |
|---|---|---|
| `200` | valid session | `{ "employee": Employee, "roles": Role[] }` |
| `401` | no cookie, or session revoked/expired/idle-timed-out | `{ "error": "not authenticated" }` |

Side effect on `200`: `Session.lastSeenAt` is bumped.

---

## Authentication middleware (all non-auth `/api/*` routes)

`requireCurrentUser` replaces the old `X-Employee-Id` header check:

1. Read `ttx_session` cookie → look up `Session`.
2. Valid iff `revokedAt IS NULL AND expiresAt > now() AND lastSeenAt > now() - 8h`.
3. Valid → set `req.currentEmployeeId`, bump `lastSeenAt`, `next()`.
4. Invalid/absent → `401 { "error": "not authenticated" }`, no body leakage.

`X-Employee-Id` is no longer read anywhere.

---

## Authorisation matrix (`lib/authorize.ts` guards → HTTP 403 `{ "error": "not permitted" }`)

| Endpoint group | Guard | Rule |
|---|---|---|
| `POST/PATCH /api/requests/:id` (own draft ops), `submit`, `cancel` | `requireSelf` | `request.employeeId == currentEmployeeId` |
| `POST /api/requests/:id/approve` `/reject` | `requireApproverFor` | resolved N+1 (`request.employee.managerId == me`) for A–F; `isManCom` for G/H |
| `POST /api/requests/:id/clear-work-attendance` | `requireManCom` | `isManCom == true` and `reasonCode == G_EMERGENCY_WORK` |
| `POST /api/requests/:id/book` `/complete` | `requireSelf` OR `requireHR` | requester books/completes their own; HR may close out from reconciliation |
| `GET /api/requests` (`mine`), `GET /api/requests/:id` | `requireCurrentUser` | any authenticated user; `:id` detail limited to requester, its approver, or HR |
| `GET /api/requests?forApproval=true` | `requireCurrentUser` | returns only rows the caller may approve |
| All `/api/invoices/**` mutations + `/api/*personal-use*` mutations | `requireHR` | `isHR == true` |
| `GET /api/employees**` | `requireCurrentUser` | any authenticated user (needed for approver display) |

A `403` produces **no** state change and **no** `AuditEvent` (spec Edge Case).

---

## Referenced shape

`Employee` (subset returned by auth endpoints):
```json
{
  "id": "clx…", "name": "Jean Marie", "position": "Customer Service Agent",
  "department": "Operations", "email": "jean.marie@totalenergies.mu",
  "managerId": "clx…", "isManCom": false, "isHR": false,
  "hasCompanyVehicle": false, "hasTransportAllowance": false
}
```
