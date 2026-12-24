import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    // Server and domain tests run in Node. Component tests opt into a
    // simulated browser with a `// @vitest-environment jsdom` comment.
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // Each integration test file starts its own in-memory Postgres, from one migrated copy made once for the run.
    globalSetup: ["./vitest.global-setup.ts"],
    // And lives on the same day in every run.
    setupFiles: ["./vitest.setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
