import { NextFunction, Request, Response } from "express";
import { prisma } from "./prisma";
import { readSessionCookie, readValidSession, touchSession } from "../auth/session";

// Resolved from the ttx_session cookie (see src/auth/). The old X-Employee-Id
// header path is gone (FR-015).
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      currentEmployeeId?: string;
    }
  }
}

export async function requireCurrentUser(req: Request, res: Response, next: NextFunction) {
  const id = readSessionCookie(req);
  const session = id ? await readValidSession(id) : null;
  if (!session) {
    return res.status(401).json({ error: "not authenticated" });
  }
  await touchSession(session.id);
  req.currentEmployeeId = session.employeeId;
  next();
}

/** Load the full current employee (routes often need the role flags). */
export async function getCurrentEmployee(req: Request) {
  if (!req.currentEmployeeId) return null;
  return prisma.employee.findUnique({ where: { id: req.currentEmployeeId } });
}
