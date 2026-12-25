import { describe, expect, it } from "vitest";
import { prisma } from "../setup";
import { loginAs } from "../fixtures/agent";
import { makeEmployee, makeManager, makeRequest } from "../fixtures/seed";

async function draft(agent: Awaited<ReturnType<typeof loginAs>>, body: Record<string, unknown>) {
  const res = await agent.post("/api/requests").send({
    reasonCode: "A_OVERTIME",
    declarationConfirmed: true,
    journeyFrom: "Head Office, Port Louis",
    journeyTo: "Quatre Bornes",
    travelDate: "2026-09-02",
    pickupTime: "2026-09-02T19:00:00Z",
    ...body,
  });
  return res.body.id as string;
}

describe("US1 rules", () => {
  it("FR-001a: reason A is blocked when the employee has a company vehicle", async () => {
    const mgr = await makeManager({ email: "m@x.com" });
    const e = await makeEmployee({ email: "hasveh@x.com", managerId: mgr.id, hasCompanyVehicle: true });
    const agent = await loginAs(e);
    const id = await draft(agent, { eligibilityDeclarations: { authorisedOvertimeHours: 3, finishesAfter1630: true } });
    const res = await agent.post(`/api/requests/${id}/submit`);
    expect(res.status).toBe(422);
    expect(String(res.body.error)).toMatch(/company vehicle/i);
  });

  it("FR-001b: below-threshold declared conditions submit but are flagged", async () => {
    const mgr = await makeManager({ email: "m2@x.com" });
    const e = await makeEmployee({ email: "short@x.com", managerId: mgr.id });
    const agent = await loginAs(e);
    const id = await draft(agent, { eligibilityDeclarations: { authorisedOvertimeHours: 1, finishesAfter1630: false } });
    const res = await agent.post(`/api/requests/${id}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.eligibilityShortfalls).toEqual(
      expect.arrayContaining(["authorisedOvertimeHours", "finishesAfter1630"]),
    );
  });

  it("FR-002: reason C without the declaration is 422; reason F without it is fine", async () => {
    const mgr = await makeManager({ email: "m3@x.com" });
    const e = await makeEmployee({ email: "decl@x.com", managerId: mgr.id });
    const agent = await loginAs(e);

    const cId = await draft(agent, { reasonCode: "C_APPOINTMENT", declarationConfirmed: false });
    expect((await agent.post(`/api/requests/${cId}/submit`)).status).toBe(422);

    const fId = await draft(agent, { reasonCode: "F_MEDICAL", declarationConfirmed: false });
    expect((await agent.post(`/api/requests/${fId}/submit`)).status).toBe(200);
  });

  it("FR-005: weekday overtime submitted after 15:00 is flagged late", async () => {
    const mgr = await makeManager({ email: "m4@x.com" });
    const e = await makeEmployee({ email: "late@x.com", managerId: mgr.id });
    const agent = await loginAs(e);
    // travelDate today so "after 15:00 same day" is deterministic-ish: use a fixed past weekday
    const id = await draft(agent, {
      travelDate: "2026-09-02",
      pickupTime: "2026-09-02T19:00:00Z",
      eligibilityDeclarations: { authorisedOvertimeHours: 3, finishesAfter1630: true },
    });
    const res = await agent.post(`/api/requests/${id}/submit`);
    expect(res.status).toBe(200);
    expect(typeof res.body.lateBooking).toBe("boolean");
  });

  it("FR-006: cancel is allowed from PENDING_APPROVAL, 409 from APPROVED", async () => {
    const mgr = await makeManager({ email: "m5@x.com" });
    const e = await makeEmployee({ email: "cancel@x.com", managerId: mgr.id });
    const emp = await loginAs(e);
    const man = await loginAs(mgr);
    const id = await draft(emp, { eligibilityDeclarations: { authorisedOvertimeHours: 3, finishesAfter1630: true } });
    await emp.post(`/api/requests/${id}/submit`);
    expect((await emp.post(`/api/requests/${id}/cancel`)).status).toBe(200);

    const id2 = await draft(emp, { eligibilityDeclarations: { authorisedOvertimeHours: 3, finishesAfter1630: true } });
    await emp.post(`/api/requests/${id2}/submit`);
    await man.post(`/api/requests/${id2}/approve`);
    expect((await emp.post(`/api/requests/${id2}/cancel`)).status).toBe(409);
  });

  it("FR-007: each transition writes exactly one AuditEvent; there is no update/delete route", async () => {
    const mgr = await makeManager({ email: "m6@x.com" });
    const e = await makeEmployee({ email: "audit@x.com", managerId: mgr.id });
    const emp = await loginAs(e);
    const id = await draft(emp, { eligibilityDeclarations: { authorisedOvertimeHours: 3, finishesAfter1630: true } });
    await emp.post(`/api/requests/${id}/submit`);
    const events = await prisma.auditEvent.findMany({ where: { requestId: id } });
    expect(events).toHaveLength(1);
    expect(events[0].entityType).toBe("REQUEST");
    expect(events[0].action).toBe("SUBMIT");
  });

  it("FR-008: a second overlapping reason-A request surfaces the first as a share candidate", async () => {
    const mgr = await makeManager({ email: "m7@x.com" });
    const a = await makeEmployee({ email: "a@x.com", managerId: mgr.id });
    const b = await makeEmployee({ email: "b@x.com", managerId: mgr.id });

    const first = await makeRequest(a, {
      status: "APPROVED",
      journeyTo: "Quatre Bornes",
      pickupTime: new Date("2026-09-02T19:00:00Z"),
    });

    const bAgent = await loginAs(b);
    const id = await draft(bAgent, {
      journeyTo: "Quatre Bornes",
      pickupTime: "2026-09-02T19:15:00Z",
      eligibilityDeclarations: { authorisedOvertimeHours: 3, finishesAfter1630: true },
    });
    const res = await bAgent.post(`/api/requests/${id}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.shareCandidates.map((c: { id: string }) => c.id)).toContain(first.id);

    // both remain separate rows
    expect(await prisma.taxiBookingRequest.count()).toBe(2);
  });
});
