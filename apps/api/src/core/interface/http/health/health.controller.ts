/**
 * HealthController (core/interface/http/health).
 *
 * GET /health — liveness/readiness probe used by the load balancer and
 * observability (api-spec.md, nfr.md). Pings PostgreSQL (PrismaService) and
 * Redis (CacheStore) in parallel and reports each dependency. When any
 * dependency is unavailable it raises {@link DependencyUnavailableError}, which
 * the GlobalExceptionFilter maps to HTTP 503 DEPENDENCY_UNAVAILABLE.
 *
 * Public (no auth). The {@link ResponseEnvelopeInterceptor} wraps the success
 * body as `{ data: { status, db, redis }, meta }`.
 */
import { Controller, Get, Inject } from "@nestjs/common";

import { DependencyUnavailableError } from "../../../domain";
import { CACHE_STORE } from "../../../infrastructure/cache/cache.tokens";
import { PrismaService } from "../../../infrastructure/persistence/prisma.service";
import type { CacheStore } from "../../../application/ports";

/** Per-dependency health indicator. */
export type DependencyHealth = "ok" | "down";

/** Response shape for GET /health. */
export interface HealthResponse {
  readonly status: "ok";
  readonly db: DependencyHealth;
  readonly redis: DependencyHealth;
}

/** Sentinel key used for the lightweight Redis round-trip ping. */
const HEALTH_PING_KEY = "__health__:ping";

@Controller("health")
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CACHE_STORE) private readonly cache: CacheStore,
  ) {}

  @Get()
  async check(): Promise<HealthResponse> {
    const [db, redis] = await Promise.all([this.pingDb(), this.pingRedis()]);

    if (db !== "ok" || redis !== "ok") {
      throw new DependencyUnavailableError(
        "One or more dependencies are unavailable",
        { details: { status: "degraded", db, redis } },
      );
    }
    return { status: "ok", db, redis };
  }

  /** Ping PostgreSQL with a trivial query; never throws. */
  private async pingDb(): Promise<DependencyHealth> {
    try {
      await this.prisma.$queryRawUnsafe("SELECT 1");
      return "ok";
    } catch {
      return "down";
    }
  }

  /** Ping Redis via a cheap read through the CacheStore; never throws. */
  private async pingRedis(): Promise<DependencyHealth> {
    try {
      await this.cache.get(HEALTH_PING_KEY);
      return "ok";
    } catch {
      return "down";
    }
  }
}
