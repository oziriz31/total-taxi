import argon2 from "argon2";
import { prisma } from "../lib/prisma";
import type { AuthProvider } from "./AuthProvider";

// A dummy hash to verify against when no account is found, so a missing account
// and a wrong password take about the same time (no user enumeration by timing).
const DUMMY_HASH =
  "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$3s8dQb8m0m4o4M3q0m4o4M3q0m4o4M3q0m4o4M3q0m4";

export const localStrategy: AuthProvider = {
  async verifyCredentials(email, password) {
    const account = await prisma.authAccount.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (!account || account.disabledAt) {
      // Spend roughly the same time as a real verify.
      await argon2.verify(DUMMY_HASH, password).catch(() => false);
      return null;
    }

    let ok = false;
    try {
      ok = await argon2.verify(account.passwordHash, password);
    } catch {
      ok = false;
    }
    return ok ? { employeeId: account.employeeId } : null;
  },
};
