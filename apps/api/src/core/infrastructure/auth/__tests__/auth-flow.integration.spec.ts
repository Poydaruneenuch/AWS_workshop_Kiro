/**
 * Auth flow integration test (task 6.5).
 *
 * Exercises the real interface stack end-to-end with Supertest:
 *   - OIDC login is simulated with the InMemoryDigitalId mock; the verified
 *     subject is minted into an internal session JWT (JwtService).
 *   - GET /api/v1/auth/me with a valid token → 200 { subject, role }.
 *   - GET /api/v1/auth/me with an invalid/missing token → 401 UNAUTHENTICATED.
 *   - GET /api/v1/health with healthy deps → 200 { status, db, redis }.
 *   - GET /api/v1/health with a down dependency → 503 DEPENDENCY_UNAVAILABLE.
 *
 * No containers: PrismaService and the CacheStore are replaced with controllable
 * fakes so the dependency-degradation path is deterministic. Runs under the
 * Vitest `integration` project (matched by infrastructure/**\/__tests__/**).
 */
import "reflect-metadata";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type INestApplication } from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import request from "supertest";

import { Role } from "../../../domain";
import { CACHE_STORE } from "../../cache/cache.tokens";
import { PrismaService } from "../../persistence/prisma.service";
import { CorrelationIdMiddleware } from "../../../interface/http/correlation-id.middleware";
import { GlobalExceptionFilter } from "../../../interface/http/global-exception.filter";
import { ResponseEnvelopeInterceptor } from "../../../interface/http/response-envelope.interceptor";
import { AuthHttpModule } from "../../../interface/http/auth";
import { HealthHttpModule } from "../../../interface/http/health";
import { InMemoryDigitalId } from "../../../../test/mocks/external/digital-id.mock";
import { AuthModule } from "../auth.module";
import { JWT_SERVICE } from "../auth.tokens";
import type { JwtService } from "../jwt.service";

const TEST_SIGNING_KEY = "integration-signing-key-0123456789abcdef";

/** A fake PrismaService whose `$queryRawUnsafe` can be flipped to fail. */
class FakePrisma {
  healthy = true;
  async $queryRawUnsafe(): Promise<unknown> {
    if (!this.healthy) {
      throw new Error("db connection refused");
    }
    return [{ ok: 1 }];
  }
}

/** A fake CacheStore whose `get` can be flipped to fail (Redis down). */
class FakeCache {
  healthy = true;
  async get(): Promise<null> {
    if (!this.healthy) {
      throw new Error("redis connection refused");
    }
    return null;
  }
  async set(): Promise<void> {}
  async delete(): Promise<void> {}
  async incr(): Promise<number> {
    return 1;
  }
}

describe("Auth flow integration (/auth/me, /health)", () => {
  let app: INestApplication;
  let jwtService: JwtService;
  const prisma = new FakePrisma();
  const cache = new FakeCache();
  const digitalId = new InMemoryDigitalId();

  beforeEach(async () => {
    prisma.healthy = true;
    cache.healthy = true;

    const moduleRef = await Test.createTestingModule({
      imports: [
        AuthModule.forRoot({ jwt: { signingKey: TEST_SIGNING_KEY, issuer: "election", audience: "api" } }),
        AuthHttpModule,
        HealthHttpModule,
      ],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: CACHE_STORE, useValue: cache },
        { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    const correlation = new CorrelationIdMiddleware();
    app.use((req: never, res: never, next: () => void) => correlation.use(req, res, next));
    app.setGlobalPrefix("api/v1");
    await app.init();

    jwtService = app.get<JwtService>(JWT_SERVICE);
  });

  afterEach(async () => {
    await app.close();
  });

  /** Simulate the OIDC login: verify identity via the mock, then mint a JWT. */
  async function loginViaOidc(authorizationCode: string, role: Role): Promise<string> {
    const result = await digitalId.verifyIdentity({
      authorizationCode,
      redirectUri: "https://app.example/callback",
    });
    if (result.status !== "verified") {
      throw new Error(`expected verified identity, got ${result.status}`);
    }
    return jwtService.issue({ sub: result.identity.subject, role });
  }

  describe("GET /api/v1/auth/me", () => {
    it("returns { subject, role } for a valid session token (OIDC → JWT)", async () => {
      const token = await loginViaOidc("valid-alice", Role.VOTER);

      const res = await request(app.getHttpServer())
        .get("/api/v1/auth/me")
        .set("authorization", `Bearer ${token}`)
        .expect(200);

      expect(res.body.data).toEqual({ subject: "sub-alice", role: "VOTER" });
      expect(typeof res.body.meta.requestId).toBe("string");
    });

    it("preserves an EC_ADMIN role in the session", async () => {
      const token = await loginViaOidc("valid-bob", Role.EC_ADMIN);
      const res = await request(app.getHttpServer())
        .get("/api/v1/auth/me")
        .set("authorization", `Bearer ${token}`)
        .expect(200);
      expect(res.body.data.role).toBe("EC_ADMIN");
    });

    it("returns 401 UNAUTHORIZED for a missing token", async () => {
      const res = await request(app.getHttpServer()).get("/api/v1/auth/me").expect(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    });

    it("returns 401 UNAUTHORIZED for an invalid token", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/v1/auth/me")
        .set("authorization", "Bearer not-a-real-jwt")
        .expect(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("GET /api/v1/health", () => {
    it("returns 200 with db + redis ok when dependencies are healthy", async () => {
      const res = await request(app.getHttpServer()).get("/api/v1/health").expect(200);
      expect(res.body.data).toEqual({ status: "ok", db: "ok", redis: "ok" });
    });

    it("degrades to 503 DEPENDENCY_UNAVAILABLE when the database is down", async () => {
      prisma.healthy = false;
      const res = await request(app.getHttpServer()).get("/api/v1/health").expect(503);
      expect(res.body.error.code).toBe("DEPENDENCY_UNAVAILABLE");
      expect(res.body.error.details).toMatchObject({ db: "down", redis: "ok" });
    });

    it("degrades to 503 DEPENDENCY_UNAVAILABLE when redis is down", async () => {
      cache.healthy = false;
      const res = await request(app.getHttpServer()).get("/api/v1/health").expect(503);
      expect(res.body.error.code).toBe("DEPENDENCY_UNAVAILABLE");
      expect(res.body.error.details).toMatchObject({ db: "ok", redis: "down" });
    });
  });
});
