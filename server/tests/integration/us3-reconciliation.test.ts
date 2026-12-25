import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "../setup";
import { loginAs } from "../fixtures/agent";
import { makeEmployee, makeHR, makeManager, makeRequest } from "../fixtures/seed";

const REALISTIC_CSV = path.join(__dirname, "../fixtures/sample-invoice-realistic.csv");

// Canonical routes the realistic fixture's 20 matchable lines normalise to.
const ROUTES: Array<[string, string, string[]]> = [
  ["Head Office, Port Louis", "Quatre Bornes", ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04"]],
  ["Head Office, Port Louis", "Curepipe", ["2026-09-05", "2026-09-06", "2026-09-07", "2026-09-08"]],
  ["Airport", "Head Office, Port Louis", ["2026-09-09", "2026-09-10", "2026-09-11", "2026-09-12"]],
  ["Ebene", "Rose Hill", ["2026-09-13", "2026-09-14", "2026-09-15", "2026-09-16"]],
  ["Bagatelle", "Vacoas", ["2026-09-17", "2026-09-18", "2026-09-19", "2026-09-20"]],
];

describe("US3 — HR reconciliation & personal-use recovery", () => {
  it("FR-009 + SC-004: normalised auto-match reaches ≥90% on a realistic batch", async () => {
    const hr = await makeHR({ email: "hr3@x.com" });
    const mgr = await makeManager({ email: "m9@x.com" });
    const emp = await makeEmployee({ email: "trav@x.com", managerId: mgr.id });

    for (const [from, to, dates] of ROUTES) {
      for (const d of dates) {
        await makeRequest(emp, {
          status: "COMPLETED",
          journeyFrom: from,
          journeyTo: to,
          travelDate: new Date(`${d}T00:00:00.000Z`),
        });
      }
    }

    const agent = await loginAs(hr);
    const batch = (await agent.post("/api/invoices/batches").send({ month: "2026-09" })).body;
    await agent
      .post(`/api/invoices/batches/${batch.id}/lines`)
      .attach("file", fs.readFileSync(REALISTIC_CSV), "sample-invoice-realistic.csv");

    const match = await agent.post(`/api/invoices/batches/${batch.id}/match`);
    expect(match.status).toBe(200);
    expect(match.body.totalLines).toBe(22);
    expect(match.body.matched / match.body.totalLines).toBeGreaterThanOrEqual(0.9);

    // matched lines each carry an append-only AuditEvent
    const lineAudits = await prisma.auditEvent.count({
      where: { entityType: "INVOICE_LINE", action: "LINE_MATCHED" },
    });
    expect(lineAudits).toBe(match.body.matched);

    // unmatched → HR notification intents
    const intents = await prisma.notificationIntent.count({ where: { event: "INVOICE_LINES_UNMATCHED" } });
    expect(intents).toBeGreaterThan(0);
  });

  it("FR-010 + FR-011: confirm personal use, consent gate, repeat → disciplinary flag", async () => {
    const hr = await makeHR({ email: "hr4@x.com" });
    const mgr = await makeManager({ email: "m10@x.com" });
    const emp = await makeEmployee({ email: "abuser@x.com", managerId: mgr.id });
    const agent = await loginAs(hr);

    const r1 = await makeRequest(emp, { status: "COMPLETED" });
    await agent.post(`/api/requests/${r1.id}/flag-for-review`);

    // salary deduction without consent → 422
    const noConsent = await agent
      .post(`/api/requests/${r1.id}/confirm-personal-use`)
      .send({ amount: 450, recoveryMethod: "SALARY_DEDUCTION" });
    expect(noConsent.status).toBe(422);

    const ok = await agent
      .post(`/api/requests/${r1.id}/confirm-personal-use`)
      .send({ amount: 450, recoveryMethod: "SALARY_DEDUCTION", employeeConsentRef: "HR-2026-09-001" });
    expect(ok.status).toBe(201);
    expect(ok.body.charge.disciplinaryFlag).toBe(false);
    expect(ok.body.request.status).toBe("PERSONAL_USE_CONFIRMED");

    // intents to requester + N+1
    const events = await prisma.notificationIntent.findMany({ where: { event: "PERSONAL_USE_CHARGE_RAISED" } });
    expect(events.map((e) => e.recipientId).sort()).toEqual([emp.id, mgr.id].sort());

    // second charge within 12 months → disciplinary flag
    const r2 = await makeRequest(emp, { status: "COMPLETED" });
    await agent.post(`/api/requests/${r2.id}/flag-for-review`);
    const second = await agent
      .post(`/api/requests/${r2.id}/confirm-personal-use`)
      .send({ amount: 500, recoveryMethod: "CASHIER_PAYMENT" });
    expect(second.body.charge.disciplinaryFlag).toBe(true);
  });

  it("FR-016 + FR-007: non-HR is refused every mutation; HR actions each write one AuditEvent", async () => {
    const hr = await makeHR({ email: "hr5@x.com" });
    const plain = await makeEmployee({ email: "plain@x.com" });

    const hrAgent = await loginAs(hr);
    const plainAgent = await loginAs(plain);

    expect((await plainAgent.post("/api/invoices/batches").send({ month: "2026-10" })).status).toBe(403);
    expect(await prisma.taxiVendorInvoiceBatch.count()).toBe(0);

    const batch = (await hrAgent.post("/api/invoices/batches").send({ month: "2026-10" })).body;
    await hrAgent.post(`/api/invoices/batches/${batch.id}/validate`);
    await hrAgent.post(`/api/invoices/batches/${batch.id}/escalate`);

    const actions = (
      await prisma.auditEvent.findMany({ where: { entityType: "INVOICE_BATCH", entityId: batch.id } })
    )
      .map((e) => e.action)
      .sort();
    expect(actions).toEqual(["BATCH_ESCALATED", "BATCH_VALIDATED"]);
  });
});
