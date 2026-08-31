import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { NotPermittedError } from "./authorize";
import { RuleViolation } from "./bookingRules";
import { InvalidTransitionError } from "./audit";

/**
 * Central error mapping so route handlers can simply `throw`:
 *   ZodError               -> 400
 *   NotPermittedError      -> 403  (constitution: no state change, no audit row)
 *   InvalidTransitionError -> 409
 *   RuleViolation          -> 422
 * Anything else            -> 500
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.flatten() });
  }
  if (err instanceof NotPermittedError) {
    return res.status(403).json({ error: "not permitted" });
  }
  if (err instanceof InvalidTransitionError) {
    return res.status(409).json({ error: err.message });
  }
  if (err instanceof RuleViolation) {
    return res.status(422).json({ error: err.message });
  }
  console.error(err);
  return res.status(500).json({ error: "Internal server error" });
}

/** Wrap an async route handler so thrown errors reach `errorHandler`. */
export function wrap<T extends (req: Request, res: Response, next: NextFunction) => Promise<unknown>>(
  handler: T,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}
