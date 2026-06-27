import { describe, expect, it } from "vitest";

import { ConfigValidationError, loadConfig } from "./load-config.js";

/**
 * A complete, valid environment using safe placeholder values only.
 * (Never use real secrets in tests.)
 */
function validEnv(): Record<string, string> {
  return {
    DATABASE_URL: "postgresql://user:pass@localhost:5432/election",
    REDIS_URL: "redis://localhost:6379",
    OIDC_ISSUER_URL: "https://oidc.example.test",
    OIDC_CLIENT_ID: "placeholder-client-id",
    OIDC_CLIENT_SECRET: "placeholder-client-secret",
    JWT_SIGNING_KEY: "placeholder-signing-key-0123456789",
    KMS_KEY_ID: "placeholder-kms-key-id",
    POLLING_SYSTEM_BASE_URL: "https://polling.example.test",
    CIVIL_REGISTRY_BASE_URL: "https://registry.example.test",
    NODE_ENV: "test",
  };
}

describe("loadConfig", () => {
  it("parses a valid environment into a typed config", () => {
    const config = loadConfig(validEnv());

    expect(config.DATABASE_URL).toBe(
      "postgresql://user:pass@localhost:5432/election",
    );
    expect(config.NODE_ENV).toBe("test");
    expect(config.OIDC_CLIENT_ID).toBe("placeholder-client-id");
  });

  it("defaults NODE_ENV to development when unset", () => {
    const env = validEnv();
    delete env.NODE_ENV;

    const config = loadConfig(env);

    expect(config.NODE_ENV).toBe("development");
  });

  it("returns a deeply frozen, immutable config object", () => {
    const config = loadConfig(validEnv());

    expect(Object.isFrozen(config)).toBe(true);
    expect(() => {
      // @ts-expect-error — config is readonly; runtime mutation must fail.
      config.NODE_ENV = "production";
    }).toThrow();
  });

  it("throws ConfigValidationError listing every missing key", () => {
    expect(() => loadConfig({})).toThrowError(ConfigValidationError);

    try {
      loadConfig({});
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError);
      const message = (error as ConfigValidationError).message;
      expect(message).toContain("DATABASE_URL");
      expect(message).toContain("OIDC_CLIENT_SECRET");
      expect(message).toContain("KMS_KEY_ID");
      expect((error as ConfigValidationError).issues.length).toBeGreaterThan(0);
    }
  });

  it("rejects an invalid DATABASE_URL scheme", () => {
    const env = validEnv();
    env.DATABASE_URL = "mysql://user:pass@localhost:3306/election";

    expect(() => loadConfig(env)).toThrowError(/DATABASE_URL/);
  });

  it("rejects a malformed issuer URL", () => {
    const env = validEnv();
    env.OIDC_ISSUER_URL = "not-a-url";

    expect(() => loadConfig(env)).toThrowError(/OIDC_ISSUER_URL/);
  });

  it("rejects a too-short JWT_SIGNING_KEY", () => {
    const env = validEnv();
    env.JWT_SIGNING_KEY = "short";

    expect(() => loadConfig(env)).toThrowError(/JWT_SIGNING_KEY/);
  });
});
