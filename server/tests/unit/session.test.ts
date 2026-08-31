import { describe, expect, it } from "vitest";
import { IDLE_MS, isSessionValid } from "../../src/auth/session";

const now = new Date("2026-09-01T12:00:00.000Z");

function session(overrides: Partial<Parameters<typeof isSessionValid>[0]> = {}) {
  return {
    revokedAt: null,
    expiresAt: new Date(now.getTime() + 60_000),
    lastSeenAt: new Date(now.getTime() - 60_000),
    ...overrides,
  };
}

describe("isSessionValid", () => {
  it("accepts a fresh, unrevoked, unexpired session", () => {
    expect(isSessionValid(session(), now)).toBe(true);
  });

  it("rejects a revoked session", () => {
    expect(isSessionValid(session({ revokedAt: new Date(now.getTime() - 1000) }), now)).toBe(false);
  });

  it("rejects a session past its absolute expiry", () => {
    expect(isSessionValid(session({ expiresAt: new Date(now.getTime() - 1) }), now)).toBe(false);
  });

  it("rejects a session idle longer than the idle window", () => {
    expect(
      isSessionValid(session({ lastSeenAt: new Date(now.getTime() - IDLE_MS - 1) }), now),
    ).toBe(false);
  });

  it("accepts a session seen exactly within the idle window", () => {
    expect(
      isSessionValid(session({ lastSeenAt: new Date(now.getTime() - IDLE_MS + 1000) }), now),
    ).toBe(true);
  });
});
