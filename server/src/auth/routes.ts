import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { deriveRoles } from "../lib/authorize";
import { wrap } from "../lib/httpErrors";
import { getAuthProvider } from "./AuthProvider";
import {
  clearSessionCookie,
  createSession,
  readSessionCookie,
  readValidSession,
  revokeSession,
  setSessionCookie,
  touchSession,
} from "./session";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Simple in-memory throttle: 10 failed attempts per email per 15 minutes.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const failures = new Map<string, { count: number; firstAt: number }>();

function isThrottled(email: string): boolean {
  const rec = failures.get(email);
  if (!rec) return false;
  if (Date.now() - rec.firstAt > WINDOW_MS) {
    failures.delete(email);
    return false;
  }
  return rec.count >= MAX_FAILURES;
}

function recordFailure(email: string) {
  const rec = failures.get(email);
  if (!rec || Date.now() - rec.firstAt > WINDOW_MS) {
    failures.set(email, { count: 1, firstAt: Date.now() });
  } else {
    rec.count += 1;
  }
}

authRouter.post(
  "/login",
  wrap(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const email = parsed.data.email.trim().toLowerCase();
    if (isThrottled(email)) {
      return res.status(429).json({ error: "too many attempts, try later" });
    }

    const result = await getAuthProvider().verifyCredentials(email, parsed.data.password);
    if (!result) {
      recordFailure(email);
      return res.status(401).json({ error: "invalid credentials" });
    }
    failures.delete(email);

    const session = await createSession(result.employeeId);
    setSessionCookie(res, session.id);

    const employee = await prisma.employee.findUnique({ where: { id: result.employeeId } });
    if (!employee) return res.status(401).json({ error: "invalid credentials" });
    return res.json({ employee, roles: await deriveRoles(employee) });
  }),
);

authRouter.post(
  "/logout",
  wrap(async (req, res) => {
    const id = readSessionCookie(req);
    if (id) await revokeSession(id);
    clearSessionCookie(res);
    return res.status(204).end();
  }),
);

authRouter.get(
  "/me",
  wrap(async (req, res) => {
    const id = readSessionCookie(req);
    const session = id ? await readValidSession(id) : null;
    if (!session) return res.status(401).json({ error: "not authenticated" });

    await touchSession(session.id);
    const employee = await prisma.employee.findUnique({ where: { id: session.employeeId } });
    if (!employee) return res.status(401).json({ error: "not authenticated" });
    return res.json({ employee, roles: await deriveRoles(employee) });
  }),
);
