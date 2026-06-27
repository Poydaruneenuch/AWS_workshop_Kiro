/**
 * RateLimitGuard — NestJS guard enforcing a fixed-window rate limit backed by
 * Redis, keyed per-IP and per-user (core/infrastructure/cache).
 *
 * On limit breach it responds with HTTP 429 (Too Many Requests) and a
 * `Retry-After` header (seconds), per api-spec.md → Rate Limiting. The per-route
 * policy comes from the `@RateLimit()` decorator, falling back to the
 * module-level default bound to `RATE_LIMIT_OPTIONS`.
 *
 * The guard depends only on the {@link RateLimitCounter} abstraction (bound to
 * the Redis adapter at the composition root), so the counter backend stays
 * swappable and testable.
 */
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { RATE_LIMIT_COUNTER, RATE_LIMIT_OPTIONS } from "./cache.tokens";
import { RATE_LIMIT_METADATA } from "./rate-limit.decorator";
import {
  DEFAULT_RATE_LIMIT_OPTIONS,
  type RateLimitOptions,
} from "./rate-limit.options";
import type { RateLimitCounter, RateLimitHit } from "./rate-limit.counter";

/** Minimal request shape the guard needs (Express-compatible). */
interface RateLimitRequest {
  ip?: string;
  socket?: { remoteAddress?: string };
  user?: { id?: string; sub?: string } & Record<string, unknown>;
}

/** Minimal response shape for setting the `Retry-After` header. */
interface RateLimitResponse {
  header?: (name: string, value: string) => unknown;
  setHeader?: (name: string, value: string) => unknown;
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(RATE_LIMIT_COUNTER) private readonly counter: RateLimitCounter,
    @Inject(RATE_LIMIT_OPTIONS)
    private readonly defaults: RateLimitOptions = DEFAULT_RATE_LIMIT_OPTIONS,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.resolveOptions(context);

    const http = context.switchToHttp();
    const request = http.getRequest<RateLimitRequest>();
    const response = http.getResponse<RateLimitResponse>();

    const subjects = this.subjectsFor(request, options);
    // Anonymous request with per-user-only policy → nothing to enforce.
    if (subjects.length === 0) {
      return true;
    }

    const prefix = options.keyPrefix ?? "rl";
    let breach: RateLimitHit | undefined;

    for (const subject of subjects) {
      const key = `${prefix}:${subject}`;
      const hit = await this.counter.hit(key, options.windowSeconds);
      if (hit.count > options.limit) {
        // Track the breach that requires the longest wait.
        if (!breach || hit.ttlSeconds > breach.ttlSeconds) {
          breach = hit;
        }
      }
    }

    if (breach) {
      const retryAfter = Math.max(1, breach.ttlSeconds);
      this.setRetryAfter(response, retryAfter);
      throw new HttpException(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please retry later.",
            details: { retryAfterSeconds: retryAfter },
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  /** Resolve the effective policy: route metadata → module default. */
  private resolveOptions(context: ExecutionContext): RateLimitOptions {
    const fromRoute = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_METADATA,
      [context.getHandler(), context.getClass()],
    );
    return fromRoute ?? this.defaults ?? DEFAULT_RATE_LIMIT_OPTIONS;
  }

  /** Build the list of `kind:value` subjects to count for this request. */
  private subjectsFor(
    request: RateLimitRequest,
    options: RateLimitOptions,
  ): string[] {
    const subjects: string[] = [];

    if (options.perIp !== false) {
      const ip = request.ip ?? request.socket?.remoteAddress;
      if (ip) {
        subjects.push(`ip:${ip}`);
      }
    }

    if (options.perUser !== false) {
      const userId = request.user?.id ?? request.user?.sub;
      if (userId) {
        subjects.push(`user:${userId}`);
      }
    }

    return subjects;
  }

  private setRetryAfter(response: RateLimitResponse, seconds: number): void {
    const value = String(seconds);
    if (typeof response.header === "function") {
      response.header("Retry-After", value);
    } else if (typeof response.setHeader === "function") {
      response.setHeader("Retry-After", value);
    }
  }
}
