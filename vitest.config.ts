import { defineConfig } from "vitest/config";

/**
 * Shared Vitest base configuration.
 *
 * Per-package configs may extend this via `mergeConfig`. The root project
 * orchestration (unit / integration / pbt) lives in `vitest.workspace.ts`.
 */
export default defineConfig({
  // Resolve workspace packages to their TypeScript source during tests so the
  // suite runs against current source without a prior package build. The app
  // runtime (node dist/main.js) uses the `default` export condition (compiled
  // dist) instead. See packages/*/package.json "exports".
  resolve: {
    conditions: ["development"],
  },
  test: {
    globals: true,
    environment: "node",
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      reportsDirectory: "./coverage",
      // Overall target ≥ 80% statements; security-critical packages (crypto,
      // counting, audit) raise these thresholds in their own configs to ≥ 95%.
      thresholds: {
        statements: 80,
        branches: 70,
        functions: 80,
        lines: 80,
      },
      exclude: [
        "**/node_modules/**",
        "**/dist/**",
        "**/.next/**",
        "**/*.config.{ts,js}",
        "**/*.spec.ts",
        "**/__tests__/**",
        "**/test/**",
      ],
    },
  },
});
