import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so unit tests don't load the CRXJS plugin.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], environment: "node" },
});
