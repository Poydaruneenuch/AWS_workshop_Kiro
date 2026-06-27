/**
 * AppModule — root composition root for the modular monolith (foundation).
 *
 * `AppModule.forRoot(config)` assembles the foundation cross-cutting modules and
 * the foundation HTTP surface:
 *   - LoggingModule      → LOGGER (Pino)
 *   - PersistenceModule  → PrismaService + UnitOfWork
 *   - CacheModule        → Redis cache + rate-limit guard
 *   - MessagingModule    → EventBus + transactional outbox dispatcher
 *   - AuditModule        → append-only audit writer + event subscriber
 *   - AuthModule         → JwtService + Auth/Roles guards
 *   - HealthHttpModule   → GET /health
 *   - AuthHttpModule     → GET /auth/me
 *
 * Cross-cutting HTTP behaviour is registered application-wide:
 *   - CorrelationIdMiddleware (all routes) — assigns/propagates the request id
 *   - ResponseEnvelopeInterceptor (APP_INTERCEPTOR) — `{ data, meta }` success envelope
 *   - GlobalExceptionFilter (APP_FILTER) — `{ error: { code, message, requestId } }`
 *
 * Domain units (identity-auth, election-admin, …) are registered by adding their
 * `*.forRoot()` modules to the `imports` array as they come online.
 */
import {
  Module,
  type DynamicModule,
  type MiddlewareConsumer,
  type NestModule,
} from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import type { AppConfig } from "@election/config";

import { LoggingModule } from "./core/infrastructure/logging/logging.module";
import { PersistenceModule } from "./core/infrastructure/persistence";
import { CacheModule } from "./core/infrastructure/cache/cache.module";
import { CryptoModule } from "./core/infrastructure/crypto";
import { MessagingModule } from "./core/infrastructure/messaging/messaging.module";
import { AuditModule } from "./core/infrastructure/audit/audit.module";
import { AuthModule } from "./core/infrastructure/auth/auth.module";
import {
  CorrelationIdMiddleware,
  GlobalExceptionFilter,
  ResponseEnvelopeInterceptor,
} from "./core/interface";
import { HealthHttpModule } from "./core/interface/http/health/health-http.module";
import { AuthHttpModule } from "./core/interface/http/auth/auth-http.module";
import { IdentityAuthModule } from "./modules/identity-auth/identity-auth.module";
import { ElectionAdminModule } from "./modules/election-admin/election-admin.module";
import { ELECTION_CONFIG_QUERY } from "./modules/election-admin/interface";
import { VoterRegistrationModule } from "./modules/voter-registration/voter-registration.module";
import { BallotVotingModule } from "./modules/ballot-voting/ballot-voting.module";
import { VoteCryptoModule } from "./modules/vote-crypto/vote-crypto.module";
import {
  CountingResultsKeyProviderModule,
  CountingResultsModule,
} from "./modules/counting-results/counting-results.module";
import { COUNTING_ELECTION_KEY_PROVIDER } from "./modules/counting-results/infrastructure/key-lifecycle";
import { PublicDashboardModule } from "./modules/public-dashboard/public-dashboard.module";

@Module({})
export class AppModule implements NestModule {
  static forRoot(config: AppConfig): DynamicModule {
    // The election-admin dynamic module is built ONCE and shared by reference:
    // it is registered at the app root AND imported by ballot-voting so the
    // latter's `ELECTION_CONFIG_QUERY` `useExisting` alias resolves election-admin's
    // exported provider cross-module. Reusing the same instance keeps it a single
    // module (Nest dedupes by token) — no duplicate controllers/scheduler.
    const electionAdminModule = ElectionAdminModule.forRoot({ redisUrl: config.REDIS_URL });

    // The counting-results KEY-PROVIDER module is a small leaf (depends only on
    // PrismaService + CRYPTO_SERVICE). Built ONCE and shared by reference so it
    // can be imported by BOTH vote-crypto (the D3-3 ELECTION_KEY_PROVIDER swap
    // target) AND counting-results (its ELECTION_KEY_LIFECYCLE) WITHOUT forming a
    // module cycle — vote-crypto never imports the full counting-results module.
    const countingKeyProviderModule = CountingResultsKeyProviderModule.forRoot();

    // The vote-crypto dynamic module is likewise built ONCE and shared by
    // reference: registered at the app root AND imported by ballot-voting so the
    // latter's BALLOT_CONFIRMATION_CONSUMER `useExisting` alias resolves
    // vote-crypto's exported VOTE_CRYPTO_BALLOT_CONSUMER cross-module (D3-9), and
    // imported by counting-results so its ENCRYPTED_VOTE_READER + GetInclusionProof
    // bindings resolve. The vote-token pepper is derived inline (domain-separated
    // from the JWT signing key) for dev/test, mirroring the voter-registration
    // nationalIdSalt fallback; production sources it from Secrets Manager.
    //
    // D3-3 + MJ-3 (composition root): vote-crypto's ELECTION_KEY_PROVIDER is
    // swapped to counting-results' COUNTING_ELECTION_KEY_PROVIDER
    // (TrustedDealerKeyLifecycle), REPLACING the dev StubElectionKeyProvider, and
    // the ballot-confirmation consumer is switched to per-candidate 0/1
    // INDICATOR-VECTOR encoding backed by election-admin's ELECTION_CONFIG_QUERY
    // candidate ordering — so confirmed ballots land in the shape
    // counting-results' homomorphic tally expects.
    const voteCryptoModule = VoteCryptoModule.forRoot({
      redisUrl: config.REDIS_URL,
      voteTokenPepper: `${config.JWT_SIGNING_KEY}:vote-token`,
      electionKeyProviderModule: countingKeyProviderModule,
      electionKeyProviderToken: COUNTING_ELECTION_KEY_PROVIDER,
      candidateOrderingModule: electionAdminModule,
      candidateOrderingSourceToken: ELECTION_CONFIG_QUERY,
      indicatorVector: true,
    });

    // counting-results (threshold key lifecycle, key-share collection, tally,
    // publish, public results + individual verifiability). Built once; imports
    // the shared election-admin + vote-crypto + key-provider module instances so
    // its cross-unit bindings + key lifecycle resolve.
    const countingResultsModule = CountingResultsModule.forRoot({
      redisUrl: config.REDIS_URL,
      electionAdminModule,
      voteCryptoModule,
      keyProviderModule: countingKeyProviderModule,
    });

    return {
      module: AppModule,
      imports: [
        LoggingModule.forRoot(),
        PersistenceModule,
        CacheModule.forRoot({ redisUrl: config.REDIS_URL }),
        // Foundation encryption-at-rest (KMS envelope). `@Global()` so the
        // CRYPTO_SERVICE token is injectable across feature modules — notably the
        // counting-results TrustedDealerKeyLifecycle, which wraps each trustee
        // share at rest. Uses the deterministic offline LocalKmsAdapter outside
        // production; AWS KMS (config.KMS_KEY_ID) in production.
        CryptoModule.forRoot({
          kmsKeyId: config.KMS_KEY_ID,
          useLocal: config.NODE_ENV !== "production",
        }),
        MessagingModule.forRoot(),
        AuditModule.forRoot(),
        AuthModule.forRoot({
          jwt: {
            signingKey: config.JWT_SIGNING_KEY,
            issuer: "election",
            audience: "api",
          },
        }),
        HealthHttpModule,
        // Foundation auth HTTP (GET /auth/me). In non-production it also exposes
        // the DEV-ONLY /auth/dev/* login (seeded sample accounts → real session
        // JWT) so the web login works without the external Digital ID provider.
        AuthHttpModule.forRoot({ enableDevLogin: config.NODE_ENV !== "production" }),
        // Domain unit: identity-auth (Digital ID + OTP, lockout, session JWT).
        // Owns a raw Redis client for OTP/lockout state; dev/test uses the
        // foundation InMemoryDigitalId behind the NDID ACL.
        IdentityAuthModule.forRoot({ redisUrl: config.REDIS_URL }),
        // Domain unit: election-admin (elections/candidates/poll schedule,
        // monitor SSE, emergency controls). Owns a raw Redis client for its
        // scheduler leader-lock + metrics counters. Built above and shared by
        // reference with ballot-voting (which consumes its ELECTION_CONFIG_QUERY).
        electionAdminModule,
        // Domain unit: voter-registration (eligibility / registration / vote-cast
        // reconciliation). Owns a raw Redis client for its scheduler leader-lock
        // and processed-event registry; reuses the global CACHE_STORE / EVENT_BUS
        // / AUDIT_WRITER / CLOCK / PrismaService. The national-id hashing salt uses
        // the dedicated NATIONAL_ID_SALT secret when provided, falling back to a
        // value domain-separated from the JWT signing key for dev/test.
        VoterRegistrationModule.forRoot({
          redisUrl: config.REDIS_URL,
          nationalIdSalt: config.NATIONAL_ID_SALT ?? `${config.JWT_SIGNING_KEY}:national-id`,
        }),
        // Domain unit: vote-crypto (encryption-key read endpoint + the encrypted
        // -vote immutable log via the ballot confirm hand-off). Reuses the global
        // CACHE_STORE (election-key cache) / EVENT_BUS / AUDIT_WRITER / CLOCK /
        // PrismaService. Built above and shared by reference with ballot-voting,
        // which aliases its BALLOT_CONFIRMATION_CONSUMER to this unit's exported
        // VOTE_CRYPTO_BALLOT_CONSUMER. Registered BEFORE ballot-voting so the
        // shared instance resolves.
        voteCryptoModule,
        // Domain unit: ballot-voting (load ballot → select → review → confirm →
        // receipt). Reuses the global CACHE_STORE (Redis draft store) / EVENT_BUS
        // / AUDIT_WRITER / CLOCK / PrismaService. Registered AFTER election-admin
        // and vote-crypto, and imports those same module instances so its
        // ELECTION_CONFIG_QUERY alias (election-admin) and its
        // BALLOT_CONFIRMATION_CONSUMER alias (vote-crypto) both resolve.
        BallotVotingModule.forRoot({
          redisUrl: config.REDIS_URL,
          electionAdminModule,
          voteCryptoConsumerModule: voteCryptoModule,
        }),
        // Domain unit: counting-results (threshold key lifecycle + key-share
        // collection + tally + publish + public results / individual
        // verifiability). Registered AFTER election-admin and vote-crypto, and
        // imports those same module instances (+ the shared key-provider module)
        // so its cross-unit bindings, the D3-3 key-provider swap, and the MJ-3
        // indicator-vector ordering all resolve against single shared instances.
        countingResultsModule,
        // Domain unit: public-dashboard (PUBLIC real-time results — snapshot +
        // SSE stream). Registered AFTER counting-results and imports that SAME
        // module instance by reference so its RESULTS_QUERY_SOURCE binding
        // resolves counting-results' exported RESULTS_QUERY_PORT cross-module.
        // Reuses the global CACHE_STORE (cache-aside + dedupe) / EVENT_BUS
        // (counting.results.published consumer) / CLOCK / LOGGER / PrismaService.
        PublicDashboardModule.forRoot({ countingResultsModule }),
      ],
      providers: [
        { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      ],
    };
  }

  /** Applies the correlation-id middleware to every route. */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes("*");
  }
}
