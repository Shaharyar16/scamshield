// End-to-end tests for the web demo path (PLAN Phase 6b). Run: `pnpm e2e` (starts or reuses `pnpm dev:web`).
// Cloud AI calls are always stubbed inside the tests (no real Gemini quota is ever spent); Firestore reads are real.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "e2e/.results",
  use: {
    baseURL: "http://localhost:5173",
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "pnpm dev:web",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      // Production build for e2e/prod-csp.spec.ts (the production CSP is injected there). Builds fresh each run
      // unless a preview is already listening on 4173.
      command: "pnpm --filter @scamshield/web exec vite build && pnpm --filter @scamshield/web exec vite preview --port 4173 --strictPort",
      url: "http://localhost:4173",
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
});
