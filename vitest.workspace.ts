import { defineWorkspace } from "vitest/config";

/**
 * Vitest workspace — defines named projects so the root scripts can target
 * test tiers via `vitest run --project <name>`:
 *   - unit         : pure unit tests (no IO)            → `pnpm test:unit`
 *   - pbt          : fast-check property suites          → `pnpm test:pbt`
 *   - integration  : Testcontainers-backed adapter tests → `pnpm test:int`
 *
 * E2E (Playwright) is intentionally excluded here and run via `pnpm test:e2e`.
 */
export default defineWorkspace([
  {
    extends: "./vitest.config.ts",
    test: {
      name: "unit",
      include: [
        "apps/**/*.spec.ts",
        "packages/**/*.spec.ts",
      ],
      exclude: [
        "**/node_modules/**",
        "**/dist/**",
        "**/.next/**",
        "**/*.properties.spec.ts",
        "**/test/integration/**",
        "**/infrastructure/**/__tests__/**",
        "**/*.e2e.ts",
      ],
    },
  },
  {
    extends: "./vitest.config.ts",
    test: {
      name: "pbt",
      include: [
        "**/*.properties.spec.ts",
        "tests/properties/**/*.spec.ts",
      ],
      exclude: ["**/node_modules/**", "**/dist/**", "**/.next/**"],
    },
  },
  {
    extends: "./vitest.config.ts",
    test: {
      name: "integration",
      include: [
        "**/test/integration/**/*.spec.ts",
        "**/infrastructure/**/__tests__/**/*.spec.ts",
      ],
      exclude: ["**/node_modules/**", "**/dist/**", "**/.next/**"],
      // Integration suites spin up containers; give them more headroom.
      testTimeout: 120_000,
      hookTimeout: 120_000,
    },
  },
]);
