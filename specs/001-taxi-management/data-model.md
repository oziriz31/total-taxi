# Phase 1 Data Model: Taxi Management Module

Source: [spec.md](./spec.md) Key Entities + Requirements, [research.md](./research.md) decisions,
and the existing `server/prisma/schema.prisma`. This document describes the **target** model
after this release. Fields marked **NEW** do not exist today; everything else is present and
retained.

Datastore: PostgreSQL 16, Prisma ORM. The five enum-shaped fields become **native Prisma
enums** with members identical to today's string values (see §Enums).

---

## Enums

| Enum | Members (unchanged string values) |
|---|---|
| `ReasonCode` | `A_OVERTIME`, `B_NIGHT_SHIFT`, `C_APPOINTMENT`, `D_COMPANY_EVENT`, `E_AIRPORT_TRANSFER`, `F_MEDICAL`, `G_EMERGENCY_WORK`, `H_EXCEPTIONAL_CASE` |
| `RequestStatus` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `CANCELLED`, `BOOKED`, `COMPLETED`, `FLAGGED_FOR_REVIEW`, `PERSONAL_USE_CONFIRMED`, `CLEARED` |
| `RecoveryMethod` | `CASHIER_PAYMENT`, `SALARY_DEDUCTION` |
| `ChargeStatus` | `PENDING`, `RECOVERED` |
| `MatchStatus` | `MATCHED`, `UNMATCHED`, `DISPUTED` |
| `NotificationEvent` **NEW** | `REQUEST_SUBMITTED`, `APPROVAL_DEADLINE_APPROACHING` (reserved — no producer in this release), `REQUEST_APPROVED`, `REQUEST_REJECTED`, `PERSONAL_USE_CHARGE_RAISED`, `INVOICE_LINES_UNMATCHED` |
| `AuditEntityType` **NEW** | `REQUEST`, `INVOICE_BATCH`, `INVOICE_LINE`, `PERSONAL_USE_CHARGE` |

`lib/enums.ts` re-exports the generated Prisma enums plus the existing `asReasonCode` /
`asRequestStatus` narrowing helpers, so it stays the single import point (the seam).

---

## Entities

### Employee  *(local stub for the future shared Employee/Org module — constitution II)*

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | |
| `name`, `position`, `department` | `String` | org attributes |
| `email` | `String @unique` | also the login identifier |
| `managerId` | `String?` | self-relation → N+1; `manager` / `reports` relations |
| `isManCom` | `Boolean @default(false)` | ManCom-member role |
| `isHR` **NEW** | `Boolean @default(false)` | HR role gate for reconciliation endpoints (FR-016, R5) |
| `hasCompanyVehicle`, `hasTransportAllowance` | `Boolean @default(false)` | base eligibility inputs (FR-001a) |
| `createdAt` | `DateTime @default(now())` | |
| relations | | `bookingRequests` (Requester), `approvals` (Approver), `personalUseCharges`, `invoiceBatchesValidated`, `auditEvents`, `authAccount?` **NEW**, `sessions[]` **NEW**, `notificationIntents[]` **NEW** |

**Rules**: identity/role data is read from this table only; it is never written by the auth
flow. `isHR` and `isManCom` are independent (the seed HR Manager has both).

---

### AuthAccount  **NEW**  *(auth seam — separate from org data, R1)*

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | |
| `employeeId` | `String @unique` | 1–1 with Employee |
| `email` | `String @unique` | mirrors `Employee.email`; the credential subject |
| `passwordHash` | `String` | argon2id |
| `disabledAt` | `DateTime?` | soft-disable without deleting history |
| `createdAt`, `updatedAt` | `DateTime` | |

**Rules**: a login attempt for an employee with no `AuthAccount` or a non-null `disabledAt`
fails with the same generic "invalid credentials" response (no account enumeration).

---

### Session  **NEW**  *(opaque server-side session, R1)*

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id` | 256-bit random, base64url; the value stored in the cookie |
| `employeeId` | `String` | → Employee |
| `createdAt` | `DateTime @default(now())` | |
| `lastSeenAt` | `DateTime` | updated on use; drives 8 h idle expiry |
| `expiresAt` | `DateTime` | absolute cap (30 d from creation) |
| `revokedAt` | `DateTime?` | set on logout / forced revocation |

**Rules**: a request is authenticated iff a matching `Session` exists with
`revokedAt IS NULL AND expiresAt > now() AND lastSeenAt > now() - 8h`. Middleware bumps
`lastSeenAt`. Never updated except `lastSeenAt` / `revokedAt`.

---

### TaxiBookingRequest  *(the digitised Appendix 1 form)*

Existing fields (retained): `id`, `employeeId` + `employee` (Requester), `positionSnapshot`,
`departmentSnapshot`, `reasonCode`, `justification?`, `declarationConfirmed`, `journeyFrom`,
`journeyTo`, `travelDate`, `pickupTime`, `taxiContactNumber?`, `status` (default `DRAFT`),
`lateBooking`, `approverId?` + `approver` (Approver), `approvedAt?`, `rejectionReason?`,
`workAttendanceClearedAt?`, `actualPickupAt?`, `actualDropoffAt?`, `personalUseFlag`,
`personalUseCharge?`, `sharedGroupId?`, `submittedAt?`, `createdAt`, `updatedAt`,
`invoiceLines[]`, `auditEvents[]`.

| NEW field | Type | Notes |
|---|---|---|
| `eligibilityDeclarations` | `Json @default("{}")` | the collected declared-condition values for the chosen reason (FR-001b, R7). Shape per reason, e.g. `{ authorisedOvertimeHours: 2.5, finishesAfter1630: true }` |
| `eligibilityShortfalls` | `String[] @default([])` | names of declared conditions unmet/not-affirmed at submit; drives the Approvals "shortfall" flag |
| `workAttendanceClearedById` | `String?` | ManCom actor for reason-G gate 1 (self-audit; pairs with existing `workAttendanceClearedAt`) |
| `notificationIntents` | `NotificationIntent[]` | relation |

**Validation rules** (server-authoritative, constitution IV):
- `reasonCode` ∈ `ReasonCode`; `journeyFrom`/`journeyTo` non-empty; `travelDate`/`pickupTime`
  parseable dates (existing Zod `createSchema`).
- **Edit** only while `status == DRAFT` and by the owner (existing).
- **Submit** (`DRAFT → PENDING_APPROVAL`):
  - `assertDeclarationSatisfied(reasonCode, declarationConfirmed)` — reason F exempt (existing).
  - **NEW** `assertDataVerifiableEligibility(reasonCode, employee)` — reason A requires
    `!hasCompanyVehicle && !hasTransportAllowance`; reason C requires `!hasCompanyVehicle`.
    Failure → **422** naming the failed condition (FR-001a).
  - **NEW** compute `eligibilityShortfalls` from `eligibilityDeclarations` vs the reason's
    `declaredConditions` thresholds; store, do **not** block (FR-001b).
  - Reason G: require `workAttendanceClearedAt != null` (existing) — else 422.
  - Non-ManCom reasons: require `employee.managerId != null` (existing) — else 422.
  - Set `submittedAt`; compute `lateBooking = isLateBooking(reasonCode, travelDate, submittedAt)`
    (existing FR-005).
  - Reason A: compute share candidates (existing `findShareWindow` + `sameLocality`), return on
    the response — never auto-merge (FR-008).
- **Approve** (`PENDING_APPROVAL → APPROVED`): `assertApproverEligible(approver, reasonCode,
  requester)` (existing) **+ NEW** `requireApproverFor(request)` guard (must be the resolved N+1
  or, for G/H, a ManCom member).
- **Reject** (`PENDING_APPROVAL → REJECTED`): non-empty `reason` (existing).
- **Cancel** (`DRAFT|PENDING_APPROVAL → CANCELLED`): owner only (existing).
- **Book** (`APPROVED → BOOKED`): non-empty `taxiContactNumber` (existing).
- **Complete** (`BOOKED → COMPLETED`): optional actual pickup/dropoff (existing).
- **clear-work-attendance** (reason G only, ManCom only): sets `workAttendanceClearedAt` +
  **NEW** `workAttendanceClearedById` + **NEW** emits an `AuditEvent` (`action = WORK_ATTENDANCE_CLEARED`).

---

### State machine (`RequestStatus`)

```
DRAFT ──submit──▶ PENDING_APPROVAL ──approve──▶ APPROVED ──book──▶ BOOKED ──complete──▶ COMPLETED
  │                     │                                                                   │
  ├──cancel──▶ CANCELLED│──reject──▶ REJECTED                                               │
  │                     └──cancel──▶ CANCELLED                          ┌────flag-for-review─┘
  │                                                                    ▼
  └(reason G) clear-work-attendance sets a gate, status stays DRAFT   FLAGGED_FOR_REVIEW
                                                                       │
                                                    clear-review──▶ CLEARED
                                                    confirm-personal-use──▶ PERSONAL_USE_CONFIRMED
```

Terminal: `REJECTED`, `CANCELLED`, `CLEARED`, `PERSONAL_USE_CONFIRMED`. Every arrow above is a
transaction that writes one `AuditEvent` (see §Transaction & audit rules). Transitions not on
this diagram are rejected with **409**.

---

### AuditEvent  *(polymorphic, append-only — constitution III, R4)*

One immutable trail for **every** state transition and authorisation action — request-scoped and
monitoring alike.

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | |
| `entityType` **NEW** | `AuditEntityType` | `REQUEST` \| `INVOICE_BATCH` \| `INVOICE_LINE` \| `PERSONAL_USE_CHARGE` |
| `entityId` **NEW** | `String` | id of the audited row |
| `requestId` + `request` **CHG** | `String?` → TaxiBookingRequest | nullable now; set (== `entityId`) when `entityType == REQUEST`, so request-detail relations/queries are unchanged |
| `actorId` + `actor` | `String` → Employee | the authenticated user who acted |
| `action` **NEW** | `String` | short verb: `SUBMIT`, `APPROVE`, `REJECT`, `CANCEL`, `BOOK`, `COMPLETE`, `FLAG_FOR_REVIEW`, `CLEAR_REVIEW`, `WORK_ATTENDANCE_CLEARED`, `CHARGE_CONFIRMED`, `BATCH_VALIDATED`, `BATCH_ESCALATED`, `LINE_MATCHED`, `LINE_DISPUTED`, `CHARGE_RECOVERED` |
| `fromStatus` | `RequestStatus?` | set only when `entityType == REQUEST`; null for the first event / non-transition notes |
| `toStatus` | `RequestStatus?` | set only when `entityType == REQUEST`; `== fromStatus` for non-transition request notes (e.g. work-attendance cleared) |
| `note` | `String?` | e.g. rejection reason, late-booking note, disciplinary-flag note, dispute reason |
| `createdAt` | `DateTime @default(now())` | |

**Rules**: insert-only. No update or delete endpoint. No `updatedAt`. Always written in the same
`prisma.$transaction([...])` as the mutation it records, via `applyRequestTransition` (REQUEST)
or `recordEntityAudit` (batch/line/charge). Request events are visible to the requester, their
approver, and HR (FR-014) via `GET /api/requests/:id`; batch/line/charge events are visible to
HR via the batch/charge detail endpoints. No compliance record depends on a mutable column.

---

### TaxiVendorInvoiceBatch

Existing (retained, unchanged): `id`, `month`, `receivedAt`, `totalAmount`, `validatedByHRId` +
`validatedBy`, `validatedAt`, `escalatedToManCom`, `lines[]`. **No new columns** — the actor and
timestamp for validate / escalate live in `AuditEvent` (`entityType = INVOICE_BATCH`).
`validatedByHRId` / `validatedAt` / `escalatedToManCom` stay as a denormalised convenience the
existing UI reads; they are not the compliance record.

**Rules**: create / import lines / match / validate / escalate all require `isHR` (FR-016).
`totalAmount` is recomputed on line import as `Σ amount + Σ waitingTimeCharge` (existing).
`validate` and `escalate` each write an `AuditEvent` (`action = BATCH_VALIDATED` /
`BATCH_ESCALATED`) in the same transaction.

---

### TaxiVendorInvoiceLine

Existing (retained, unchanged): `id`, `batchId` + `batch`, `vendorTripRef?`, `date`,
`fromLocation`, `toLocation`, `amount`, `waitingTimeCharge`, `matchedRequestId?` +
`matchedRequest`, `matchStatus` (default `UNMATCHED`), `createdAt`. **No new columns** — the
actor + timestamp for a match / dispute live in `AuditEvent` (`entityType = INVOICE_LINE`).

**Rules** (FR-009, R8):
- `normalisePlace(s)` = trim → lowercase → collapse internal whitespace → strip `.,;:'"()-/` →
  apply the curated alias map (`lib/placeAliases.ts`).
- Auto-match sets `matchStatus = MATCHED` and `matchedRequestId` **only** when exactly one
  `BOOKED`/`COMPLETED` request on the **same calendar day** has `normalisePlace(journeyFrom)` ==
  `normalisePlace(line.fromLocation)` and the same for the `to` endpoint, and the request has no
  existing line (`invoiceLines: { none: {} }`). Zero or >1 candidates → left `UNMATCHED`, never
  guessed.
- Manual match / dispute require `isHR`; each writes an `AuditEvent` (`action = LINE_MATCHED` /
  `LINE_DISPUTED`, dispute reason in `note`) in the same transaction.
- A match-rate integration test asserts ≥ 90 % of a realistic sample fixture auto-matches (SC-004).

---

### PersonalUseCharge

Existing (retained, unchanged): `id`, `requestId @unique` + `request`, `employeeId` +
`employee`, `amount`, `recoveryMethod`, `employeeConsentRef?`, `status` (default `PENDING`),
`disciplinaryFlag`, `createdAt`. **No new columns** — the actor + timestamp for confirm / recover
live in `AuditEvent` (`entityType = PERSONAL_USE_CHARGE`, `action = CHARGE_CONFIRMED` /
`CHARGE_RECOVERED`).

**Rules** (FR-010, FR-011):
- Confirm requires `isHR`. `recoveryMethod == SALARY_DEDUCTION` ⇒ `employeeConsentRef` required
  (existing, 422 otherwise).
- `disciplinaryFlag = (count of this employee's PersonalUseCharge in trailing 12 months ≥ 1)`
  at creation (existing) — i.e. the second charge within 12 months flags.
- Created in the same `$transaction` as the request's `→ PERSONAL_USE_CONFIRMED` audit event
  and a `CHARGE_CONFIRMED` `AuditEvent` for the charge itself.
- `recover` sets `status = RECOVERED` and writes a `CHARGE_RECOVERED` `AuditEvent` in one transaction.
- `SALARY_DEDUCTION` charges are the payroll hand-off record (constitution II) — no payroll
  processing here.

---

### NotificationIntent  **NEW**  *(decide-not-deliver seam — R6, spec §6)*

| Field | Type | Notes |
|---|---|---|
| `id` | `String @id @default(cuid())` | |
| `event` | `NotificationEvent` | |
| `requestId?` + `request` | `String?` | null for batch-level events (`INVOICE_LINES_UNMATCHED`) |
| `batchId?` | `String?` | set for batch-level events |
| `recipientId` + `recipient` | `String` → Employee | |
| `reason` | `String` | why this recipient (e.g. `"resolved approver"`, `"requester"`, `"N+1 of charged employee"`, `"HR"`) |
| `createdAt` | `DateTime @default(now())` | |
| `deliveredAt` | `DateTime?` | stamped by a future delivery worker; unused by this release |

**Rules**: rows are produced by `resolveRecipients(event, request)` inside the transaction of
the triggering action. This release never reads `deliveredAt` back; it only needs the intents to
exist and be correct (testable).

---

## Transaction & audit rules (constitution III checklist)

Every row below is one `prisma.$transaction`:

| Operation | Status change | Append-only `AuditEvent` (same txn) | Notification intents |
|---|---|---|---|
| submit | `DRAFT → PENDING_APPROVAL` | `REQUEST` / `SUBMIT` (+ late-booking note) | `REQUEST_SUBMITTED` → approver |
| clear-work-attendance | none (gate set; `workAttendanceClearedAt/ById` set) | `REQUEST` / `WORK_ATTENDANCE_CLEARED` (`from == to`) | — |
| approve | `PENDING_APPROVAL → APPROVED` | `REQUEST` / `APPROVE` | `REQUEST_APPROVED` → requester |
| reject | `PENDING_APPROVAL → REJECTED` | `REQUEST` / `REJECT` (reason in note) | `REQUEST_REJECTED` → requester |
| cancel | `DRAFT|PENDING_APPROVAL → CANCELLED` | `REQUEST` / `CANCEL` | — |
| book | `APPROVED → BOOKED` | `REQUEST` / `BOOK` | — |
| complete | `BOOKED → COMPLETED` | `REQUEST` / `COMPLETE` | — |
| flag-for-review | `* → FLAGGED_FOR_REVIEW` | `REQUEST` / `FLAG_FOR_REVIEW` | — |
| clear-review | `FLAGGED_FOR_REVIEW → CLEARED` | `REQUEST` / `CLEAR_REVIEW` | — |
| confirm-personal-use | `FLAGGED_FOR_REVIEW → PERSONAL_USE_CONFIRMED` | `REQUEST` / `CONFIRM_PERSONAL_USE` (+ disciplinary note) **and** `PERSONAL_USE_CHARGE` / `CHARGE_CONFIRMED`; create `PersonalUseCharge` | `PERSONAL_USE_CHARGE_RAISED` → requester + their N+1 |
| invoice validate | — (`validatedByHRId/At` denorm) | `INVOICE_BATCH` / `BATCH_VALIDATED` | — |
| invoice escalate | — (`escalatedToManCom = true` denorm) | `INVOICE_BATCH` / `BATCH_ESCALATED` | — |
| line auto-match / manual match | `matchStatus = MATCHED`, `matchedRequestId` set | `INVOICE_LINE` / `LINE_MATCHED` (one per matched line) | on batch match run: `INVOICE_LINES_UNMATCHED` → all HR if any remain |
| line dispute | `matchStatus = DISPUTED` | `INVOICE_LINE` / `LINE_DISPUTED` (reason in note) | — |
| charge recover | `PersonalUseCharge.status → RECOVERED` | `PERSONAL_USE_CHARGE` / `CHARGE_RECOVERED` | — |

A denied authorisation check (403) performs **none** of the above.

---

## Migration outline (retire SQLite → PostgreSQL baseline)

1. Set `datasource.provider = "postgresql"`, `DATABASE_URL` → `postgresql://…`.
2. Add the `enum` blocks (`ReasonCode`, `RequestStatus`, `RecoveryMethod`, `ChargeStatus`,
   `MatchStatus`, `NotificationEvent`, `AuditEntityType`); change the enum-shaped fields from
   `String` to their enum type (values already match; no data transform).
3. Add `Employee.isHR`; `AuthAccount`, `Session`, `NotificationIntent` models.
4. Add the NEW columns on `TaxiBookingRequest` (`eligibilityDeclarations`,
   `eligibilityShortfalls`, `workAttendanceClearedById`). **No** new columns on
   `TaxiVendorInvoiceBatch` / `TaxiVendorInvoiceLine` / `PersonalUseCharge`.
5. `AuditEvent`: add `entityType`, `entityId`, `action`; make `requestId` nullable; make
   `fromStatus` / `toStatus` nullable.
6. Delete the SQLite migration folder; `prisma migrate dev --name init_postgres` to generate a
   single fresh PostgreSQL baseline.
7. Update `seed.ts`: `isHR: true` on the HR Manager; an `AuthAccount` (argon2id dev password)
   per seeded employee.
