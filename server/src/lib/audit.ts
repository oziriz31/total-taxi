import { Prisma } from "@prisma/client";
import { AuditEntityType, RequestStatus } from "./enums";
import { prisma } from "./prisma";

// A Prisma client or an interactive-transaction client — both expose the model
// delegates we use here.
export type Tx = Prisma.TransactionClient | typeof prisma;

/**
 * Low-level append-only write for a REQUEST-scoped event. Prefer
 * `applyRequestTransition` (which also moves status) for real transitions.
 */
export async function recordAuditEvent(params: {
  requestId: string;
  actorId: string;
  action: string;
  fromStatus?: RequestStatus | null;
  toStatus?: RequestStatus | null;
  note?: string;
  tx?: Tx;
}) {
  const client = params.tx ?? prisma;
  return client.auditEvent.create({
    data: {
      entityType: "REQUEST",
      entityId: params.requestId,
      requestId: params.requestId,
      actorId: params.actorId,
      action: params.action,
      fromStatus: params.fromStatus ?? undefined,
      toStatus: params.toStatus ?? undefined,
      note: params.note,
    },
  });
}

/** Allowed request state transitions (data-model.md §state machine). */
const ALLOWED_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  DRAFT: ["PENDING_APPROVAL", "CANCELLED"],
  PENDING_APPROVAL: ["APPROVED", "REJECTED", "CANCELLED"],
  APPROVED: ["BOOKED"],
  BOOKED: ["COMPLETED"],
  COMPLETED: ["FLAGGED_FOR_REVIEW"],
  FLAGGED_FOR_REVIEW: ["CLEARED", "PERSONAL_USE_CONFIRMED"],
  REJECTED: [],
  CANCELLED: [],
  CLEARED: [],
  PERSONAL_USE_CONFIRMED: [],
};

export class InvalidTransitionError extends Error {
  constructor(
    public readonly from: RequestStatus,
    public readonly to: RequestStatus,
  ) {
    super(`Invalid request transition: ${from} → ${to}`);
    this.name = "InvalidTransitionError";
  }
}

/**
 * Move a request from `from` to `to` and write the matching append-only
 * `AuditEvent`, both on the passed transaction client. Passing `from == to`
 * records a non-transition note (e.g. WORK_ATTENDANCE_CLEARED) without moving
 * status. Throws `InvalidTransitionError` (map to 409) for a disallowed move.
 */
export async function applyRequestTransition(params: {
  tx: Tx;
  requestId: string;
  from: RequestStatus;
  to: RequestStatus;
  actorId: string;
  action: string;
  note?: string;
  extraData?: Prisma.TaxiBookingRequestUncheckedUpdateInput;
}) {
  const { tx, requestId, from, to, actorId, action, note, extraData } = params;

  if (from !== to && !(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) {
    throw new InvalidTransitionError(from, to);
  }

  const request = await tx.taxiBookingRequest.update({
    where: { id: requestId },
    data: {
      ...(from !== to ? { status: to } : {}),
      ...extraData,
    },
  });

  await tx.auditEvent.create({
    data: {
      entityType: "REQUEST",
      entityId: requestId,
      requestId,
      actorId,
      action,
      fromStatus: from,
      toStatus: to,
      note,
    },
  });

  return request;
}

/**
 * Append-only audit write for a non-request entity (invoice batch/line, charge).
 * Always call inside the same `prisma.$transaction` as the change it records.
 */
export async function recordEntityAudit(params: {
  tx: Tx;
  entityType: AuditEntityType;
  entityId: string;
  actorId: string;
  action: string;
  note?: string;
}) {
  return params.tx.auditEvent.create({
    data: {
      entityType: params.entityType,
      entityId: params.entityId,
      actorId: params.actorId,
      action: params.action,
      note: params.note,
    },
  });
}
