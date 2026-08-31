import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireCurrentUser, getCurrentEmployee } from "../lib/currentUser";
import { applyRequestTransition, recordEntityAudit, type Tx } from "../lib/audit";
import { writeIntents } from "../lib/notifications";
import { assertHR } from "../lib/authorize";
import { wrap } from "../lib/httpErrors";
import { asRequestStatus } from "../lib/enums";

export const personalUseRouter = Router();
personalUseRouter.use(requireCurrentUser);

async function requireHrActor(req: Parameters<typeof getCurrentEmployee>[0]) {
  const me = await getCurrentEmployee(req);
  if (!me) throw new Error("not authenticated");
  assertHR(me);
  return me;
}

// HR flags a request during monthly monitoring (spec section 5, step 3).
personalUseRouter.post(
  "/requests/:id/flag-for-review",
  wrap(async (req, res) => {
    await requireHrActor(req);
    const request = await prisma.taxiBookingRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: "Request not found" });

    const updated = await prisma.$transaction(async (tx: Tx) =>
      applyRequestTransition({
        tx,
        requestId: request.id,
        from: asRequestStatus(request.status),
        to: "FLAGGED_FOR_REVIEW",
        actorId: req.currentEmployeeId!,
        action: "FLAG_FOR_REVIEW",
      }),
    );
    res.json(updated);
  }),
);

personalUseRouter.post(
  "/requests/:id/clear-review",
  wrap(async (req, res) => {
    await requireHrActor(req);
    const request = await prisma.taxiBookingRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: "Request not found" });

    const updated = await prisma.$transaction(async (tx: Tx) =>
      applyRequestTransition({
        tx,
        requestId: request.id,
        from: asRequestStatus(request.status),
        to: "CLEARED",
        actorId: req.currentEmployeeId!,
        action: "CLEAR_REVIEW",
      }),
    );
    res.json(updated);
  }),
);

const confirmSchema = z.object({
  amount: z.number().positive(),
  recoveryMethod: z.enum(["CASHIER_PAYMENT", "SALARY_DEDUCTION"]),
  employeeConsentRef: z.string().optional(),
});

// Confirms personal use and raises the recoverable charge (spec sections 4 & 5).
// Salary deduction requires documented employee consent per policy section 4.
personalUseRouter.post(
  "/requests/:id/confirm-personal-use",
  wrap(async (req, res) => {
    await requireHrActor(req);
    const parsed = confirmSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    if (parsed.data.recoveryMethod === "SALARY_DEDUCTION" && !parsed.data.employeeConsentRef) {
      return res.status(422).json({ error: "Salary deduction requires recorded employee consent" });
    }

    const request = await prisma.taxiBookingRequest.findUnique({
      where: { id: req.params.id },
      include: { employee: true },
    });
    if (!request) return res.status(404).json({ error: "Request not found" });

    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);
    const priorChargeCount = await prisma.personalUseCharge.count({
      where: { employeeId: request.employeeId, createdAt: { gte: twelveMonthsAgo } },
    });
    const disciplinaryFlag = priorChargeCount >= 1; // repeat abuse (policy section 4 / FR-011)

    const result = await prisma.$transaction(async (tx: Tx) => {
      const charge = await tx.personalUseCharge.create({
        data: {
          requestId: request.id,
          employeeId: request.employeeId,
          amount: parsed.data.amount,
          recoveryMethod: parsed.data.recoveryMethod,
          employeeConsentRef: parsed.data.employeeConsentRef,
          disciplinaryFlag,
        },
      });
      const updatedRequest = await applyRequestTransition({
        tx,
        requestId: request.id,
        from: asRequestStatus(request.status),
        to: "PERSONAL_USE_CONFIRMED",
        actorId: req.currentEmployeeId!,
        action: "CONFIRM_PERSONAL_USE",
        note: disciplinaryFlag ? "Repeat personal-use abuse — disciplinary flag raised" : undefined,
        extraData: { personalUseFlag: true },
      });
      await recordEntityAudit({
        tx,
        entityType: "PERSONAL_USE_CHARGE",
        entityId: charge.id,
        actorId: req.currentEmployeeId!,
        action: "CHARGE_CONFIRMED",
        note: `${parsed.data.recoveryMethod} · ${parsed.data.amount}`,
      });
      await writeIntents(tx, "PERSONAL_USE_CHARGE_RAISED", {
        request: { ...updatedRequest, employee: request.employee },
      });
      return { charge, request: updatedRequest };
    });

    res.status(201).json(result);
  }),
);

personalUseRouter.get(
  "/personal-use-charges",
  wrap(async (req, res) => {
    const { employeeId, status } = req.query;
    const where: Record<string, unknown> = {};
    if (typeof employeeId === "string") where.employeeId = employeeId;
    if (typeof status === "string") where.status = status;

    const charges = await prisma.personalUseCharge.findMany({
      where,
      include: { employee: true, request: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(charges);
  }),
);

personalUseRouter.patch(
  "/personal-use-charges/:id/recover",
  wrap(async (req, res) => {
    await requireHrActor(req);
    const existing = await prisma.personalUseCharge.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Charge not found" });

    const charge = await prisma.$transaction(async (tx: Tx) => {
      const c = await tx.personalUseCharge.update({
        where: { id: req.params.id },
        data: { status: "RECOVERED" },
      });
      await recordEntityAudit({
        tx,
        entityType: "PERSONAL_USE_CHARGE",
        entityId: c.id,
        actorId: req.currentEmployeeId!,
        action: "CHARGE_RECOVERED",
      });
      return c;
    });
    res.json(charge);
  }),
);
