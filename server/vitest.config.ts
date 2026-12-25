import { defineConfig } from "vitest/config";

// Project definitions live in vitest.workspace.ts. This file only carries
// run-wide settings such as coverage.
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/index.ts", "src/**/*.d.ts"],
    },
  },
});
