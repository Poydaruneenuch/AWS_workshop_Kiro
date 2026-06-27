import { describe, it, expect } from "vitest";

import { IdentityLinkageGuard } from "../services/identity-linkage-guard";
import { IdentityLinkageDeniedError } from "../errors";

/**
 * US-012.3 — the guard DENIES every attempt to link an identity to a vote, and
 * never echoes the identity value (only the opaque token + field name).
 */
describe("IdentityLinkageGuard", () => {
  it("always denies a linkage attempt with IdentityLinkageDeniedError (403)", () => {
    const result = IdentityLinkageGuard.evaluate({ voteToken: "vt-1", identityField: "voterId" });
    expect(result.isErr()).toBe(true);
    const error = result.unwrapErr();
    expect(error).toBeInstanceOf(IdentityLinkageDeniedError);
    expect(error.code).toBe("FORBIDDEN");
  });

  it("carries the opaque token + field name (and optional reason) but no identity value", () => {
    const result = IdentityLinkageGuard.evaluate({ voteToken: "vt-2", identityField: "nationalIdHash", reason: "audit-probe" });
    const details = result.unwrapErr().details ?? {};
    expect(details).toEqual({ voteToken: "vt-2", identityField: "nationalIdHash", reason: "audit-probe" });
  });
});
