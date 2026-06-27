/**
 * IdentityAuthModule — composition root for the identity-auth unit
 * (modules/identity-auth/identity-auth.module.ts).
 *
 * Wires the Clean Architecture layers together at the only place the
 * Dependency Rule permits framework/IO + cross-layer assembly:
 *   - Ports → adapters (infrastructure): OTP_STATE_PORT → RedisOtpStateAdapter,
 *     LOCKOUT_STATE_PORT → RedisLockoutStateAdapter, SESSION_ISSUER_PORT →
 *     SessionJwtIssuer (wraps the foundation JwtService), DIGITAL_ID_PORT →
 *     NdidDigitalIdAdapter (delegating to InMemoryDigitalId for dev/test).
 *   - Use cases (application): StartIdentityVerification, RequestOtp, VerifyOtp,
 *     built with the bound ports + the foundation cross-cutting ports
 *     (EVENT_BUS, AUDIT_WRITER, CLOCK) provided by the global MessagingModule /
 *     AuditModule.
 *   - Controller (interface): {@link AuthFlowController}.
 *
 * The Redis adapters need a RAW ioredis client. The foundation CacheModule binds
 * `REDIS_CLIENT` to its RedisCacheStore (a port wrapper, not a raw client), so
 * this module owns a dedicated raw `Redis` connection built from `redisUrl`
 * (e.g. `@election/config` REDIS_URL) — or an injected client for tests.
 *
 * Register at the application root with `IdentityAuthModule.forRoot({ redisUrl,
 * oidc, ... })`. Requires the global AuthModule (JWT_SERVICE), AuditModule
 * (AUDIT_WRITER, CLOCK) and MessagingModule (EVENT_BUS).
 */
import {
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import { Redis } from "ioredis";
import type {
  AuditWriter,
  Clock,
  DigitalIdPort,
  EventBus,
} from "@election/shared-types";

import { JWT_SERVICE } from "../../core/infrastructure/auth/auth.tokens";
import type { JwtService } from "../../core/infrastructure/auth/jwt.service";
import { AUDIT_WRITER, CLOCK } from "../../core/infrastructure/audit/audit.tokens";
import { EVENT_BUS } from "../../core/infrastructure/messaging/messaging.tokens";

import { InMemoryDigitalId } from "../../test/mocks/external";

import {
  RequestOtp,
  StartIdentityVerification,
  VerifyOtp,
} from "./application";
import type {
  LockoutStatePort,
  OtpStatePort,
  SessionIssuerPort,
} from "./application";
import {
  NdidDigitalIdAdapter,
  RedisLockoutStateAdapter,
  RedisOtpStateAdapter,
  SessionJwtIssuer,
  DIGITAL_ID_PORT,
  LOCKOUT_STATE_PORT,
  OTP_STATE_PORT,
  SESSION_ISSUER_PORT,
} from "./infrastructure";
import { AuthFlowController } from "./interface";
import {
  DEFAULT_IDENTITY_AUTH_OIDC_CONFIG,
  IDENTITY_AUTH_OIDC_CONFIG,
  type IdentityAuthOidcConfig,
} from "./interface";

/** DI token for the raw ioredis client owned by this module. */
export const IDENTITY_AUTH_REDIS = Symbol("IDENTITY_AUTH_REDIS");

/** Options for {@link IdentityAuthModule.forRoot}. */
export interface IdentityAuthModuleOptions {
  /** Redis connection string (e.g. `@election/config` REDIS_URL). */
  readonly redisUrl?: string;
  /**
   * Pre-built ioredis client (tests / shared lifecycle). When provided,
   * `redisUrl` is ignored and this module does not own the client lifecycle.
   */
  readonly redisClient?: Redis;
  /** OIDC settings used to build the `identity/start` redirect. */
  readonly oidc?: IdentityAuthOidcConfig;
  /** Session JWT lifetime in seconds (defaults to 900s = 15 min, no refresh). */
  readonly sessionTtlSeconds?: number;
  /**
   * Backing {@link DigitalIdPort} the NDID ACL delegates to. Defaults to the
   * foundation `InMemoryDigitalId` mock for dev/test; production supplies a real
   * ThaiD/NDID OIDC client here.
   */
  readonly digitalIdDelegate?: DigitalIdPort;
}

@Module({})
export class IdentityAuthModule {
  static forRoot(options: IdentityAuthModuleOptions = {}): DynamicModule {
    const redisProvider: Provider = {
      provide: IDENTITY_AUTH_REDIS,
      useFactory: (): Redis =>
        options.redisClient ??
        new Redis(options.redisUrl ?? "redis://localhost:6379", {
          maxRetriesPerRequest: 2,
          lazyConnect: false,
        }),
    };

    const otpStateProvider: Provider = {
      provide: OTP_STATE_PORT,
      useFactory: (redis: Redis, clock: Clock): OtpStatePort =>
        new RedisOtpStateAdapter(redis, clock),
      inject: [IDENTITY_AUTH_REDIS, CLOCK],
    };

    const lockoutStateProvider: Provider = {
      provide: LOCKOUT_STATE_PORT,
      useFactory: (redis: Redis, clock: Clock): LockoutStatePort =>
        new RedisLockoutStateAdapter(redis, clock),
      inject: [IDENTITY_AUTH_REDIS, CLOCK],
    };

    const sessionIssuerProvider: Provider = {
      provide: SESSION_ISSUER_PORT,
      useFactory: (jwtService: JwtService): SessionIssuerPort =>
        new SessionJwtIssuer(
          jwtService,
          options.sessionTtlSeconds === undefined
            ? {}
            : { expiresInSeconds: options.sessionTtlSeconds },
        ),
      inject: [JWT_SERVICE],
    };

    const digitalIdProvider: Provider = {
      provide: DIGITAL_ID_PORT,
      // Dev/test: delegate to the foundation InMemoryDigitalId. Production passes
      // a real ThaiD/NDID OIDC client via `options.digitalIdDelegate`.
      useFactory: (): DigitalIdPort =>
        new NdidDigitalIdAdapter(options.digitalIdDelegate ?? new InMemoryDigitalId()),
    };

    const startIdentityProvider: Provider = {
      provide: StartIdentityVerification,
      useFactory: (
        digitalId: DigitalIdPort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new StartIdentityVerification({ digitalId, eventBus, auditWriter, clock }),
      inject: [DIGITAL_ID_PORT, EVENT_BUS, AUDIT_WRITER, CLOCK],
    };

    const requestOtpProvider: Provider = {
      provide: RequestOtp,
      useFactory: (
        digitalId: DigitalIdPort,
        otpState: OtpStatePort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new RequestOtp({ digitalId, otpState, eventBus, auditWriter, clock }),
      inject: [DIGITAL_ID_PORT, OTP_STATE_PORT, EVENT_BUS, AUDIT_WRITER, CLOCK],
    };

    const verifyOtpProvider: Provider = {
      provide: VerifyOtp,
      useFactory: (
        digitalId: DigitalIdPort,
        otpState: OtpStatePort,
        lockoutState: LockoutStatePort,
        sessionIssuer: SessionIssuerPort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) =>
        new VerifyOtp({
          digitalId,
          otpState,
          lockoutState,
          sessionIssuer,
          eventBus,
          auditWriter,
          clock,
        }),
      inject: [
        DIGITAL_ID_PORT,
        OTP_STATE_PORT,
        LOCKOUT_STATE_PORT,
        SESSION_ISSUER_PORT,
        EVENT_BUS,
        AUDIT_WRITER,
        CLOCK,
      ],
    };

    const oidcConfigProvider: Provider = {
      provide: IDENTITY_AUTH_OIDC_CONFIG,
      useValue: options.oidc ?? DEFAULT_IDENTITY_AUTH_OIDC_CONFIG,
    };

    return {
      module: IdentityAuthModule,
      controllers: [AuthFlowController],
      providers: [
        redisProvider,
        otpStateProvider,
        lockoutStateProvider,
        sessionIssuerProvider,
        digitalIdProvider,
        startIdentityProvider,
        requestOtpProvider,
        verifyOtpProvider,
        oidcConfigProvider,
      ],
      exports: [
        OTP_STATE_PORT,
        LOCKOUT_STATE_PORT,
        SESSION_ISSUER_PORT,
        DIGITAL_ID_PORT,
        StartIdentityVerification,
        RequestOtp,
        VerifyOtp,
      ],
    };
  }
}
