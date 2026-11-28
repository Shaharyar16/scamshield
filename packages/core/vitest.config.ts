import { defineConfig } from "vitest/config";

// globals: the test file registers cases through a global `it` so it also runs under plain Node.
export default defineConfig({
  test: { globals: true, include: ["test/**/*.test.ts"] },
});
