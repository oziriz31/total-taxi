import { describe, expect, it } from "vitest";
import {
  RuleViolation,
  assertDataVerifiableEligibility,
  assertDeclarationSatisfied,
  computeEligibilityShortfalls,
  findShareWindow,
  isLateBooking,
  sameLocality,
} from "../../src/lib/bookingRules";

describe("assertDeclarationSatisfied", () => {
  it("requires the declaration for reason A", () => {
    expect(() => assertDeclarationSatisfied("A_OVERTIME", false)).toThrow(RuleViolation);
    expect(() => assertDeclarationSatisfied("A_OVERTIME", true)).not.toThrow();
  });
  it("exempts reason F (medical)", () => {
    expect(() => assertDeclarationSatisfied("F_MEDICAL", false)).not.toThrow();
  });
});

describe("assertDataVerifiableEligibility (FR-001a)", () => {
  const withVehicle = { hasCompanyVehicle: true, hasTransportAllowance: false };
  const withAllowance = { hasCompanyVehicle: false, hasTransportAllowance: true };
  const clean = { hasCompanyVehicle: false, hasTransportAllowance: false };

  it("blocks reason A when the employee has a company vehicle", () => {
    expect(() => assertDataVerifiableEligibility("A_OVERTIME", withVehicle)).toThrow(/company vehicle/);
  });
  it("blocks reason A when the employee has a transport allowance", () => {
    expect(() => assertDataVerifiableEligibility("A_OVERTIME", withAllowance)).toThrow(/transport allowance/);
  });
  it("allows reason A for an eligible employee", () => {
    expect(() => assertDataVerifiableEligibility("A_OVERTIME", clean)).not.toThrow();
  });
  it("blocks reason C only on the company vehicle", () => {
    expect(() => assertDataVerifiableEligibility("C_APPOINTMENT", withVehicle)).toThrow(RuleViolation);
    expect(() => assertDataVerifiableEligibility("C_APPOINTMENT", withAllowance)).not.toThrow();
  });
  it("never blocks reason F", () => {
    expect(() => assertDataVerifiableEligibility("F_MEDICAL", withVehicle)).not.toThrow();
  });
});

describe("computeEligibilityShortfalls (FR-001b)", () => {
  it("flags overtime hours below 2 and an unaffirmed boolean for reason A", () => {
    expect(
      computeEligibilityShortfalls("A_OVERTIME", { authorisedOvertimeHours: 1, finishesAfter1630: false }),
    ).toEqual(["authorisedOvertimeHours", "finishesAfter1630"]);
  });
  it("returns nothing when reason A conditions are all affirmed", () => {
    expect(
      computeEligibilityShortfalls("A_OVERTIME", { authorisedOvertimeHours: 3, finishesAfter1630: true }),
    ).toEqual([]);
  });
  it("treats missing declarations as shortfalls", () => {
    expect(computeEligibilityShortfalls("A_OVERTIME", {})).toEqual([
      "authorisedOvertimeHours",
      "finishesAfter1630",
    ]);
  });
  it("reason F has no declared conditions", () => {
    expect(computeEligibilityShortfalls("F_MEDICAL", null)).toEqual([]);
  });
});

describe("isLateBooking (FR-005)", () => {
  // 2026-09-02 is a Wednesday.
  const travel = new Date("2026-09-02T19:00:00");

  it("weekday overtime submitted after 15:00 is late", () => {
    expect(isLateBooking("A_OVERTIME", travel, new Date("2026-09-02T16:00:00"))).toBe(true);
  });
  it("weekday overtime submitted before 15:00 is not late", () => {
    expect(isLateBooking("A_OVERTIME", travel, new Date("2026-09-02T14:00:00"))).toBe(false);
  });
  it("non-timed reasons are never late", () => {
    expect(isLateBooking("F_MEDICAL", travel, new Date("2026-09-10T00:00:00"))).toBe(false);
  });
});

describe("findShareWindow / sameLocality", () => {
  it("brackets the pickup time by ±60 minutes by default", () => {
    const { from, to } = findShareWindow(new Date("2026-09-02T19:00:00Z"));
    expect(from.toISOString()).toBe("2026-09-02T18:00:00.000Z");
    expect(to.toISOString()).toBe("2026-09-02T20:00:00.000Z");
  });
  it("compares localities case/space-insensitively", () => {
    expect(sameLocality("  Quatre Bornes ", "quatre bornes")).toBe(true);
    expect(sameLocality("Curepipe", "Rose Hill")).toBe(false);
  });
});
