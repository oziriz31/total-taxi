// Single import point (the seam) for the workflow's enum values.
//
// These are now **native Prisma enums** (Postgres) — see prisma/schema.prisma.
// This module re-exports the generated enums plus the explicit value tuples the
// API boundary uses in `z.enum(...)`, and the narrowing helpers for values read
// back from Prisma.

export {
  ReasonCode,
  RequestStatus,
  RecoveryMethod,
  ChargeStatus,
  MatchStatus,
  NotificationEvent,
  AuditEntityType,
} from "@prisma/client";

import type {
  ReasonCode as ReasonCodeT,
  RequestStatus as RequestStatusT,
  RecoveryMethod as RecoveryMethodT,
  ChargeStatus as ChargeStatusT,
  MatchStatus as MatchStatusT,
} from "@prisma/client";

// Explicit tuples for `z.enum(...)`. The `satisfies` clause fails compilation if
// a member drifts from the Prisma enum.
export const REASON_CODE_VALUES = [
  "A_OVERTIME",
  "B_NIGHT_SHIFT",
  "C_APPOINTMENT",
  "D_COMPANY_EVENT",
  "E_AIRPORT_TRANSFER",
  "F_MEDICAL",
  "G_EMERGENCY_WORK",
  "H_EXCEPTIONAL_CASE",
] as const satisfies readonly ReasonCodeT[];

export const REQUEST_STATUS_VALUES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "BOOKED",
  "COMPLETED",
  "FLAGGED_FOR_REVIEW",
  "PERSONAL_USE_CONFIRMED",
  "CLEARED",
] as const satisfies readonly RequestStatusT[];

export const RECOVERY_METHOD_VALUES = [
  "CASHIER_PAYMENT",
  "SALARY_DEDUCTION",
] as const satisfies readonly RecoveryMethodT[];

export const CHARGE_STATUS_VALUES = ["PENDING", "RECOVERED"] as const satisfies readonly ChargeStatusT[];

export const MATCH_STATUS_VALUES = [
  "MATCHED",
  "UNMATCHED",
  "DISPUTED",
] as const satisfies readonly MatchStatusT[];

// Narrowing casts for values whose static type is widened to `string`.
export function asReasonCode(value: string): ReasonCodeT {
  return value as ReasonCodeT;
}
export function asRequestStatus(value: string): RequestStatusT {
  return value as RequestStatusT;
}
