import { describe, expect, it } from "vitest";
import type { Employee } from "@prisma/client";
import { RuleViolation, assertApproverEligible } from "../../src/lib/bookingRules";

const emp = (o: Partial<Employee>): Employee =>
  ({
    id: "x",
    name: "X",
    position: "p",
    department: "d",
    email: "x@x.com",
    managerId: null,
    isManCom: false,
    isHR: false,
    hasCompanyVehicle: false,
    hasTransportAllowance: false,
    createdAt: new Date(),
    ...o,
  }) as Employee;

const requester = emp({ id: "req", name: "Req", managerId: "mgr" });

describe("assertApproverEligible", () => {
  it("A–F: the N+1 manager is eligible", () => {
    expect(() => assertApproverEligible(emp({ id: "mgr", name: "Mgr" }), "A_OVERTIME", requester)).not.toThrow();
  });

  it("A–F: a random employee is not eligible", () => {
    expect(() => assertApproverEligible(emp({ id: "rando" }), "A_OVERTIME", requester)).toThrow(RuleViolation);
  });

  it("G/H: a non-ManCom approver is rejected", () => {
    expect(() => assertApproverEligible(emp({ id: "mgr" }), "G_EMERGENCY_WORK", requester)).toThrow(/ManCom/);
    expect(() => assertApproverEligible(emp({ id: "mgr" }), "H_EXCEPTIONAL_CASE", requester)).toThrow(/ManCom/);
  });

  it("G/H: a ManCom member is accepted", () => {
    expect(() =>
      assertApproverEligible(emp({ id: "mc", isManCom: true }), "G_EMERGENCY_WORK", requester),
    ).not.toThrow();
  });
});
