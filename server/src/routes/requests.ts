import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireCurrentUser, getCurrentEmployee } from "../lib/currentUser";
import { applyRequestTransition, type Tx } from "../lib/audit";
import { writeIntents } from "../lib/notifications";
import { wrap } from "../lib/httpErrors";
import { getReasonMeta, REASON_CODES } from "../lib/reasonCodes";
import {
  assertApproverEligible,
  assertDataVerifiableEligibility,
  assertDeclarationSatisfied,
  computeEligibilityShortfalls,
  findShareWindow,
  isLateBooking,
  RuleViolation,
  sameLocality,
} from "../lib/bookingRules";
import { assertApproverFor, assertHR, assertManCom, assertSelf } from "../lib/authorize";
import { REASON_CODE_VALUES, asReasonCode, asRequestStatus } from "../lib/enums";

export const requestsRouter = Router();
requestsRouter.use(requireCurrentUser);

requestsRouter.get("/reason-codes", (_req, res) => {
  res.json(REASON_CODES);
});

// List requests. Query params:
//   mine=true                         -> requests submitted by the current user
//   forApproval=true                  -> pending requests the current user may approve
//   needsWorkAttendanceClearance=true -> reason-G drafts awaiting ManCom clearance
//   status=PENDING_APPROVAL,...
requestsRouter.get(
  "/",
  wrap(async (req, res) => {
    const { mine, forApproval, needsWorkAttendanceClearance, status } = req.query;
    const me = await getCurrentEmployee(req);
    const where: Record<string, unknown> = {};

    if (mine === "true") {
      where.employeeId = req.currentEmployeeId;
    }
    if (forApproval === "true") {
      where.status = "PENDING_APPROVAL";
      if (me?.isManCom) {
        where.OR = [
          { employee: { managerId: req.currentEmployeeId } },
          { reasonCode: { in: ["G_EMERGENCY_WORK", "H_EXCEPTIONAL_CASE"] } },
        ];
      } else {
        where.employee = { managerId: req.currentEmployeeId };
      }
    }
    if (needsWorkAttendanceClearance === "true") {
      where.status = "DRAFT";
      where.reasonCode = "G_EMERGENCY_WORK";
      where.workAttendanceClearedAt = null;
    }
    if (typeof status === "string") {
      where.status = { in: status.split(",") };
    }

    const requests = await prisma.taxiBookingRequest.findMany({
      where,
      include: { employee: true, approver: true, personalUseCharge: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(requests);
  }),
);

requestsRouter.get(
  "/:id",
  wrap(async (req, res) => {
    const request = await prisma.taxiBookingRequest.findUnique({
      where: { id: req.params.id },
      include: {
        employee: true,
        approver: true,
        personalUseCharge: true,
        auditEvents: { orderBy: { createdAt: "asc" } },
        notificationIntents: true,
      },
    });
    if (!request) return res.status(404).json({ error: "Request not found" });

    // Visible to the requester, its approver, or HR (FR-014).
    const me = await getCurrentEmployee(req);
    const allowed =
      request.employeeId === req.currentEmployeeId ||
      request.approverId === req.currentEmployeeId ||
      request.employee.managerId === req.currentEmployeeId ||
      Boolean(me?.isHR) ||
      Boolean(me?.isManCom && getReasonMeta(asReasonCode(request.reasonCode)).requiresManComApprover);
    if (!allowed) return res.status(403).json({ error: "not permitted" });

    res.json(request);
  }),
);

const createSchema = z.object({
  reasonCode: z.enum(REASON_CODE_VALUES),
  justification: z.string().optional(),
  declarationConfirmed: z.boolean().default(false),
  journeyFrom: z.string().min(1),
  journeyTo: z.string().min(1),
  travelDate: z.coerce.date(),
  pickupTime: z.coerce.date(),
  eligibilityDeclarations: z.record(z.unknown()).optional(),
});

// Create a Draft request (Appendix 1 form).
requestsRouter.post(
  "/",
  wrap(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const employee = await getCurrentEmployee(req);
    if (!employee) return res.status(401).json({ error: "not authenticated" });

    const { eligibilityDeclarations, ...rest } = parsed.data;
    const request = await prisma.taxiBookingRequest.create({
      data: {
        employeeId: employee.id,
        positionSnapshot: employee.position,
        departmentSnapshot: employee.department,
        status: "DRAFT",
        eligibilityDeclarations: (eligibilityDeclarations ?? {}) as Prisma.InputJsonValue,
        ...rest,
      },
    });
    res.status(201).json(request);
  }),
);

const updateSchema = createSchema.partial();

requestsRouter.patch(
  "/:id",
  wrap(async (req, res) => {
    const existing = await prisma.taxiBookingRequest.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Request not found" });
    assertSelf(req.currentEmployeeId!, existing.employeeId);
    if (existing.status !== "DRAFT") return res.status(409).json({ error: "Only draft requests can be edited" });

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const { eligibilityDeclarations, ...rest } = parsed.data;
    const updated = await prisma.taxiBookingRequest.update({
      where: { id: req.params.id },
      data: {
        ...rest,
        ...(eligibilityDeclarations !== undefined
          ? { eligibilityDeclarations: eligibilityDeclarations as Prisma.InputJsonValue }
          : {}),
      },
    });
    res.json(updated);
  }),
);

// Reason G's first gate: ManCom clears the employee to attend work at all,
// distinct from and prior to the booking approval (data-model §state machine).
requestsRouter.post(
  "/:id/clear-work-attendance",
  wrap(async (req, res) => {
    const request = await prisma.taxiBookingRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: "Request not found" });
    if (request.reasonCode !== "G_EMERGENCY_WORK") {
      throw new RuleViolation("Work-attendance clearance only applies to reason G (Emergency Work).");
    }
    const actor = await getCurrentEmployee(req);
    if (!actor) return res.status(401).json({ error: "not authenticated" });
    assertManCom(actor);

    const updated = await prisma.$transaction(async (tx: Tx) =>
      applyRequestTransition({
        tx,
        requestId: request.id,
        from: asRequestStatus(request.status),
        to: asRequestStatus(request.status), // non-transition note
        actorId: actor.id,
        action: "WORK_ATTENDANCE_CLEARED",
        note: "Cleared to attend work",
        extraData: { workAttendanceClearedAt: new Date(), workAttendanceClearedById: actor.id },
      }),
    );
    res.json(updated);
  }),
);

// Submit for approval: Draft -> PendingApproval.
requestsRouter.post(
  "/:id/submit",
  wrap(async (req, res) => {
    const request = await prisma.taxiBookingRequest.findUnique({
      where: { id: req.params.id },
      include: { employee: true },
    });
    if (!request) return res.status(404).json({ error: "Request not found" });
    assertSelf(req.currentEmployeeId!, request.employeeId);
    if (request.status !== "DRAFT") return res.status(409).json({ error: "Request is not in Draft" });

    const reasonCode = asReasonCode(request.reasonCode);
    assertDeclarationSatisfied(reasonCode, request.declarationConfirmed);
    assertDataVerifiableEligibility(reasonCode, request.employee);

    const meta = getReasonMeta(reasonCode);
    if (meta.requiresWorkAttendanceClearance && !request.workAttendanceClearedAt) {
      throw new RuleViolation(
        "Reason G requires ManCom clearance to attend work before the taxi booking can be submitted for approval.",
      );
    }
    if (!meta.requiresManComApprover && !request.employee.managerId) {
      throw new RuleViolation(`${request.employee.name} has no N+1 manager on file to approve this request.`);
    }

    const submittedAt = new Date();
    const lateBooking = isLateBooking(reasonCode, request.travelDate, submittedAt);
    const eligibilityShortfalls = computeEligibilityShortfalls(
      reasonCode,
      request.eligibilityDeclarations as Record<string, unknown>,
    );

    // Reason-A mandatory-sharing check (FR-008) — surfaced, never auto-merged.
    let shareCandidates: unknown[] = [];
    if (reasonCode === "A_OVERTIME") {
      const { from, to } = findShareWindow(request.pickupTime);
      const candidates = await prisma.taxiBookingRequest.findMany({
        where: {
          id: { not: request.id },
          reasonCode: "A_OVERTIME",
          status: { in: ["APPROVED", "BOOKED"] },
          pickupTime: { gte: from, lte: to },
        },
        include: { employee: true },
      });
      shareCandidates = candidates.filter((c) => sameLocality(c.journeyTo, request.journeyTo));
    }

    // Resolve the approver id now so the notification intent has a recipient.
    const approverId = meta.requiresManComApprover
      ? (await prisma.employee.findFirst({ where: { isManCom: true }, select: { id: true } }))?.id ?? null
      : request.employee.managerId;

    const updated = await prisma.$transaction(async (tx: Tx) => {
      const r = await applyRequestTransition({
        tx,
        requestId: request.id,
        from: "DRAFT",
        to: "PENDING_APPROVAL",
        actorId: req.currentEmployeeId!,
        action: "SUBMIT",
        note: lateBooking ? "Submitted after the policy deadline for this reason code" : undefined,
        extraData: { submittedAt, lateBooking, eligibilityShortfalls, approverId },
      });
      await writeIntents(tx, "REQUEST_SUBMITTED", { request: { ...r, employee: request.employee } });
      return r;
    });

    res.json({ request: updated, shareCandidates, lateBooking, eligibilityShortfalls });
  }),
);

const approveSchema = z.object({ note: z.string().optional() });

requestsRouter.post(
  "/:id/approve",
  wrap(async (req, res) => {
    const request = await prisma.taxiBookingRequest.findUnique({
      where: { id: req.params.id },
      include: { employee: true },
    });
    if (!request) return res.status(404).json({ error: "Request not found" });
    if (request.status !== "PENDING_APPROVAL") return res.status(409).json({ error: "Request is not pending approval" });

    const approver = await getCurrentEmployee(req);
    if (!approver) return res.status(401).json({ error: "not authenticated" });

    assertApproverFor(approver, { reasonCode: request.reasonCode, employee: request.employee });
    assertApproverEligible(approver, asReasonCode(request.reasonCode), request.employee);
    const { note } = approveSchema.parse(req.body ?? {});

    const updated = await prisma.$transaction(async (tx: Tx) => {
      const r = await applyRequestTransition({
        tx,
        requestId: request.id,
        from: "PENDING_APPROVAL",
        to: "APPROVED",
        actorId: approver.id,
        action: "APPROVE",
        note,
        extraData: { approverId: approver.id, approvedAt: new Date() },
      });
      await writeIntents(tx, "REQUEST_APPROVED", { request: { ...r, employee: request.employee } });
      return r;
    });
    res.json(updated);
  }),
);

const rejectSchema = z.object({ reason: z.string().min(1) });

requestsRouter.post(
  "/:id/reject",
  wrap(async (req, res) => {
    const parsed = rejectSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const request = await prisma.taxiBookingRequest.findUnique({
      where: { id: req.params.id },
      include: { employee: true },
    });
    if (!request) return res.status(404).json({ error: "Request not found" });
    if (request.status !== "PENDING_APPROVAL") return res.status(409).json({ error: "Request is not pending approval" });

    const approver = await getCurrentEmployee(req);
    if (!approver) return res.status(401).json({ error: "not authenticated" });
    assertApproverFor(approver, { reasonCode: request.reasonCode, employee: request.employee });

    const updated = await prisma.$transaction(async (tx: Tx) => {
      const r = await applyRequestTransition({
        tx,
        requestId: request.id,
        from: "PENDING_APPROVAL",
        to: "REJECTED",
        actorId: approver.id,
        action: "REJECT",
        note: parsed.data.reason,
        extraData: { rejectionReason: parsed.data.reason, approverId: approver.id },
      });
      await writeIntents(tx, "REQUEST_REJECTED", { request: { ...r, employee: request.employee } });
      return r;
    });
    res.json(updated);
  }),
);

requestsRouter.post(
  "/:id/cancel",
  wrap(async (req, res) => {
    const request = await prisma.taxiBookingRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: "Request not found" });
    assertSelf(req.currentEmployeeId!, request.employeeId);
    if (!["DRAFT", "PENDING_APPROVAL"].includes(request.status)) {
      return res.status(409).json({ error: "Only draft or pending requests can be cancelled" });
    }

    const updated = await prisma.$transaction(async (tx: Tx) =>
      applyRequestTransition({
        tx,
        requestId: request.id,
        from: asRequestStatus(request.status),
        to: "CANCELLED",
        actorId: req.currentEmployeeId!,
        action: "CANCEL",
      }),
    );
    res.json(updated);
  }),
);

const bookSchema = z.object({ taxiContactNumber: z.string().min(1), sharedGroupId: z.string().optional() });

requestsRouter.post(
  "/:id/book",
  wrap(async (req, res) => {
    const parsed = bookSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const request = await prisma.taxiBookingRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: "Request not found" });

    const me = await getCurrentEmployee(req);
    if (request.employeeId !== req.currentEmployeeId && !me?.isHR) assertHR(me!);
    if (request.status !== "APPROVED") return res.status(409).json({ error: "Request must be Approved before booking" });

    const updated = await prisma.$transaction(async (tx: Tx) =>
      applyRequestTransition({
        tx,
        requestId: request.id,
        from: "APPROVED",
        to: "BOOKED",
        actorId: req.currentEmployeeId!,
        action: "BOOK",
        extraData: {
          taxiContactNumber: parsed.data.taxiContactNumber,
          sharedGroupId: parsed.data.sharedGroupId ?? null,
        },
      }),
    );
    res.json(updated);
  }),
);

const completeSchema = z.object({
  actualPickupAt: z.coerce.date().optional(),
  actualDropoffAt: z.coerce.date().optional(),
});

requestsRouter.post(
  "/:id/complete",
  wrap(async (req, res) => {
    const parsed = completeSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const request = await prisma.taxiBookingRequest.findUnique({ where: { id: req.params.id } });
    if (!request) return res.status(404).json({ error: "Request not found" });

    const me = await getCurrentEmployee(req);
    if (request.employeeId !== req.currentEmployeeId && !me?.isHR) assertHR(me!);
    if (request.status !== "BOOKED") return res.status(409).json({ error: "Request must be Booked before completing" });

    const updated = await prisma.$transaction(async (tx: Tx) =>
      applyRequestTransition({
        tx,
        requestId: request.id,
        from: "BOOKED",
        to: "COMPLETED",
        actorId: req.currentEmployeeId!,
        action: "COMPLETE",
        extraData: {
          actualPickupAt: parsed.data.actualPickupAt ?? new Date(),
          actualDropoffAt: parsed.data.actualDropoffAt ?? null,
        },
      }),
    );
    res.json(updated);
  }),
);
