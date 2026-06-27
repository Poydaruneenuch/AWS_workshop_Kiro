/**
 * JwtService unit tests (task 6.1) — issue/verify round-trip, claim validation,
 * and signing-key retrieval via the SecretsProvider. Runs under the Vitest
 * `unit` project.
 */
import { describe, expect, it, vi } from "vitest";

import { Role, UnauthorizedError } from "../../domain";
import { FakeSecretsProvider } from "../secrets/fake-secrets.provider";
import { JwtService } from "./jwt.service";
import type { SessionUser } from "./session-user";

const TEST_KEY = "test-signing-key-please-change-0123456789";

describe("JwtService (static key)", () => {
  const service = new JwtService({ signingKey: TEST_KEY, issuer: "election", audience: "api" });

  it("issues a token that verifies back to the same { sub, role }", async () => {
    const user: SessionUser = { sub: "oidc-sub-1", role: Role.EC_ADMIN };
    const token = await service.issue(user);
    const verified = await service.verify(token);
    expect(verified).toEqual(user);
  });

  it("round-trips every role", async () => {
    for (const role of [Role.VOTER, Role.EC_ADMIN, Role.OBSERVER, Role.PUBLIC]) {
      const token = await service.issue({ sub: `s-${role}`, role });
      await expect(service.verify(token)).resolves.toEqual({ sub: `s-${role}`, role });
    }
  });

  it("rejects a tampered/garbage token with UnauthorizedError", async () => {
    await expect(service.verify("not-a-jwt")).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("rejects a token signed with a different key", async () => {
    const other = new JwtService({ signingKey: "a-totally-different-key-9876543210" });
    const token = await other.issue({ sub: "x", role: Role.VOTER });
    await expect(service.verify(token)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("rejects an expired token", async () => {
    const token = await service.issue({ sub: "x", role: Role.VOTER }, { expiresInSeconds: -1 });
    await expect(service.verify(token)).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

describe("JwtService (SecretsProvider-backed key)", () => {
  it("fetches the signing key from the SecretsProvider and caches it", async () => {
    const secrets = new FakeSecretsProvider({ JWT_SIGNING_KEY: TEST_KEY });
    const spy = vi.spyOn(secrets, "getSecret");
    const service = new JwtService({}, secrets);

    const token = await service.issue({ sub: "s", role: Role.OBSERVER });
    const verified = await service.verify(token);

    expect(verified).toEqual({ sub: "s", role: Role.OBSERVER });
    // issue + verify share one cached key fetch.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("JWT_SIGNING_KEY");
  });

  it("honours a custom signing-key secret name", async () => {
    const secrets = new FakeSecretsProvider({ "custom/jwt": TEST_KEY });
    const service = new JwtService({ signingKeySecretName: "custom/jwt" }, secrets);
    const token = await service.issue({ sub: "s", role: Role.VOTER });
    await expect(service.verify(token)).resolves.toEqual({ sub: "s", role: Role.VOTER });
  });

  it("throws UnauthorizedError when neither static key nor SecretsProvider is configured", async () => {
    const service = new JwtService({});
    await expect(service.issue({ sub: "s", role: Role.VOTER })).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});
