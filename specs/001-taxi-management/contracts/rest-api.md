# Contract: REST API

Covers requests, approvals, invoice reconciliation, personal-use recovery, and employee lookup.
All routes require an authenticated session (see [auth.md](./auth.md)); unauthenticated → `401`.
Authorisation failures → `403 { "error": "not permitted" }`. Rule violations → `422
{ "error": "<message>" }`. Invalid transitions → `409`. Schema failures → `400
{ "error": <zod flatten> }`. JSON unless noted.

Legend: **[NEW]** = not in the current implementation, **[CHG]** = behaviour changes this
release, otherwise the endpoint exists and is retained.

---

## Reason codes

### GET /api/requests/reason-codes
`200` → `ReasonCodeMeta[]`. **[CHG]** each item gains an `eligibility` block:
```json
{
  "code": "A_OVERTIME", "label": "A - Overtime", "description": "…",
  "requiresDeclaration": true, "requiresManComApprover": false,
  "requiresWorkAttendanceClearance": false,
  "eligibility": {
    "dataVerifiable": ["noCompanyVehicle", "noTransportAllowance"],
    "declaredConditions": [
      { "name": "authorisedOvertimeHours", "type": "number", "min": 2, "label": "Authorised overtime hours" },
      { "name": "finishesAfter1630", "type": "boolean", "label": "Finishing after 16:30" }
    ]
  }
}
```

---

## Requests

### GET /api/requests
Query params: `mine=true`, `forApproval=true`, `needsWorkAttendanceClearance=true`,
`status=CSV`. **[CHG]** `forApproval` / detail results are filtered to what the caller may see
(auth matrix).
`200` → `TaxiBookingRequest[]` (includes `employee`, `approver`, `personalUseCharge`).

### GET /api/requests/:id
`200` → `TaxiBookingRequest` incl. `auditEvents` (asc), `personalUseCharge`,
**[NEW]** `notificationIntents`. `403` if caller is not requester / approver / HR. `404` if absent.

### POST /api/requests
Create a draft. Body (Zod `createSchema`, **[CHG]** `+ eligibilityDeclarations`):
```json
{
  "reasonCode": "A_OVERTIME", "justification": "optional",
  "declarationConfirmed": false,
  "journeyFrom": "Head Office, Port Louis", "journeyTo": "Quatre Bornes",
  "travelDate": "2026-09-02", "pickupTime": "2026-09-02T19:00:00Z",
  "eligibilityDeclarations": { "authorisedOvertimeHours": 2.5, "finishesAfter1630": true }
}
```
`201` → the draft. `positionSnapshot` / `departmentSnapshot` captured from the employee record.

### PATCH /api/requests/:id
Owner + `status == DRAFT` only. Partial of `createSchema`. `403` not owner, `409` not draft.

### POST /api/requests/:id/clear-work-attendance  **[CHG]**
`requireManCom`; `reasonCode == G_EMERGENCY_WORK` only.
Effect (one transaction): set `workAttendanceClearedAt`, **[NEW]** `workAttendanceClearedById`,
**[NEW]** write `AuditEvent` note `WORK_ATTENDANCE_CLEARED`.
`200` → request. `422` if not reason G. `403` if not ManCom.

### POST /api/requests/:id/submit  **[CHG]**
`requireSelf`; `status == DRAFT`. Ordered checks:
1. `assertDeclarationSatisfied` (reason F exempt) → `422`.
2. **[NEW]** `assertDataVerifiableEligibility` — A: `!hasCompanyVehicle && !hasTransportAllowance`;
   C: `!hasCompanyVehicle`. Fail → `422 { "error": "Reason A requires that you have no company vehicle and no transport allowance." }`.
3. Reason G: `workAttendanceClearedAt` set → else `422`.
4. Non-ManCom reason: `employee.managerId` set → else `422`.
5. **[NEW]** compute `eligibilityShortfalls` from declarations vs `declaredConditions` (no block).
6. Set `submittedAt`; `lateBooking = isLateBooking(...)`.
7. Reason A: gather share candidates (`APPROVED`/`BOOKED`, same locality, ±60 min).
8. One transaction: `status → PENDING_APPROVAL`, `AuditEvent`, **[NEW]**
   `NotificationIntent(REQUEST_SUBMITTED → approver)`.

`200` → `{ "request": TaxiBookingRequest, "shareCandidates": TaxiBookingRequest[], "lateBooking": boolean }`.

### POST /api/requests/:id/approve  **[CHG]**
`requireApproverFor`; `status == PENDING_APPROVAL`. `assertApproverEligible` (existing).
Body: `{ "note"?: string }`. One transaction: `status → APPROVED`, set `approverId`,
`approvedAt`, `AuditEvent`, **[NEW]** `NotificationIntent(REQUEST_APPROVED → requester)`.
`200` → request. `403` wrong approver. `422` approver not ManCom for G/H. `409` not pending.

### POST /api/requests/:id/reject  **[CHG]**
`requireApproverFor`; `status == PENDING_APPROVAL`. Body: `{ "reason": string (min 1) }`.
One transaction: `status → REJECTED`, `rejectionReason`, `approverId`, `AuditEvent(note=reason)`,
**[NEW]** `NotificationIntent(REQUEST_REJECTED → requester)`. `200` → request.

### POST /api/requests/:id/cancel  **[CHG]**
`requireSelf`; `status ∈ {DRAFT, PENDING_APPROVAL}`. One transaction: `status → CANCELLED`,
`AuditEvent`. `200` → request. `409` otherwise.

### POST /api/requests/:id/book  **[CHG]**
`requireSelf` or `requireHR`; `status == APPROVED`. Body:
`{ "taxiContactNumber": string (min 1), "sharedGroupId"?: string }`.
One transaction: `status → BOOKED`, fields, `AuditEvent`. `200` → request.

### POST /api/requests/:id/complete  **[CHG]**
`requireSelf` or `requireHR`; `status == BOOKED`. Body:
`{ "actualPickupAt"?: date, "actualDropoffAt"?: date }` (pickup defaults to now).
One transaction: `status → COMPLETED`, fields, `AuditEvent`. `200` → request.

---

## Invoices  *(all mutations `requireHR` — **[CHG]**)*

### GET /api/invoices/batches
`200` → `InvoiceBatch[]` with `_count.lines`.

### GET /api/invoices/batches/:id
`200` → batch with `lines` (incl. `matchedRequest.employee`) and `validatedBy`.

### POST /api/invoices/batches
Body: `{ "month": "2026-06" }`. `201` → batch.

### POST /api/invoices/batches/:id/lines
`multipart/form-data` with `file` (CSV: `vendorTripRef,date,from,to,amount,waitingTimeCharge`)
**or** JSON `{ "lines": [ … ] }`. One transaction inserts all lines; recomputes
`batch.totalAmount = Σ amount + Σ waitingTimeCharge`. `201` → `{ "imported": number }`.
`400` if neither file nor `lines`.

### POST /api/invoices/batches/:id/match  **[CHG]**
Runs `autoMatchBatch` (endpoint normalisation + alias map + same-day + single-candidate, R8).
Each newly matched line, in one transaction, sets `matchStatus = MATCHED` / `matchedRequestId`
and writes **[NEW]** an `AuditEvent` (`entityType = INVOICE_LINE`, `action = LINE_MATCHED`,
`actorId = caller`). If unmatched lines remain → **[NEW]**
`NotificationIntent(INVOICE_LINES_UNMATCHED → each HR)`.
`200` → `{ "totalLines": n, "matched": n, "unmatched": n }`.

### POST /api/invoices/lines/:id/match  **[CHG]**
Body: `{ "requestId": string }`. One transaction: set `matchedRequestId`, `matchStatus = MATCHED`,
write **[NEW]** `AuditEvent` (`INVOICE_LINE` / `LINE_MATCHED`). `200` → line. Rejects if the
request already has a line.

### POST /api/invoices/lines/:id/dispute  **[CHG]**
Body: `{ "reason"?: string }`. One transaction: set `matchStatus = DISPUTED`, write **[NEW]**
`AuditEvent` (`INVOICE_LINE` / `LINE_DISPUTED`, reason in `note`). `200` → line.

### POST /api/invoices/batches/:id/validate  **[CHG]**
One transaction: set `validatedByHRId = me`, `validatedAt`, write **[NEW]** `AuditEvent`
(`INVOICE_BATCH` / `BATCH_VALIDATED`). `200` → batch.

### POST /api/invoices/batches/:id/escalate  **[CHG]**
One transaction: set `escalatedToManCom = true`, write **[NEW]** `AuditEvent`
(`INVOICE_BATCH` / `BATCH_ESCALATED`). `200` → batch.

---

## Personal-use  *(all mutations `requireHR` — **[CHG]**)*

### POST /api/requests/:id/flag-for-review  **[CHG]**
One transaction: `status → FLAGGED_FOR_REVIEW`, `AuditEvent` (`REQUEST` / `FLAG_FOR_REVIEW`).
`200` → request.

### POST /api/requests/:id/clear-review  **[CHG]**
One transaction: `status → CLEARED`, `AuditEvent` (`REQUEST` / `CLEAR_REVIEW`). `200` → request.

### POST /api/requests/:id/confirm-personal-use  **[CHG]**
Body: `{ "amount": number > 0, "recoveryMethod": "CASHIER_PAYMENT" | "SALARY_DEDUCTION", "employeeConsentRef"?: string }`.
`422` if `SALARY_DEDUCTION` without `employeeConsentRef`.
`disciplinaryFlag = (charges for this employee in trailing 12 months ≥ 1)`.
One transaction: create `PersonalUseCharge`, `status → PERSONAL_USE_CONFIRMED`,
`personalUseFlag = true`, **[NEW]** two `AuditEvent` rows (`REQUEST` / `CONFIRM_PERSONAL_USE`
with disciplinary note if flagged, and `PERSONAL_USE_CHARGE` / `CHARGE_CONFIRMED`),
**[NEW]** `NotificationIntent(PERSONAL_USE_CHARGE_RAISED → requester + their N+1)`.
`201` → `{ "charge": PersonalUseCharge, "request": TaxiBookingRequest }`.

### GET /api/personal-use-charges
Query: `employeeId`, `status`. `200` → `PersonalUseCharge[]` with `employee`, `request`.

### PATCH /api/personal-use-charges/:id/recover  **[CHG]**
One transaction: `status = RECOVERED`, write **[NEW]** `AuditEvent`
(`PERSONAL_USE_CHARGE` / `CHARGE_RECOVERED`). `200` → charge.

---

## Employees

### GET /api/employees  **[CHG]** now `requireCurrentUser`
`200` → `Employee[]` with `manager { id, name }`, ordered by name.

### GET /api/employees/:id  ·  GET /api/employees/:id/reports
`200` → employee / direct reports. `404` if absent.

---

## Contract test checklist (feeds Phase 2 `tasks.md` + SC-008)

Each row = at least one passing and one failing integration test.

| FR | Assertion under test |
|---|---|
| FR-001a | reason A submit blocked when `hasCompanyVehicle` — `422` names the condition |
| FR-001b | reason A submit with `authorisedOvertimeHours: 1` succeeds, `eligibilityShortfalls` contains `authorisedOvertimeHours`, shown on `forApproval` payload |
| FR-002 | reason C submit without `declarationConfirmed` → `422`; reason F without it → `200` |
| FR-003 | reason H submitted by report of a non-ManCom N+1 routes to ManCom, not N+1 |
| FR-004 | reason G `submit` before `clear-work-attendance` → `422`; after → `200`; approve still separate |
| FR-005 | weekday overtime submitted 16:00 → `lateBooking = true`; 14:00 → `false` |
| FR-006 | full DRAFT→…→COMPLETED walk; cancel allowed from PENDING_APPROVAL, `409` from APPROVED |
| FR-007 | every request transition and every batch/line/charge action creates exactly one append-only `AuditEvent` (right `entityType`/`action`) in the same txn; no update/delete route; no `updatedAt` |
| FR-008 | second overlapping reason-A request returns the first in `shareCandidates`, both remain separate rows |
| FR-009 | one unambiguous line auto-matches; a line with two candidates stays `UNMATCHED`; `HQ` vs `Head Office` still matches via normalisation/alias map; realistic ≥20-line fixture → ≥90% matched (SC-004) |
| FR-010 | `SALARY_DEDUCTION` without consent → `422`; with consent → charge created |
| FR-011 | second confirmed charge within 12 months → `disciplinaryFlag = true` |
| FR-012 | `POST /api/requests` persists all Appendix-1 fields incl. snapshots |
| FR-013 | (client smoke) New Request renders the "business use only" banner |
| FR-014 | `?forApproval=true` count matches; `GET /:id` returns full `auditEvents` to requester/approver/HR |
| FR-015 | any `/api/*` call without `ttx_session` → `401`; after login → `200`; after logout → `401` |
| FR-016 | non-HR `POST /api/invoices/batches` → `403`; employee approving own request → `403`; no state change |
