import { Router } from "express";
import multer from "multer";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireCurrentUser, getCurrentEmployee } from "../lib/currentUser";
import { autoMatchBatch } from "../lib/matching";
import { recordEntityAudit, type Tx } from "../lib/audit";
import { writeIntents } from "../lib/notifications";
import { assertHR } from "../lib/authorize";
import { wrap } from "../lib/httpErrors";

export const invoicesRouter = Router();
invoicesRouter.use(requireCurrentUser);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

async function requireHrActor(req: Parameters<typeof getCurrentEmployee>[0]) {
  const me = await getCurrentEmployee(req);
  if (!me) throw new Error("not authenticated");
  assertHR(me);
  return me;
}

// Spec section 5, step 1: ingest the monthly vendor report. CSV columns:
// vendorTripRef,date,from,to,amount,waitingTimeCharge
const csvRowSchema = z.object({
  vendorTripRef: z.string().optional(),
  date: z.coerce.date(),
  from: z.string().min(1),
  to: z.string().min(1),
  amount: z.coerce.number(),
  waitingTimeCharge: z.coerce.number().default(0),
});

invoicesRouter.get(
  "/batches",
  wrap(async (_req, res) => {
    const batches = await prisma.taxiVendorInvoiceBatch.findMany({
      orderBy: { receivedAt: "desc" },
      include: { _count: { select: { lines: true } } },
    });
    res.json(batches);
  }),
);

invoicesRouter.get(
  "/batches/:id",
  wrap(async (req, res) => {
    const batch = await prisma.taxiVendorInvoiceBatch.findUnique({
      where: { id: req.params.id },
      include: { lines: { include: { matchedRequest: { include: { employee: true } } } }, validatedBy: true },
    });
    if (!batch) return res.status(404).json({ error: "Batch not found" });
    res.json(batch);
  }),
);

invoicesRouter.post(
  "/batches",
  wrap(async (req, res) => {
    await requireHrActor(req);
    const { month } = z.object({ month: z.string().min(1) }).parse(req.body);
    const batch = await prisma.taxiVendorInvoiceBatch.create({ data: { month } });
    res.status(201).json(batch);
  }),
);

// Import lines either as an uploaded CSV file or a JSON array in the body.
invoicesRouter.post(
  "/batches/:id/lines",
  upload.single("file"),
  wrap(async (req, res) => {
    await requireHrActor(req);
    const batch = await prisma.taxiVendorInvoiceBatch.findUnique({ where: { id: req.params.id } });
    if (!batch) return res.status(404).json({ error: "Batch not found" });

    let rawRows: unknown[];
    if (req.file) {
      rawRows = parse(req.file.buffer.toString("utf-8"), { columns: true, skip_empty_lines: true, trim: true });
    } else if (Array.isArray((req.body as { lines?: unknown[] })?.lines)) {
      rawRows = (req.body as { lines: unknown[] }).lines;
    } else {
      return res.status(400).json({ error: "Provide a CSV file upload or a JSON `lines` array" });
    }

    const rows = rawRows.map((r) => csvRowSchema.parse(r));

    const created = await prisma.$transaction(
      rows.map((r) =>
        prisma.taxiVendorInvoiceLine.create({
          data: {
            batchId: batch.id,
            vendorTripRef: r.vendorTripRef,
            date: r.date,
            fromLocation: r.from,
            toLocation: r.to,
            amount: r.amount,
            waitingTimeCharge: r.waitingTimeCharge,
          },
        }),
      ),
    );

    const totals = await prisma.taxiVendorInvoiceLine.aggregate({
      where: { batchId: batch.id },
      _sum: { amount: true, waitingTimeCharge: true },
    });
    await prisma.taxiVendorInvoiceBatch.update({
      where: { id: batch.id },
      data: { totalAmount: (totals._sum.amount ?? 0) + (totals._sum.waitingTimeCharge ?? 0) },
    });

    res.status(201).json({ imported: created.length });
  }),
);

invoicesRouter.post(
  "/batches/:id/match",
  wrap(async (req, res) => {
    const actor = await requireHrActor(req);
    const batch = await prisma.taxiVendorInvoiceBatch.findUnique({ where: { id: req.params.id } });
    if (!batch) return res.status(404).json({ error: "Batch not found" });

    const result = await autoMatchBatch(batch.id, actor.id);

    if (result.unmatched > 0) {
      await prisma.$transaction((tx: Tx) => writeIntents(tx, "INVOICE_LINES_UNMATCHED", { batchId: batch.id }));
    }
    res.json(result);
  }),
);

const manualMatchSchema = z.object({ requestId: z.string().min(1) });

invoicesRouter.post(
  "/lines/:id/match",
  wrap(async (req, res) => {
    const actor = await requireHrActor(req);
    const { requestId } = manualMatchSchema.parse(req.body);

    const existing = await prisma.taxiVendorInvoiceLine.count({ where: { matchedRequestId: requestId } });
    if (existing > 0) return res.status(409).json({ error: "That request is already matched to a line" });

    const line = await prisma.$transaction(async (tx: Tx) => {
      const l = await tx.taxiVendorInvoiceLine.update({
        where: { id: req.params.id },
        data: { matchedRequestId: requestId, matchStatus: "MATCHED" },
      });
      await recordEntityAudit({
        tx,
        entityType: "INVOICE_LINE",
        entityId: l.id,
        actorId: actor.id,
        action: "LINE_MATCHED",
        note: "manual match",
      });
      return l;
    });
    res.json(line);
  }),
);

const disputeSchema = z.object({ reason: z.string().optional() });

invoicesRouter.post(
  "/lines/:id/dispute",
  wrap(async (req, res) => {
    const actor = await requireHrActor(req);
    const { reason } = disputeSchema.parse(req.body ?? {});

    const line = await prisma.$transaction(async (tx: Tx) => {
      const l = await tx.taxiVendorInvoiceLine.update({
        where: { id: req.params.id },
        data: { matchStatus: "DISPUTED" },
      });
      await recordEntityAudit({
        tx,
        entityType: "INVOICE_LINE",
        entityId: l.id,
        actorId: actor.id,
        action: "LINE_DISPUTED",
        note: reason,
      });
      return l;
    });
    res.json(line);
  }),
);

// HR validates the batch (spec section 5, step 4).
invoicesRouter.post(
  "/batches/:id/validate",
  wrap(async (req, res) => {
    const actor = await requireHrActor(req);
    const batch = await prisma.$transaction(async (tx: Tx) => {
      const b = await tx.taxiVendorInvoiceBatch.update({
        where: { id: req.params.id },
        data: { validatedByHRId: actor.id, validatedAt: new Date() },
      });
      await recordEntityAudit({
        tx,
        entityType: "INVOICE_BATCH",
        entityId: b.id,
        actorId: actor.id,
        action: "BATCH_VALIDATED",
      });
      return b;
    });
    res.json(batch);
  }),
);

// Escalate to ManCom for further scrutiny (spec section 5, step 5).
invoicesRouter.post(
  "/batches/:id/escalate",
  wrap(async (req, res) => {
    const actor = await requireHrActor(req);
    const batch = await prisma.$transaction(async (tx: Tx) => {
      const b = await tx.taxiVendorInvoiceBatch.update({
        where: { id: req.params.id },
        data: { escalatedToManCom: true },
      });
      await recordEntityAudit({
        tx,
        entityType: "INVOICE_BATCH",
        entityId: b.id,
        actorId: actor.id,
        action: "BATCH_ESCALATED",
      });
      return b;
    });
    res.json(batch);
  }),
);
