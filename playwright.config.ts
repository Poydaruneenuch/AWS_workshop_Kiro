import { defineConfig, devices } from "@playwright/test";

/**
 * Root Playwright configuration for E2E smoke suites.
 *
 * Covers both the web shell (apps/web/test/e2e) and API e2e flows
 * (apps/api/test/e2e). Test files use the `*.e2e.ts` suffix.
 *
 * Critical paths (see testing-strategy.md):
 *   /health, OIDC-mock login → /auth/me, RBAC denial path, axe a11y smoke.
 */
export default defineConfig({
  testDir: ".",
  testMatch: ["apps/web/test/e2e/**/*.e2e.ts", "apps/api/test/e2e/**/*.e2e.ts"],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
