import type { Employee, TaxiBookingRequest } from "@prisma/client";
import { prisma } from "./prisma";
import { ReasonCode } from "./enums";
import { getReasonMeta } from "./reasonCodes";

export type Role = "EMPLOYEE" | "MANAGER" | "MANCOM" | "HR";

export class NotPermittedError extends Error {
  constructor(message = "not permitted") {
    super(message);
    this.name = "NotPermittedError";
  }
}

/** Roles are derived from org data — there is no role table (research.md R5). */
export async function deriveRoles(employee: Employee): Promise<Role[]> {
  const roles: Role[] = ["EMPLOYEE"];
  const reports = await prisma.employee.count({ where: { managerId: employee.id } });
  if (reports > 0) roles.push("MANAGER");
  if (employee.isManCom) roles.push("MANCOM");
  if (employee.isHR) roles.push("HR");
  return roles;
}

/** The acting user may only touch their own request. */
export function assertSelf(currentEmployeeId: string, ownerId: string) {
  if (currentEmployeeId !== ownerId) throw new NotPermittedError();
}

export function assertHR(employee: Employee) {
  if (!employee.isHR) throw new NotPermittedError();
}

export function assertManCom(employee: Employee) {
  if (!employee.isManCom) throw new NotPermittedError();
}

/**
 * The acting user may approve/reject/clear this request: the resolved N+1 for
 * reasons A–F, a ManCom member for G/H.
 */
export function assertApproverFor(
  approver: Employee,
  request: Pick<TaxiBookingRequest, "reasonCode"> & { employee: Pick<Employee, "managerId"> },
) {
  const meta = getReasonMeta(request.reasonCode as ReasonCode);
  if (meta.requiresManComApprover) {
    if (!approver.isManCom) throw new NotPermittedError();
    return;
  }
  if (request.employee.managerId !== approver.id && !approver.isManCom) {
    throw new NotPermittedError();
  }
}
