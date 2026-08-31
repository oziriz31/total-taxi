import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach } from "vitest";

// Load .env.test into the worker BEFORE importing the Prisma client so
// DATABASE_URL points at the test database.
const envPath = path.resolve(process.cwd(), ".env.test");
if (existsSync(envPath)) process.loadEnvFile(envPath);

// eslint-disable-next-line import/first
import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

// Order matters: children before parents (CASCADE covers FKs, but explicit is clearer).
const TABLES = [
  "NotificationIntent",
  "AuditEvent",
  "PersonalUseCharge",
  "TaxiVendorInvoiceLine",
  "TaxiVendorInvoiceBatch",
  "TaxiBookingRequest",
  "Session",
  "AuthAccount",
  "Employee",
];

export async function truncateAll() {
  const list = TABLES.map((t) => `"${t}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE;`);
}

beforeEach(async () => {
  await truncateAll();
});

afterAll(async () => {
  await prisma.$disconnect();
});
