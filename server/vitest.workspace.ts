import { defineWorkspace } from "vitest/config";

// Two projects:
//   unit        — pure functions, no database, always runnable
//   integration — drives the Express app against the Postgres test DB
//                 (needs `docker compose up -d db` + .env.test)
export default defineWorkspace([
  {
    test: {
      name: "unit",
      environment: "node",
      globals: true,
      include: ["tests/unit/**/*.test.ts"],
    },
  },
  {
    test: {
      name: "integration",
      environment: "node",
      globals: true,
      include: ["tests/integration/**/*.test.ts"],
      setupFiles: ["tests/setup.ts"],
      globalSetup: ["tests/global-setup.ts"],
      fileParallelism: false,
      hookTimeout: 30_000,
    },
  },
]);
