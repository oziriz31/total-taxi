import { describe, expect, it } from "vitest";
import { prisma } from "../setup";
import { loginAs } from "../fixtures/agent";
import { makeEmployee, makeManager, makeManCom } from "../fixtures/seed";

function baseDraft(reasonCode: string) {
  return {
    reasonCode,
    declarationConfirmed: true,
    journeyFrom: "Head Office, Port Louis",
    journeyTo: "Ebene",
    travelDate: "2026-09-10",
    pickupTime: "2026-09-10T20:00:00Z",
  };
}

describe("US2 — ManCom emergency / exceptional", () => {
  it("FR-003: an Exceptional Case by a report of a non-ManCom N+1 routes to ManCom", async () => {
    const nplus1 = await makeManager({ email: "nm@x.com" }); // not ManCom
    const mancom = await makeManCom({ email: "mc@x.com" });
    const e = await makeEmployee({ email: "ex@x.com", managerId: nplus1.id });

    const emp = await loginAs(e);
    const draft = await emp.post("/api/requests").send(baseDraft("H_EXCEPTIONAL_CASE"));
    const id = draft.body.id;
    await emp.post(`/api/requests/${id}/submit`);

    // The non-ManCom N+1 must not see it in their approval queue and must not approve it.
    const n1 = await loginAs(nplus1);
    const n1Queue = await n1.get("/api/requests?forApproval=true");
    expect(n1Queue.body.map((r: { id: string }) => r.id)).not.toContain(id);
    expect((await n1.post(`/api/requests/${id}/approve`)).status).toBe(403);

    // A ManCom member can.
    const mc = await loginAs(mancom);
    expect((await mc.post(`/api/requests/${id}/approve`)).status).toBe(200);
  });

  it("FR-004: reason G requires work-attendance clearance before submit, then a separate approval", async () => {
    const nplus1 = await makeManager({ email: "nm2@x.com" });
    const mancom = await makeManCom({ email: "mc2@x.com" });
    const e = await makeEmployee({ email: "g@x.com", managerId: nplus1.id });

    const emp = await loginAs(e);
    const draft = await emp.post("/api/requests").send(baseDraft("G_EMERGENCY_WORK"));
    const id = draft.body.id;

    // Gate 1 not passed → submit blocked
    expect((await emp.post(`/api/requests/${id}/submit`)).status).toBe(422);

    // Non-ManCom cannot clear work attendance
    const n1 = await loginAs(nplus1);
    expect((await n1.post(`/api/requests/${id}/clear-work-attendance`)).status).toBe(403);

    // ManCom clears it — writes an AuditEvent, sets the actor
    const mc = await loginAs(mancom);
    const clear = await mc.post(`/api/requests/${id}/clear-work-attendance`);
    expect(clear.status).toBe(200);
    expect(clear.body.workAttendanceClearedById).toBe(mancom.id);
    const clearedEvents = await prisma.auditEvent.findMany({
      where: { requestId: id, action: "WORK_ATTENDANCE_CLEARED" },
    });
    expect(clearedEvents).toHaveLength(1);

    // Now submit succeeds, then approval is a distinct second action
    expect((await emp.post(`/api/requests/${id}/submit`)).status).toBe(200);
    expect((await mc.post(`/api/requests/${id}/approve`)).status).toBe(200);
  });
});
