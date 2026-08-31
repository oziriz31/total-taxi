import { describe, expect, it } from "vitest";
import { REASON_CODES, getReasonMeta } from "../../src/lib/reasonCodes";
import { REASON_CODE_VALUES } from "../../src/lib/enums";

describe("reason-code metadata", () => {
  it("covers exactly the eight policy reason codes", () => {
    expect(REASON_CODES.map((r) => r.code).sort()).toEqual([...REASON_CODE_VALUES].sort());
  });

  it("every reason carries an eligibility block", () => {
    for (const r of REASON_CODES) {
      expect(r.eligibility).toBeDefined();
      expect(Array.isArray(r.eligibility.dataVerifiable)).toBe(true);
      expect(Array.isArray(r.eligibility.declaredConditions)).toBe(true);
    }
  });

  it("reason A hard-gates on no vehicle + no allowance and declares overtime hours", () => {
    const a = getReasonMeta("A_OVERTIME");
    expect(a.eligibility.dataVerifiable).toEqual(["noCompanyVehicle", "noTransportAllowance"]);
    expect(a.eligibility.declaredConditions.map((c) => c.name)).toContain("authorisedOvertimeHours");
  });

  it("reason C hard-gates on no vehicle only", () => {
    expect(getReasonMeta("C_APPOINTMENT").eligibility.dataVerifiable).toEqual(["noCompanyVehicle"]);
  });

  it("reason F has neither a hard gate nor declared conditions", () => {
    const f = getReasonMeta("F_MEDICAL");
    expect(f.eligibility.dataVerifiable).toEqual([]);
    expect(f.eligibility.declaredConditions).toEqual([]);
    expect(f.requiresDeclaration).toBe(false);
  });

  it("reasons G and H require a ManCom approver", () => {
    expect(getReasonMeta("G_EMERGENCY_WORK").requiresManComApprover).toBe(true);
    expect(getReasonMeta("H_EXCEPTIONAL_CASE").requiresManComApprover).toBe(true);
    expect(getReasonMeta("G_EMERGENCY_WORK").requiresWorkAttendanceClearance).toBe(true);
  });

  it("getReasonMeta throws for an unknown code", () => {
    // @ts-expect-error — deliberately invalid
    expect(() => getReasonMeta("Z_NOPE")).toThrow();
  });
});
