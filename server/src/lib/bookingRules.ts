import { Employee } from "@prisma/client";
import { ReasonCode } from "./enums";
import { getReasonMeta } from "./reasonCodes";

export class RuleViolation extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleViolation";
  }
}

/**
 * Spec section 3.1 — declaration gate, with reason F exempted (urgency
 * overrides the exhaustion-of-alternatives requirement).
 */
export function assertDeclarationSatisfied(reasonCode: ReasonCode, declarationConfirmed: boolean) {
  const meta = getReasonMeta(reasonCode);
  if (meta.requiresDeclaration && !declarationConfirmed) {
    throw new RuleViolation(
      `Reason ${meta.label} requires confirming that all alternative transport options have been exhausted.`
    );
  }
}

/**
 * FR-001a — hard-block submission when a condition verifiable from Employee
 * data is unmet. Reason A requires no company vehicle AND no transport
 * allowance; reason C requires no company vehicle.
 */
export function assertDataVerifiableEligibility(
  reasonCode: ReasonCode,
  employee: Pick<Employee, "hasCompanyVehicle" | "hasTransportAllowance">,
) {
  const meta = getReasonMeta(reasonCode);
  for (const cond of meta.eligibility.dataVerifiable) {
    if (cond === "noCompanyVehicle" && employee.hasCompanyVehicle) {
      throw new RuleViolation(
        `Reason ${meta.label} requires that you do not have a company vehicle.`,
      );
    }
    if (cond === "noTransportAllowance" && employee.hasTransportAllowance) {
      throw new RuleViolation(
        `Reason ${meta.label} requires that you do not have a transport allowance.`,
      );
    }
  }
}

/**
 * FR-001b — for conditions the system cannot verify, return the names of those
 * the employee did not affirm (false / missing / below threshold). Never blocks;
 * the caller stores this on the request and shows it to the approver.
 */
export function computeEligibilityShortfalls(
  reasonCode: ReasonCode,
  declarations: Record<string, unknown> | null | undefined,
): string[] {
  const meta = getReasonMeta(reasonCode);
  const decls = (declarations ?? {}) as Record<string, unknown>;
  const shortfalls: string[] = [];

  for (const c of meta.eligibility.declaredConditions) {
    const value = decls[c.name];
    if (c.type === "boolean") {
      if (value !== true) shortfalls.push(c.name);
    } else {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n) || (c.min !== undefined && n < c.min)) shortfalls.push(c.name);
    }
  }
  return shortfalls;
}

/**
 * Spec section 3.2 — approver resolution. Returns the employee id that must
 * approve this request, or throws if the org chart can't satisfy the
 * ManCom requirement for reasons G/H.
 */
export function resolveRequiredApprover(requester: Employee, reasonCode: ReasonCode): { requiresManCom: boolean } {
  const meta = getReasonMeta(reasonCode);
  if (meta.requiresManComApprover) {
    return { requiresManCom: true };
  }
  if (!requester.managerId) {
    throw new RuleViolation(`${requester.name} has no N+1 manager on file to approve this request.`);
  }
  return { requiresManCom: false };
}

export function assertApproverEligible(approver: Employee, reasonCode: ReasonCode, requester: Employee) {
  const meta = getReasonMeta(reasonCode);
  if (meta.requiresManComApprover && !approver.isManCom) {
    throw new RuleViolation(
      `Reason ${meta.label} requires approval from a ManCom member, but ${approver.name} is not one.`
    );
  }
  if (!meta.requiresManComApprover && approver.id !== requester.managerId && !approver.isManCom) {
    throw new RuleViolation(`${approver.name} is not ${requester.name}'s N+1 manager.`);
  }
}

/**
 * Spec section 3.3 — booking deadlines. Returns whether this submission is
 * late relative to policy, without hard-blocking it (reason G exists
 * precisely for genuine emergencies).
 */
export function isLateBooking(
  reasonCode: ReasonCode,
  travelDate: Date,
  submittedAt: Date
): boolean {
  const isWeekendOrHoliday = [0, 6].includes(travelDate.getDay());

  if (reasonCode === "E_AIRPORT_TRANSFER" && isWeekendOrHoliday) {
    const twoDaysBefore = new Date(travelDate);
    twoDaysBefore.setDate(twoDaysBefore.getDate() - 2);
    return submittedAt > twoDaysBefore;
  }

  if (reasonCode === "A_OVERTIME" && isWeekendOrHoliday) {
    const priorWorkingDay15h = new Date(travelDate);
    priorWorkingDay15h.setDate(priorWorkingDay15h.getDate() - 1);
    priorWorkingDay15h.setHours(15, 0, 0, 0);
    return submittedAt > priorWorkingDay15h;
  }

  if (reasonCode === "A_OVERTIME" || reasonCode === "B_NIGHT_SHIFT") {
    const sameDay15h = new Date(travelDate);
    sameDay15h.setHours(15, 0, 0, 0);
    return submittedAt > sameDay15h;
  }

  return false;
}

/**
 * Spec section 3.4 — mandatory sharing for reason A. Finds other
 * Approved/Booked requests heading to the same locality within a
 * reasonable time window of this one.
 */
export function findShareWindow(pickupTime: Date, windowMinutes = 60): { from: Date; to: Date } {
  const from = new Date(pickupTime.getTime() - windowMinutes * 60000);
  const to = new Date(pickupTime.getTime() + windowMinutes * 60000);
  return { from, to };
}

export function sameLocality(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
