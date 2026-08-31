import { describe, expect, it } from "vitest";
import { prisma } from "../setup";
import { loginAs } from "../fixtures/agent";
import { makeEmployee, makeManager } from "../fixtures/seed";

// User Story 1 happy path: draft → submit → approve → book → complete, with one
// AuditEvent per transition and the right NotificationIntents.
describe("US1 — employee books and tracks a taxi", () => {
  it("walks the full lifecycle and records the audit trail", async () => {
    const manager = await makeManager({ email: "mgr1@x.com" });
    const employee = await makeEmployee({ email: "emp1@x.com", managerId: manager.id });

    const emp = await loginAs(employee);
    const mgr = await loginAs(manager);

    // Draft
    const draft = await emp.post("/api/requests").send({
      reasonCode: "A_OVERTIME",
      declarationConfirmed: true,
      journeyFrom: "Head Office, Port Louis",
      journeyTo: "Quatre Bornes",
      travelDate: "2026-09-02",
      pickupTime: "2026-09-02T19:00:00Z",
      eligibilityDeclarations: { authorisedOvertimeHours: 3, finishesAfter1630: true },
    });
    expect(draft.status).toBe(201);
    const id = draft.body.id;

    // Submit
    const submit = await emp.post(`/api/requests/${id}/submit`);
    expect(submit.status).toBe(200);
    expect(submit.body.request.status).toBe("PENDING_APPROVAL");
    expect(submit.body.eligibilityShortfalls).toEqual([]);

    // Approve as the N+1
    const approve = await mgr.post(`/api/requests/${id}/approve`).send({ note: "ok" });
    expect(approve.status).toBe(200);
    expect(approve.body.status).toBe("APPROVED");

    // Book + complete
    const book = await emp.post(`/api/requests/${id}/book`).send({ taxiContactNumber: "+230 5123 4567" });
    expect(book.status).toBe(200);
    expect(book.body.status).toBe("BOOKED");

    const complete = await emp.post(`/api/requests/${id}/complete`).send({});
    expect(complete.status).toBe(200);
    expect(complete.body.status).toBe("COMPLETED");

    // Audit trail: one row per transition
    const detail = await emp.get(`/api/requests/${id}`);
    const actions = detail.body.auditEvents.map((e: { action: string }) => e.action);
    expect(actions).toEqual(["SUBMIT", "APPROVE", "BOOK", "COMPLETE"]);

    // Notification intents
    const intents = await prisma.notificationIntent.findMany({ where: { requestId: id } });
    const events = intents.map((i) => i.event).sort();
    expect(events).toEqual(["REQUEST_APPROVED", "REQUEST_SUBMITTED"]);
  });
});
