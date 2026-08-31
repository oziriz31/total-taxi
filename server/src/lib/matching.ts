import { prisma } from "./prisma";
import { recordEntityAudit, type Tx } from "./audit";
import { PLACE_ALIASES } from "./placeAliases";

/**
 * Normalise a place string for comparison (research.md R8): lowercase,
 * punctuation → space, collapse whitespace, then apply the curated alias map.
 */
export function normalisePlace(s: string): string {
  const base = s
    .toLowerCase()
    .replace(/[.,;:'"()\-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return PLACE_ALIASES[base] ?? base;
}

export function placesMatch(a: string, b: string): boolean {
  return normalisePlace(a) === normalisePlace(b);
}

/**
 * Spec section 5, step 2 (FR-009) — auto-match invoice lines to booking
 * requests by same calendar day + normalised route. Only auto-matches when
 * exactly one candidate is found; ambiguous or absent matches are left for HR
 * to resolve manually. Each match is written with an append-only AuditEvent in
 * the same transaction (constitution III).
 */
export async function autoMatchBatch(batchId: string, actorId: string) {
  const lines = await prisma.taxiVendorInvoiceLine.findMany({
    where: { batchId, matchStatus: "UNMATCHED" },
  });

  let matched = 0;
  for (const line of lines) {
    const dayStart = new Date(line.date);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(line.date);
    dayEnd.setHours(23, 59, 59, 999);

    const candidates = await prisma.taxiBookingRequest.findMany({
      where: {
        status: { in: ["BOOKED", "COMPLETED"] },
        travelDate: { gte: dayStart, lte: dayEnd },
        invoiceLines: { none: {} },
      },
    });

    const routeMatches = candidates.filter(
      (c) => placesMatch(c.journeyFrom, line.fromLocation) && placesMatch(c.journeyTo, line.toLocation),
    );

    if (routeMatches.length === 1) {
      await prisma.$transaction(async (tx: Tx) => {
        await tx.taxiVendorInvoiceLine.update({
          where: { id: line.id },
          data: { matchedRequestId: routeMatches[0].id, matchStatus: "MATCHED" },
        });
        await recordEntityAudit({
          tx,
          entityType: "INVOICE_LINE",
          entityId: line.id,
          actorId,
          action: "LINE_MATCHED",
          note: "auto-match",
        });
      });
      matched++;
    }
  }

  return { totalLines: lines.length, matched, unmatched: lines.length - matched };
}
