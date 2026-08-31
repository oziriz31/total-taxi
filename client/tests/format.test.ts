import { describe, expect, it } from "vitest";
import { formatDate, formatMoney } from "../src/lib/format";

describe("formatMoney", () => {
  it("renders Mauritian rupees with thousands grouping and 2 decimals", () => {
    expect(formatMoney(1234)).toBe("Rs 1,234.00");
    expect(formatMoney(0)).toBe("Rs 0.00");
    expect(formatMoney(null)).toBe("Rs 0.00");
  });
});

describe("formatDate", () => {
  it("renders DD/MM/YYYY", () => {
    expect(formatDate("2026-06-16T00:00:00Z")).toBe("16/06/2026");
  });
  it("handles empty / invalid input", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("not-a-date")).toBe("—");
  });
});
