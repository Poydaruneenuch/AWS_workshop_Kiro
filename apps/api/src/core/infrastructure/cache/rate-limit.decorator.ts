/**
 * `@RateLimit()` decorator (core/infrastructure/cache).
 *
 * Attaches a per-route {@link RateLimitOptions} policy as route metadata. The
 * {@link RateLimitGuard} reads it (via the Nest `Reflector`) and falls back to
 * the module-level default when absent.
 *
 * Usage:
 *   @RateLimit({ limit: 10, windowSeconds: 60 })
 *   @Get('verify')
 *   verify() { ... }
 */
import { SetMetadata, type CustomDecorator } from "@nestjs/common";

import type { RateLimitOptions } from "./rate-limit.options";

/** Metadata key under which the per-route policy is stored. */
export const RATE_LIMIT_METADATA = "core:rate-limit";

/** Declare a rate-limit policy for a controller or handler. */
export const RateLimit = (options: RateLimitOptions): CustomDecorator =>
  SetMetadata(RATE_LIMIT_METADATA, options);
