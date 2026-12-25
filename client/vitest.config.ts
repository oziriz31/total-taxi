import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Ensure the classic-runtime `React` global exists in test files even if a
  // transform falls back to classic JSX.
  esbuild: { jsxInject: `import React from 'react'` },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    css: false,
  },
});
