import { describe, expect, it } from "vitest";
import { normalisePlace, placesMatch } from "../../src/lib/matching";

describe("normalisePlace (R8)", () => {
  it("lowercases, collapses whitespace, and turns punctuation into spaces", () => {
    expect(normalisePlace("  Head Office,  Port Louis. ")).toBe("head office port louis");
    expect(normalisePlace("Quatre-Bornes")).toBe("quatre bornes");
  });

  it("resolves curated aliases", () => {
    expect(normalisePlace("HQ")).toBe("head office port louis");
    expect(normalisePlace("SSR Airport")).toBe("airport");
  });
});

describe("placesMatch", () => {
  it("matches spelling / case / punctuation variants", () => {
    expect(placesMatch("Head Office, Port Louis", "head office port louis")).toBe(true);
    expect(placesMatch("HQ", "Head Office Port Louis")).toBe(true);
    expect(placesMatch("Quatre Bornes", "Quatre-Bornes")).toBe(true);
  });

  it("does not match genuinely different places", () => {
    expect(placesMatch("Curepipe", "Rose Hill")).toBe(false);
  });
});
