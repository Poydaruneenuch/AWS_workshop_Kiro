/**
 * VoterRegistrationModule — composition root for the voter-registration unit
 * (modules/voter-registration/voter-registration.module.ts).
 *
 * Wires the Clean Architecture layers together at the only place the Dependency
 * Rule permits framework/IO + cross-layer assembly:
 *   - Ports → adapters (infrastructure):
 *       CIVIL_REGISTRY_PORT          → StubCivilRegistryAdapter   (CivilRegistryPort, ACL — D3-1)
 *       CENTRAL_POLLING_PORT         → StubCentralPollingAdapter   (CentralPollingPort, ACL, 2s timeout)
 *       ELIGIBILITY_CACHE            → RedisEligibilityCache       (over the foundation CACHE_STORE, D3-2)
 *       VOTER_REPOSITORY             → PrismaVoterRepository       (VoterRepository, upsert by nationalIdHash)
 *       REGISTRATION_REPOSITORY      → PrismaRegistrationRepository (RegistrationRepository)
 *       VOTE_CAST_REPOSITORY         → PrismaVoteCastRepository    (VoteCastRepository, unique(voter,election))
 *       REGISTRATION_WINDOW_REPOSITORY → PrismaRegistrationWindowRepository (RegistrationWindowRepository)
 *   - Use cases (application): CheckEligibility, RegisterOnlineVoting, MarkVoteCast,
 *     ReconcilePendingVotes, plus the provided DoubleVoteCheckPort impl
 *     (CheckDoubleVote) — built over the bound ports + the foundation
 *     cross-cutting ports (EVENT_BUS, AUDIT_WRITER, CLOCK).
 *   - Runtime infrastructure:
 *       RECONCILE_TRIGGER / RECONCILIATION_SCHEDULER → ReconciliationScheduler
 *         (Redis-leader-locked timer → ReconcilePendingVotes, US-004 / D3-5)
 *       PROCESSED_EVENT_REGISTRY / VOTE_SUBMITTED_EVENT_HANDLER →
 *         VoteSubmittedEventHandler (idempotent `crypto.vote.submitted` consumer,
 *         US-003 / D3-9; no-op until vote-crypto publishes)
 *   - Controllers (interface): {@link VoterRegistrationController},
 *     {@link ReconciliationAdminController}.
 *
 * The scheduler leader-lock + the durable processed-event registry need a RAW
 * ioredis client. The foundation CacheModule binds `REDIS_CLIENT` to a port
 * wrapper (and does not export it), so — like IdentityAuthModule /
 * ElectionAdminModule — this module owns a dedicated raw `Redis` connection
 * built from `redisUrl` (e.g. `@election/config` REDIS_URL), or an injected
 * client for tests. The {@link RedisEligibilityCache} instead reuses the
 * foundation `CACHE_STORE` (a global export).
 *
 * Every provider is wired with `useFactory` + an explicit `inject` array
 * (metadata-free DI), keeping construction robust under vitest/esbuild which do
 * not emit the design-time type metadata Nest's class-token DI relies on.
 *
 * The scheduler + event-handler instances implement onModuleInit/onModuleDestroy,
 * which Nest invokes to start (arm the timer / subscribe to the EventBus) and
 * stop them.
 *
 * Register at the application root with `VoterRegistrationModule.forRoot({
 * redisUrl, nationalIdSalt, ... })`. Requires the global PersistenceModule
 * (PrismaService), CacheModule (CACHE_STORE), MessagingModule (EVENT_BUS),
 * AuditModule (AUDIT_WRITER, CLOCK) and AuthModule (guards).
 */
import {
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import { Redis } from "ioredis";
import type {
  AuditWriter,
  CacheStore,
  CentralPollingPort,
  CivilRegistryPort,
  Clock,
  EventBus,
} from "@election/shared-types";

import { AUDIT_WRITER, CLOCK } from "../../core/infrastructure/audit/audit.tokens";
import { CACHE_STORE } from "../../core/infrastructure/cache/cache.tokens";
import { EVENT_BUS } from "../../core/infrastructure/messaging/messaging.tokens";
import { PrismaService } from "../../core/infrastructure/persistence";

import {
  CheckDoubleVote,
  CheckEligibility,
  MarkVoteCast,
  ReconcilePendingVotes,
  RegisterOnlineVoting,
  type DoubleVoteCheckPort,
  type EligibilityCachePort,
  type RegistrationRepository,
  type RegistrationWindowRepository,
  type VoteCastRepository,
  type VoterRepository,
} from "./application";
import {
  RedisEligibilityCache,
  ELIGIBILITY_CACHE,
} from "./infrastructure/cache";
import {
  StubCentralPollingAdapter,
  StubCivilRegistryAdapter,
  CENTRAL_POLLING_PORT,
  CIVIL_REGISTRY_PORT,
} from "./infrastructure/external";
import {
  RedisProcessedEventRegistry,
  VoteSubmittedEventHandler,
  PROCESSED_EVENT_REGISTRY,
  VOTE_SUBMITTED_EVENT_HANDLER,
  type MarkVoteCastInvoker,
} from "./infrastructure/messaging";
import {
  PrismaRegistrationRepository,
  PrismaRegistrationWindowRepository,
  PrismaVoteCastRepository,
  PrismaVoterRepository,
} from "./infrastructure/persistence";
import {
  ReconciliationScheduler,
  RECONCILE_TRIGGER,
  RECONCILIATION_SCHEDULER,
  type ReconcileTrigger,
  type ReconciliationSchedulerOptions,
} from "./infrastructure/scheduler";
import {
  ReconciliationAdminController,
  VoterRegistrationController,
  DOUBLE_VOTE_CHECK_PORT,
  REGISTRATION_REPOSITORY,
  VOTE_CAST_REPOSITORY,
} from "./interface";

/** DI token for the raw ioredis client owned by this module. */
export const VOTER_REGISTRATION_REDIS = Symbol.for("election.voterRegistration.redis");

/** DI token for the unit-local VoterRepository binding. */
export const VOTER_REPOSITORY = Symbol.for("election.voterRegistration.voterRepository");

/** DI token for the unit-local RegistrationWindowRepository binding. */
export const REGISTRATION_WINDOW_REPOSITORY = Symbol.for(
  "election.voterRegistration.registrationWindowRepository",
);

/**
 * Default national-id hashing salt. Production MUST supply a real secret via
 * `forRoot({ nationalIdSalt })` (sourced from KMS / Secrets Manager); this
 * fallback only keeps dev/test self-contained.
 */
const DEFAULT_NATIONAL_ID_SALT = "voter-registration-dev-national-id-salt";

/** Options for {@link VoterRegistrationModule.forRoot}. */
export interface VoterRegistrationModuleOptions {
  /** Redis connection string (e.g. `@election/config` REDIS_URL). */
  readonly redisUrl?: string;
  /**
   * Pre-built ioredis client (tests / shared lifecycle). When provided,
   * `redisUrl` is ignored and this module does not own the client lifecycle.
   */
  readonly redisClient?: Redis;
  /** Salt used to derive the `nationalIdHash` (PDPA; from config / secrets). */
  readonly nationalIdSalt?: string;
  /** Reconciliation scheduler tuning (interval / lock TTL / runOnStart). */
  readonly schedulerOptions?: ReconciliationSchedulerOptions;
}

@Module({})
export class VoterRegistrationModule {
  static forRoot(options: VoterRegistrationModuleOptions = {}): DynamicModule {
    const nationalIdSalt = options.nationalIdSalt ?? DEFAULT_NATIONAL_ID_SALT;

    // -- Raw ioredis client (scheduler leader-lock + processed-event registry) -
    const redisProvider: Provider = {
      provide: VOTER_REGISTRATION_REDIS,
      useFactory: (): Redis =>
        options.redisClient ??
        new Redis(options.redisUrl ?? "redis://localhost:6379", {
          maxRetriesPerRequest: 2,
          lazyConnect: false,
        }),
    };

    // -- External ACL adapters (stub today; real REST/mTLS later — D3-1) ------
    const civilRegistryProvider: Provider = {
      provide: CIVIL_REGISTRY_PORT,
      useFactory: (): CivilRegistryPort => new StubCivilRegistryAdapter(),
    };

    const centralPollingProvider: Provider = {
      provide: CENTRAL_POLLING_PORT,
      useFactory: (): CentralPollingPort => new StubCentralPollingAdapter(),
    };

    // -- Eligibility cache (over the foundation CACHE_STORE, non-PII — D3-2) ---
    const eligibilityCacheProvider: Provider = {
      provide: ELIGIBILITY_CACHE,
      useFactory: (cache: CacheStore): EligibilityCachePort => new RedisEligibilityCache(cache),
      inject: [CACHE_STORE],
    };

    // -- Prisma repositories --------------------------------------------------
    const voterRepositoryProvider: Provider = {
      provide: VOTER_REPOSITORY,
      useFactory: (prisma: PrismaService): VoterRepository => new PrismaVoterRepository(prisma),
      inject: [PrismaService],
    };

    const registrationRepositoryProvider: Provider = {
      provide: REGISTRATION_REPOSITORY,
      useFactory: (prisma: PrismaService): RegistrationRepository =>
        new PrismaRegistrationRepository(prisma),
      inject: [PrismaService],
    };

    const voteCastRepositoryProvider: Provider = {
      provide: VOTE_CAST_REPOSITORY,
      useFactory: (prisma: PrismaService): VoteCastRepository =>
        new PrismaVoteCastRepository(prisma),
      inject: [PrismaService],
    };

    const registrationWindowRepositoryProvider: Provider = {
      provide: REGISTRATION_WINDOW_REPOSITORY,
      useFactory: (prisma: PrismaService): RegistrationWindowRepository =>
        new PrismaRegistrationWindowRepository(prisma),
      inject: [PrismaService],
    };

    // -- Use cases (built over bound ports + foundation cross-cutting ports) ---
    const checkEligibilityProvider: Provider = {
      provide: CheckEligibility,
      useFactory: (
        civilRegistry: CivilRegistryPort,
        eligibilityCache: EligibilityCachePort,
        voters: VoterRepository,
        clock: Clock,
      ) =>
        new CheckEligibility({
          civilRegistry,
          eligibilityCache,
          voters,
          clock,
          nationalIdSalt,
        }),
      inject: [CIVIL_REGISTRY_PORT, ELIGIBILITY_CACHE, VOTER_REPOSITORY, CLOCK],
    };

    const registerOnlineVotingProvider: Provider = {
      provide: RegisterOnlineVoting,
      useFactory: (
        checkEligibility: CheckEligibility,
        registrationWindows: RegistrationWindowRepository,
        registrations: RegistrationRepository,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) =>
        new RegisterOnlineVoting({
          checkEligibility,
          registrationWindows,
          registrations,
          eventBus,
          auditWriter,
          clock,
        }),
      inject: [
        CheckEligibility,
        REGISTRATION_WINDOW_REPOSITORY,
        REGISTRATION_REPOSITORY,
        EVENT_BUS,
        AUDIT_WRITER,
        CLOCK,
      ],
    };

    const markVoteCastProvider: Provider = {
      provide: MarkVoteCast,
      useFactory: (
        centralPolling: CentralPollingPort,
        voters: VoterRepository,
        voteCasts: VoteCastRepository,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) =>
        new MarkVoteCast({
          centralPolling,
          voters,
          voteCasts,
          eventBus,
          auditWriter,
          clock,
        }),
      inject: [
        CENTRAL_POLLING_PORT,
        VOTER_REPOSITORY,
        VOTE_CAST_REPOSITORY,
        EVENT_BUS,
        AUDIT_WRITER,
        CLOCK,
      ],
    };

    const reconcilePendingVotesProvider: Provider = {
      provide: ReconcilePendingVotes,
      useFactory: (
        centralPolling: CentralPollingPort,
        voters: VoterRepository,
        voteCasts: VoteCastRepository,
        auditWriter: AuditWriter,
        clock: Clock,
      ) =>
        new ReconcilePendingVotes({
          centralPolling,
          voters,
          voteCasts,
          auditWriter,
          clock,
        }),
      inject: [CENTRAL_POLLING_PORT, VOTER_REPOSITORY, VOTE_CAST_REPOSITORY, AUDIT_WRITER, CLOCK],
    };

    // -- Provided cross-unit sync port: DoubleVoteCheckPort (CheckDoubleVote) --
    const doubleVoteCheckProvider: Provider = {
      provide: DOUBLE_VOTE_CHECK_PORT,
      useFactory: (centralPolling: CentralPollingPort, voters: VoterRepository): DoubleVoteCheckPort =>
        new CheckDoubleVote({ centralPolling, voters }),
      inject: [CENTRAL_POLLING_PORT, VOTER_REPOSITORY],
    };

    // -- Reconciliation scheduler (leader-locked timer → ReconcilePendingVotes) -
    const reconcileTriggerProvider: Provider = {
      provide: RECONCILE_TRIGGER,
      useFactory: (reconcile: ReconcilePendingVotes): ReconcileTrigger => ({
        async reconcile(): Promise<void> {
          const result = await reconcile.execute({});
          if (result.isErr()) {
            throw result.error;
          }
        },
      }),
      inject: [ReconcilePendingVotes],
    };

    const schedulerProvider: Provider = {
      provide: RECONCILIATION_SCHEDULER,
      useFactory: (redis: Redis, trigger: ReconcileTrigger): ReconciliationScheduler =>
        new ReconciliationScheduler({
          redis,
          trigger,
          ...(options.schedulerOptions === undefined ? {} : { options: options.schedulerOptions }),
        }),
      inject: [VOTER_REGISTRATION_REDIS, RECONCILE_TRIGGER],
    };

    // -- crypto.vote.submitted consumer (idempotent → MarkVoteCast, D3-9) -----
    const processedRegistryProvider: Provider = {
      provide: PROCESSED_EVENT_REGISTRY,
      useFactory: (redis: Redis) => new RedisProcessedEventRegistry(redis),
      inject: [VOTER_REGISTRATION_REDIS],
    };

    const eventHandlerProvider: Provider = {
      provide: VOTE_SUBMITTED_EVENT_HANDLER,
      useFactory: (
        eventBus: EventBus,
        markVoteCast: MarkVoteCastInvoker,
        processed: RedisProcessedEventRegistry,
      ) => new VoteSubmittedEventHandler({ eventBus, markVoteCast, processed }),
      inject: [EVENT_BUS, MarkVoteCast, PROCESSED_EVENT_REGISTRY],
    };

    return {
      module: VoterRegistrationModule,
      controllers: [VoterRegistrationController, ReconciliationAdminController],
      providers: [
        redisProvider,
        civilRegistryProvider,
        centralPollingProvider,
        eligibilityCacheProvider,
        voterRepositoryProvider,
        registrationRepositoryProvider,
        voteCastRepositoryProvider,
        registrationWindowRepositoryProvider,
        checkEligibilityProvider,
        registerOnlineVotingProvider,
        markVoteCastProvider,
        reconcilePendingVotesProvider,
        doubleVoteCheckProvider,
        reconcileTriggerProvider,
        schedulerProvider,
        processedRegistryProvider,
        eventHandlerProvider,
      ],
      exports: [
        // Provided cross-unit sync port consumed by ballot-voting later (US-003).
        DOUBLE_VOTE_CHECK_PORT,
        // Re-exported for integration wiring / tests.
        CIVIL_REGISTRY_PORT,
        CENTRAL_POLLING_PORT,
        VOTE_CAST_REPOSITORY,
      ],
    };
  }
}
