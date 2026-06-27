/**
 * Unit tests for {@link SessionJwtIssuer}, wrapping the real foundation
 * {@link JwtService} with a static signing key (no SecretsProvider needed).
 *
 * Verifies a ~15-min, no-refresh session token is issued and that it round-trips
 * back to the expected `{ sub, role }` principal via the JwtService.
 */

import { describe, expect, it } from "vitest";

import { Role } from "../../../../core/domain";
import { JwtService } from "../../../../core/infrastructure/auth/jwt.service";
import { SessionJwtIssuer } from "../session-jwt.issuer";

const SIGNING_KEY = "test-signing-key-please-rotate";

describe("SessionJwtIssuer", () => {
  it("issues a 15-minute session token that round-trips to { sub, role }", async () => {
    const jwtService = new JwtService({ signingKey: SIGNING_KEY });
    const issuer = new SessionJwtIssuer(jwtService);

    const issued = await issuer.issueSession({ sub: "sub-123", role: Role.VOTER });

    expect(issued.expiresIn).toBe(15 * 60);
    expect(typeof issued.accessToken).toBe("string");

    const user = await jwtService.verify(issued.accessToken);
    expect(user).toEqual({ sub: "sub-123", role: Role.VOTER });
  });

  it("honours a custom session lifetime", async () => {
    const jwtService = new JwtService({ signingKey: SIGNING_KEY });
    const issuer = new SessionJwtIssuer(jwtService, { expiresInSeconds: 300 });

    const issued = await issuer.issueSession({ sub: "sub-x", role: Role.VOTER });

    expect(issued.expiresIn).toBe(300);
  });

  it("does not issue a refresh token (no-refresh session)", async () => {
    const jwtService = new JwtService({ signingKey: SIGNING_KEY });
    const issuer = new SessionJwtIssuer(jwtService);

    const issued = await issuer.issueSession({ sub: "sub-1", role: Role.VOTER });

    expect(Object.keys(issued).sort()).toEqual(["accessToken", "expiresIn"]);
  });
});
