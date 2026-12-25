import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

// Runs once before the whole test run (vitest `globalSetup`). Applies the
// PostgreSQL schema to the test database named in .env.test.
export default function setup() {
  const envPath = path.resolve(process.cwd(), ".env.test");
  if (existsSync(envPath)) process.loadEnvFile(envPath);

  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: process.env,
  });
}
