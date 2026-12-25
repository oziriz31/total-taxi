import type { Employee, TaxiBookingRequest } from "@prisma/client";
import { NotificationEvent } from "./enums";
import type { Tx } from "./audit";

export interface Recipient {
  employeeId: string;
  reason: string;
}

export type RequestForNotify = TaxiBookingRequest & { employee: Pick<Employee, "id" | "managerId"> };

/**
 * Pure: decide WHO should be notified for an event and WHY. Delivery is out of
 * scope (spec §6 / Assumptions) — see `writeIntents` for persistence.
 */
export function resolveRecipients(
  event: NotificationEvent,
  ctx: { request?: RequestForNotify; hrEmployeeIds?: string[] },
): Recipient[] {
  const { request } = ctx;
  switch (event) {
    case "REQUEST_SUBMITTED":
      return request?.approverId
        ? [{ employeeId: request.approverId, reason: "resolved approver" }]
        : [];

    case "REQUEST_APPROVED":
    case "REQUEST_REJECTED":
      return request ? [{ employeeId: request.employeeId, reason: "requester" }] : [];

    case "PERSONAL_USE_CHARGE_RAISED": {
      if (!request) return [];
      const out: Recipient[] = [{ employeeId: request.employeeId, reason: "requester" }];
      if (request.employee.managerId) {
        out.push({ employeeId: request.employee.managerId, reason: "N+1 of charged employee" });
      }
      return out;
    }

    case "INVOICE_LINES_UNMATCHED":
      return (ctx.hrEmployeeIds ?? []).map((employeeId) => ({ employeeId, reason: "HR" }));

    case "APPROVAL_DEADLINE_APPROACHING":
      // Reserved — no producer in this release.
      return request?.approverId
        ? [
            { employeeId: request.approverId, reason: "approver" },
            { employeeId: request.employeeId, reason: "requester" },
          ]
        : [];

    default:
      return [];
  }
}

/**
 * Resolve recipients and insert `NotificationIntent` rows on the passed
 * transaction client. Call inside the same `$transaction` as the triggering
 * action.
 */
export async function writeIntents(
  tx: Tx,
  event: NotificationEvent,
  ctx: { request?: RequestForNotify; batchId?: string },
) {
  let recipients: Recipient[];
  if (event === "INVOICE_LINES_UNMATCHED") {
    const hr = await tx.employee.findMany({ where: { isHR: true }, select: { id: true } });
    recipients = resolveRecipients(event, { hrEmployeeIds: hr.map((e) => e.id) });
  } else {
    recipients = resolveRecipients(event, { request: ctx.request });
  }
  if (recipients.length === 0) return [];

  return Promise.all(
    recipients.map((r) =>
      tx.notificationIntent.create({
        data: {
          event,
          requestId: ctx.request?.id ?? null,
          batchId: ctx.batchId ?? null,
          recipientId: r.employeeId,
          reason: r.reason,
        },
      }),
    ),
  );
}
