import { describe, expect, it } from "vitest";
import {
  NotPermittedError,
  assertApproverFor,
  assertHR,
  assertManCom,
  assertSelf,
} from "../../src/lib/authorize";
import type { Employee } from "@prisma/client";

const emp = (o: Partial<Employee> = {}): Employee =>
  ({
    id: "e1",
    name: "E",
    position: "Agent",
    department: "Ops",
    email: "e@x.com",
    managerId: null,
    isManCom: false,
    isHR: false,
    hasCompanyVehicle: false,
    hasTransportAllowance: false,
    createdAt: new Date(),
    ...o,
  }) as Employee;

describe("assertSelf", () => {
  it("passes when ids match", () => {
    expect(() => assertSelf("e1", "e1")).not.toThrow();
  });
  it("throws NotPermittedError when ids differ", () => {
    expect(() => assertSelf("e1", "e2")).toThrow(NotPermittedError);
  });
});

describe("assertHR / assertManCom", () => {
  it("assertHR passes only for isHR", () => {
    expect(() => assertHR(emp({ isHR: true }))).not.toThrow();
    expect(() => assertHR(emp())).toThrow(NotPermittedError);
  });
  it("assertManCom passes only for isManCom", () => {
    expect(() => assertManCom(emp({ isManCom: true }))).not.toThrow();
    expect(() => assertManCom(emp())).toThrow(NotPermittedError);
  });
});

describe("assertApproverFor", () => {
  const requesterUnderManager = { employee: { managerId: "mgr" } };

  it("A–F: the resolved N+1 may approve", () => {
    expect(() =>
      assertApproverFor(emp({ id: "mgr" }), { reasonCode: "A_OVERTIME", ...requesterUnderManager }),
    ).not.toThrow();
  });

  it("A–F: a stranger may not approve", () => {
    expect(() =>
      assertApproverFor(emp({ id: "other" }), { reasonCode: "A_OVERTIME", ...requesterUnderManager }),
    ).toThrow(NotPermittedError);
  });

  it("G/H: a ManCom member may approve even if not the N+1", () => {
    expect(() =>
      assertApproverFor(emp({ id: "mc", isManCom: true }), {
        reasonCode: "G_EMERGENCY_WORK",
        ...requesterUnderManager,
      }),
    ).not.toThrow();
  });

  it("G/H: a non-ManCom N+1 may NOT approve", () => {
    expect(() =>
      assertApproverFor(emp({ id: "mgr" }), {
        reasonCode: "H_EXCEPTIONAL_CASE",
        ...requesterUnderManager,
      }),
    ).toThrow(NotPermittedError);
  });
});
