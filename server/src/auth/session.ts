import crypto from "node:crypto";
import type { Request, Response } from "express";
import { prisma } from "../lib/prisma";

export const SESSION_COOKIE = "ttx_session";
export const IDLE_MS = 8 * 60 * 60 * 1000; // 8 hours
export const ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface SessionLike {
  revokedAt: Date | null;
  expiresAt: Date;
  lastSeenAt: Date;
}

/** Pure validity rule — unit tested. */
export function isSessionValid(s: SessionLike, now: Date = new Date()): boolean {
  if (s.revokedAt) return false;
  if (s.expiresAt.getTime() <= now.getTime()) return false;
  if (s.lastSeenAt.getTime() <= now.getTime() - IDLE_MS) return false;
  return true;
}

export async function createSession(employeeId: string) {
  const id = crypto.randomBytes(32).toString("base64url");
  const now = new Date();
  return prisma.session.create({
    data: {
      id,
      employeeId,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + ABSOLUTE_MS),
    },
  });
}

export async function readValidSession(id: string) {
  const s = await prisma.session.findUnique({ where: { id } });
  if (!s || !isSessionValid(s)) return null;
  return s;
}

export async function touchSession(id: string) {
  try {
    await prisma.session.update({ where: { id }, data: { lastSeenAt: new Date() } });
  } catch {
    /* session vanished between read and touch — ignore */
  }
}

export async function revokeSession(id: string) {
  await prisma.session.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function setSessionCookie(res: Response, id: string) {
  res.cookie(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: ABSOLUTE_MS,
    path: "/",
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

export function readSessionCookie(req: Request): string | undefined {
  return (req as Request & { cookies?: Record<string, string> }).cookies?.[SESSION_COOKIE];
}
