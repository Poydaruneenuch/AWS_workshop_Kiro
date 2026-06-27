import { describe, expect, it } from "vitest";

import { FakeSecretsProvider } from "./fake-secrets.provider";
import {
  SecretNotFoundError,
  SecretsProviderUnavailableError,
} from "./secrets.errors";

// Safe placeholder values only — never real secrets.
const PLACEHOLDER_SECRET = "placeholder-signing-key-0123456789";

describe("FakeSecretsProvider", () => {
  it("returns a seeded secret value", async () => {
    const provider = new FakeSecretsProvider({
      JWT_SIGNING_KEY: PLACEHOLDER_SECRET,
    });

    await expect(provider.getSecret("JWT_SIGNING_KEY")).resolves.toBe(
      PLACEHOLDER_SECRET,
    );
  });

  it("throws SecretNotFoundError for an unknown secret", async () => {
    const provider = new FakeSecretsProvider();

    await expect(provider.getSecret("missing")).rejects.toBeInstanceOf(
      SecretNotFoundError,
    );
  });

  it("returns undefined from tryGetSecret for an unknown secret", async () => {
    const provider = new FakeSecretsProvider();

    await expect(provider.tryGetSecret("missing")).resolves.toBeUndefined();
  });

  it("supports set/setJson chaining and JSON retrieval", async () => {
    const provider = new FakeSecretsProvider()
      .set("oidc-client-id", "placeholder-client-id")
      .setJson("oidc-config", { clientId: "placeholder-client-id", scopes: ["openid"] });

    await expect(provider.getSecret("oidc-client-id")).resolves.toBe(
      "placeholder-client-id",
    );
    await expect(
      provider.getSecretJson<{ clientId: string; scopes: string[] }>(
        "oidc-config",
      ),
    ).resolves.toEqual({
      clientId: "placeholder-client-id",
      scopes: ["openid"],
    });
  });

  it("throws SecretsProviderUnavailableError when stored value is not JSON", async () => {
    const provider = new FakeSecretsProvider({ broken: "not-json{" });

    await expect(provider.getSecretJson("broken")).rejects.toBeInstanceOf(
      SecretsProviderUnavailableError,
    );
  });

  it("deletes and clears secrets", async () => {
    const provider = new FakeSecretsProvider({ a: "1", b: "2" });

    expect(provider.delete("a")).toBe(true);
    await expect(provider.tryGetSecret("a")).resolves.toBeUndefined();

    provider.clear();
    await expect(provider.tryGetSecret("b")).resolves.toBeUndefined();
  });
});
