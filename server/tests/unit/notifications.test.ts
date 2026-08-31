import { describe, expect, it } from "vitest";
import { resolveRecipients } from "../../src/lib/notifications";

function req(overrides: Record<string, unknown> = {}) {
  return {
    id: "req1",
    employeeId: "emp-requester",
    approverId: "emp-approver",
    employee: { id: "emp-requester", managerId: "emp-manager" },
    ...overrides,
  } as Parameters<typeof resolveRecipients>[1]["request"];
}

describe("resolveRecipients", () => {
  it("REQUEST_SUBMITTED → the resolved approver", () => {
    expect(resolveRecipients("REQUEST_SUBMITTED", { request: req() })).toEqual([
      { employeeId: "emp-approver", reason: "resolved approver" },
    ]);
  });

  it("REQUEST_SUBMITTED with no approver → nobody", () => {
    expect(resolveRecipients("REQUEST_SUBMITTED", { request: req({ approverId: null }) })).toEqual([]);
  });

  it("REQUEST_APPROVED / REQUEST_REJECTED → the requester", () => {
    for (const e of ["REQUEST_APPROVED", "REQUEST_REJECTED"] as const) {
      expect(resolveRecipients(e, { request: req() })).toEqual([
        { employeeId: "emp-requester", reason: "requester" },
      ]);
    }
  });

  it("PERSONAL_USE_CHARGE_RAISED → requester + their N+1", () => {
    expect(resolveRecipients("PERSONAL_USE_CHARGE_RAISED", { request: req() })).toEqual([
      { employeeId: "emp-requester", reason: "requester" },
      { employeeId: "emp-manager", reason: "N+1 of charged employee" },
    ]);
  });

  it("PERSONAL_USE_CHARGE_RAISED with no manager → just the requester", () => {
    expect(
      resolveRecipients("PERSONAL_USE_CHARGE_RAISED", {
        request: req({ employee: { id: "emp-requester", managerId: null } }),
      }),
    ).toEqual([{ employeeId: "emp-requester", reason: "requester" }]);
  });

  it("INVOICE_LINES_UNMATCHED → every HR employee", () => {
    expect(
      resolveRecipients("INVOICE_LINES_UNMATCHED", { hrEmployeeIds: ["hr1", "hr2"] }),
    ).toEqual([
      { employeeId: "hr1", reason: "HR" },
      { employeeId: "hr2", reason: "HR" },
    ]);
  });
});
