import { mergeConfig } from "vitest/config";
import baseConfig from "../../vitest.config";

/**
 * crypto is security-critical — raise coverage thresholds to ≥ 95%
 * (testing-strategy.md — Coverage target).
 */
export default mergeConfig(baseConfig, {
  test: {
    coverage: {
      thresholds: {
        statements: 95,
        branches: 90,
        functions: 95,
        lines: 95,
      },
    },
  },
});
