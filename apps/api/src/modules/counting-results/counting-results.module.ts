/**
 * CountingResultsModule — composition root for the counting-results unit
 * (modules/counting-results/counting-results.module.ts).
 *
 * Wires the Clean Architecture layers together at the only place the Dependency
 * Rule permits framework/IO + cross-layer assembly:
 *   - Ports → adapters (infrastructure):
 *       TALLY_RESULT_REPOSITORY        → PrismaTallyResultRepository (over PrismaService + UnitOfWork)
 *       KEY_SHARE_REPOSITORY           → PrismaKeyShareRepository
 *       ELECTION_KEY_LIFECYCLE         → TrustedDealerKeyLifecycle (from the shared key-provider module)
 *       ENCRYPTED_VOTE_READER_BINDING  → VoteCryptoEncryptedVoteReaderBinding (wraps vote-crypto ENCRYPTED_VOTE_READER)
 *       VOTE_INCLUSION_PROOF_BINDING   → VoteCryptoInclusionProofBinding       (wraps vote-crypto GetInclusionProof)
 *       ELECTION_CONFIG_QUERY_BINDING  → ElectionAdminConfigQueryBinding       (wraps election-admin ELECTION_CONFIG_QUERY)
 *       PROCESSED_EVENT_REGISTRY       → CacheStoreProcessedEventRegistry      (durable, foundation CACHE_STORE → Redis)
 *       POLL_CLOSED_CONSUMER           → PollClosedConsumer (admin.poll.closed → TallySession READY; onModuleInit/Destroy)
 *       RESULTS_QUERY_PORT             → TallyResultsQuery  (provided-for-downstream, public-dashboard)
 *   - Use cases (application): SubmitDecryptionKeyShare, TallyVotes, PublishResults,
 *     GetResults, VerifyVoteInclusion — built over the bound ports + the
 *     foundation cross-cutting ports (EVENT_BUS, AUDIT_WRITER, CLOCK).
 *   - Controller (interface): {@link CountingResultsController}.
 *
 * ## Cross-unit wiring + circular-dependency resolution (D3-3 / MJ-3)
 * counting-results CONSUMES vote-crypto (`ENCRYPTED_VOTE_READER` +
 * `GetInclusionProof`) AND PROVIDES vote-crypto its election key provider
 * (`COUNTING_ELECTION_KEY_PROVIDER`) plus the candidate ordering used for the
 * MJ-3 indicator-vector encoding — a potential module cycle.
 *
 * The cycle is broken WITHOUT Nest `forwardRef` by extracting the key provider
 * into a small, leaf {@link CountingResultsKeyProviderModule} that depends ONLY
 * on the foundation (PrismaService + CRYPTO_SERVICE). At the app root:
 *   - the key-provider module is built once and shared by reference;
 *   - vote-crypto imports it (+ election-admin) and aliases its
 *     `ELECTION_KEY_PROVIDER` → `COUNTING_ELECTION_KEY_PROVIDER`, never importing
 *     counting-results;
 *   - counting-results imports vote-crypto + election-admin + the SAME
 *     key-provider instance.
 * So the dependency graph is acyclic: key-provider (leaf) ← vote-crypto ←
 * counting-results, with election-admin a shared leaf — exactly the
 * shared-instance ordering app.module already uses for election-admin / vote-crypto.
 *
 * Every provider is wired with `useFactory` + an explicit `inject` array
 * (metadata-free DI), keeping construction robust under vitest/esbuild — and,
 * critically, under the production `node dist/main.js` (tsc CommonJS) build.
 *
 * Register at the application root with `CountingResultsModule.forRoot({
 * electionAdminModule, voteCryptoModule, keyProviderModule })`. Requires the
 * global PersistenceModule (PrismaService, PrismaUnitOfWork), CacheModule
 * (CACHE_STORE), MessagingModule (EVENT_BUS), AuditModule (AUDIT_WRITER, CLOCK),
 * LoggingModule (LOGGER), CryptoModule (CRYPTO_SERVICE) and AuthModule (guards).
 */
import {
  Module,
  type DynamicModule,
  type ForwardReference,
  type Provider,
  type Type,
} from "@nestjs/common";
import type {
  AuditWriter,
  CacheStore,
  Clock,
  CryptoService,
  EventBus,
  Logger,
} from "@election/shared-types";

import { AUDIT_WRITER, CLOCK } from "../../core/infrastructure/audit/audit.tokens";
import { CACHE_STORE } from "../../core/infrastructure/cache/cache.tokens";
import { CRYPTO_SERVICE } from "../../core/infrastructure/crypto";
import { LOGGER } from "../../core/infrastructure/logging/logging.tokens";
import { EVENT_BUS } from "../../core/infrastructure/messaging/messaging.tokens";
import type { ProcessedEventRegistry } from "../../core/infrastructure/messaging";
import { PrismaService, PrismaUnitOfWork } from "../../core/infrastructure/persistence";

import {
  GetResults,
  PublishResults,
  SubmitDecryptionKeyShare,
  TallyResultsQuery,
  TallyVotes,
  VerifyVoteInclusion,
  type ElectionConfigQueryPort,
  type ElectionKeyLifecyclePort,
  type EncryptedVoteReaderPort,
  type KeyShareRepository,
  type TallyResultRepository,
  type VoteInclusionProofPort,
} from "./application";
import {
  KEY_SHARE_REPOSITORY,
  PrismaKeyShareRepository,
  PrismaTallyResultRepository,
  TALLY_RESULT_REPOSITORY,
} from "./infrastructure/persistence";
import {
  COUNTING_ELECTION_KEY_PROVIDER,
  ELECTION_KEY_LIFECYCLE,
  ELECTION_THRESHOLD_KEY_STORE,
  PrismaElectionThresholdKeyStore,
  TrustedDealerKeyLifecycle,
  type ElectionThresholdKeyStore,
} from "./infrastructure/key-lifecycle";
import {
  ELECTION_CONFIG_QUERY_BINDING,
  ENCRYPTED_VOTE_READER_BINDING,
  ElectionAdminConfigQueryBinding,
  VOTE_INCLUSION_PROOF_BINDING,
  VoteCryptoEncryptedVoteReaderBinding,
  VoteCryptoInclusionProofBinding,
} from "./infrastructure/bindings";
import {
  POLL_CLOSED_CONSUMER,
  PROCESSED_EVENT_REGISTRY,
  PollClosedConsumer,
} from "./infrastructure/messaging";
import { CountingResultsController } from "./interface";

// Cross-unit provided tokens / use cases consumed by the bindings. These are
// compile-time token/class imports only; the providing module INSTANCES are
// imported by reference at runtime (passed via the forRoot options), so there is
// no JS require cycle (vote-crypto / election-admin do not import this unit).
import { ENCRYPTED_VOTE_READER } from "../vote-crypto/vote-crypto.module";
import {
  GetInclusionProof,
  type EncryptedVoteReaderPort as VoteCryptoEncryptedVoteReaderPort,
} from "../vote-crypto/application";
import { ELECTION_CONFIG_QUERY } from "../election-admin/interface";
import type { ElectionConfigQueryPort as EaElectionConfigQueryPort } from "../election-admin/application";

/**
 * Token bound to counting-results' provided-for-downstream `ResultsQueryPort`
 * impl ({@link TallyResultsQuery}). Exported for public-dashboard (US-014).
 */
export const RESULTS_QUERY_PORT = Symbol.for("election.countingResults.resultsQueryPort");

/** A NestJS module reference usable in a dynamic module's `imports`. */
type ModuleImport =
  | Type<unknown>
  | DynamicModule
  | Promise<DynamicModule>
  | ForwardReference;

/**
 * Durable {@link ProcessedEventRegistry} over the foundation {@link CacheStore}
 * (Redis-backed in production). Used by the {@link PollClosedConsumer} for
 * eventId-keyed dedupe across instances/restarts (defence in depth on top of the
 * durable `loadSession` idempotency). Keyed by an opaque eventId — never PII.
 */
export class CacheStoreProcessedEventRegistry implements ProcessedEventRegistry {
  /** ~7 day TTL — long enough to outlive at-least-once redelivery windows. */
  private static readonly TTL_SECONDS = 7 * 24 * 60 * 60;
  private static readonly KEY_PREFIX = "cr:processed:poll-closed:";

  constructor(private readonly cache: CacheStore) {}

  async has(eventId: string): Promise<boolean> {
    return (await this.cache.get<string>(this.keyOf(eventId))) !== null;
  }

  async add(eventId: string): Promise<void> {
    await this.cache.set(this.keyOf(eventId), "1", {
      ttlSeconds: CacheStoreProcessedEventRegistry.TTL_SECONDS,
    });
  }

  private keyOf(eventId: string): string {
    return `${CacheStoreProcessedEventRegistry.KEY_PREFIX}${eventId}`;
  }
}

/**
 * CountingResultsKeyProviderModule — the small, leaf module that PROVIDES the
 * interim trusted-dealer threshold key (D3-3). It depends ONLY on the foundation
 * (PrismaService + CRYPTO_SERVICE), so both vote-crypto (key-provider swap) and
 * counting-results (key lifecycle) can import the SAME instance by reference
 * without forming a module cycle.
 *
 *   COUNTING_ELECTION_KEY_PROVIDER → TrustedDealerKeyLifecycle (ElectionKeyProviderPort, provided to vote-crypto)
 *   ELECTION_KEY_LIFECYCLE         → useExisting the same instance (ElectionKeyLifecyclePort, consumed here)
 *   ELECTION_THRESHOLD_KEY_STORE   → PrismaElectionThresholdKeyStore (persistence seam)
 */
@Module({})
export class CountingResultsKeyProviderModule {
  static forRoot(): DynamicModule {
    const storeProvider: Provider = {
      provide: ELECTION_THRESHOLD_KEY_STORE,
      useFactory: (prisma: PrismaService): ElectionThresholdKeyStore =>
        new PrismaElectionThresholdKeyStore(prisma),
      inject: [PrismaService],
    };

    // The single TrustedDealerKeyLifecycle instance — implements BOTH the
    // ElectionKeyProviderPort (provided to vote-crypto) and the
    // ElectionKeyLifecyclePort (consumed by counting-results' use cases).
    const keyProviderProvider: Provider = {
      provide: COUNTING_ELECTION_KEY_PROVIDER,
      useFactory: (store: ElectionThresholdKeyStore, crypto: CryptoService) =>
        new TrustedDealerKeyLifecycle({ store, crypto }),
      inject: [ELECTION_THRESHOLD_KEY_STORE, CRYPTO_SERVICE],
    };

    const lifecycleAlias: Provider = {
      provide: ELECTION_KEY_LIFECYCLE,
      useExisting: COUNTING_ELECTION_KEY_PROVIDER,
    };

    return {
      module: CountingResultsKeyProviderModule,
      providers: [storeProvider, keyProviderProvider, lifecycleAlias],
      exports: [
        COUNTING_ELECTION_KEY_PROVIDER,
        ELECTION_KEY_LIFECYCLE,
        ELECTION_THRESHOLD_KEY_STORE,
      ],
    };
  }
}

/** Options for {@link CountingResultsModule.forRoot}. */
export interface CountingResultsModuleOptions {
  /** Redis connection string — accepted for parity with the sibling modules. */
  readonly redisUrl?: string;
  /**
   * The election-admin dynamic module instance (the SAME object the app root
   * registers). Imported so the `ELECTION_CONFIG_QUERY` binding resolves
   * election-admin's exported provider cross-module. Callers MUST pass it.
   */
  readonly electionAdminModule?: ModuleImport;
  /**
   * The vote-crypto dynamic module instance (the SAME object the app root
   * registers). Imported so the `ENCRYPTED_VOTE_READER` + `GetInclusionProof`
   * bindings resolve vote-crypto's exported providers cross-module. Callers MUST
   * pass it.
   */
  readonly voteCryptoModule?: ModuleImport;
  /**
   * The shared {@link CountingResultsKeyProviderModule} instance (the SAME object
   * the app root registers + vote-crypto imports). Imported so the
   * `ELECTION_KEY_LIFECYCLE` token resolves. Callers MUST pass it.
   */
  readonly keyProviderModule?: ModuleImport;
}

@Module({})
export class CountingResultsModule {
  static forRoot(options: CountingResultsModuleOptions = {}): DynamicModule {
    // -- Prisma repositories --------------------------------------------------
    const tallyRepositoryProvider: Provider = {
      provide: TALLY_RESULT_REPOSITORY,
      useFactory: (prisma: PrismaService, uow: PrismaUnitOfWork): TallyResultRepository =>
        new PrismaTallyResultRepository(prisma, uow),
      inject: [PrismaService, PrismaUnitOfWork],
    };

    const keyShareRepositoryProvider: Provider = {
      provide: KEY_SHARE_REPOSITORY,
      useFactory: (prisma: PrismaService): KeyShareRepository =>
        new PrismaKeyShareRepository(prisma),
      inject: [PrismaService],
    };

    // -- Cross-unit consumer bindings (wrap upstream provided ports) ----------
    const voteReaderBindingProvider: Provider = {
      provide: ENCRYPTED_VOTE_READER_BINDING,
      useFactory: (upstream: VoteCryptoEncryptedVoteReaderPort): EncryptedVoteReaderPort =>
        new VoteCryptoEncryptedVoteReaderBinding(upstream),
      inject: [ENCRYPTED_VOTE_READER],
    };

    const inclusionBindingProvider: Provider = {
      provide: VOTE_INCLUSION_PROOF_BINDING,
      useFactory: (inclusion: GetInclusionProof): VoteInclusionProofPort =>
        new VoteCryptoInclusionProofBinding(inclusion),
      inject: [GetInclusionProof],
    };

    const configQueryBindingProvider: Provider = {
      provide: ELECTION_CONFIG_QUERY_BINDING,
      useFactory: (upstream: EaElectionConfigQueryPort): ElectionConfigQueryPort =>
        new ElectionAdminConfigQueryBinding(upstream),
      inject: [ELECTION_CONFIG_QUERY],
    };

    // -- Durable processed-event registry (foundation CACHE_STORE → Redis) ----
    const processedRegistryProvider: Provider = {
      provide: PROCESSED_EVENT_REGISTRY,
      useFactory: (cache: CacheStore): ProcessedEventRegistry =>
        new CacheStoreProcessedEventRegistry(cache),
      inject: [CACHE_STORE],
    };

    // -- admin.poll.closed consumer (READY session; EventBus lifecycle) -------
    const pollClosedConsumerProvider: Provider = {
      provide: POLL_CLOSED_CONSUMER,
      useFactory: (
        eventBus: EventBus,
        keyLifecycle: ElectionKeyLifecyclePort,
        repository: TallyResultRepository,
        clock: Clock,
        processed: ProcessedEventRegistry,
        logger: Logger,
      ) =>
        new PollClosedConsumer({ eventBus, keyLifecycle, repository, clock, processed, logger }),
      inject: [
        EVENT_BUS,
        ELECTION_KEY_LIFECYCLE,
        TALLY_RESULT_REPOSITORY,
        CLOCK,
        PROCESSED_EVENT_REGISTRY,
        LOGGER,
      ],
    };

    // -- Use cases (built over bound ports + foundation cross-cutting ports) --
    const submitKeyShareProvider: Provider = {
      provide: SubmitDecryptionKeyShare,
      useFactory: (
        results: TallyResultRepository,
        keyShares: KeyShareRepository,
        keyLifecycle: ElectionKeyLifecyclePort,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new SubmitDecryptionKeyShare({ results, keyShares, keyLifecycle, auditWriter, clock }),
      inject: [
        TALLY_RESULT_REPOSITORY,
        KEY_SHARE_REPOSITORY,
        ELECTION_KEY_LIFECYCLE,
        AUDIT_WRITER,
        CLOCK,
      ],
    };

    const tallyVotesProvider: Provider = {
      provide: TallyVotes,
      useFactory: (
        results: TallyResultRepository,
        keyShares: KeyShareRepository,
        voteReader: EncryptedVoteReaderPort,
        configQuery: ElectionConfigQueryPort,
        keyLifecycle: ElectionKeyLifecyclePort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) =>
        new TallyVotes({
          results,
          keyShares,
          voteReader,
          configQuery,
          keyLifecycle,
          eventBus,
          auditWriter,
          clock,
        }),
      inject: [
        TALLY_RESULT_REPOSITORY,
        KEY_SHARE_REPOSITORY,
        ENCRYPTED_VOTE_READER_BINDING,
        ELECTION_CONFIG_QUERY_BINDING,
        ELECTION_KEY_LIFECYCLE,
        EVENT_BUS,
        AUDIT_WRITER,
        CLOCK,
      ],
    };

    const publishResultsProvider: Provider = {
      provide: PublishResults,
      useFactory: (
        results: TallyResultRepository,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new PublishResults({ results, eventBus, auditWriter, clock }),
      inject: [TALLY_RESULT_REPOSITORY, EVENT_BUS, AUDIT_WRITER, CLOCK],
    };

    const getResultsProvider: Provider = {
      provide: GetResults,
      useFactory: (results: TallyResultRepository) => new GetResults({ results }),
      inject: [TALLY_RESULT_REPOSITORY],
    };

    const verifyVoteInclusionProvider: Provider = {
      provide: VerifyVoteInclusion,
      useFactory: (inclusion: VoteInclusionProofPort, results: TallyResultRepository) =>
        new VerifyVoteInclusion({ inclusion, results }),
      inject: [VOTE_INCLUSION_PROOF_BINDING, TALLY_RESULT_REPOSITORY],
    };

    // -- Provided-for-downstream ResultsQueryPort (public-dashboard) ----------
    const resultsQueryProvider: Provider = {
      provide: RESULTS_QUERY_PORT,
      useFactory: (results: TallyResultRepository) => new TallyResultsQuery(results),
      inject: [TALLY_RESULT_REPOSITORY],
    };

    return {
      module: CountingResultsModule,
      imports: [
        ...(options.keyProviderModule === undefined ? [] : [options.keyProviderModule]),
        ...(options.voteCryptoModule === undefined ? [] : [options.voteCryptoModule]),
        ...(options.electionAdminModule === undefined ? [] : [options.electionAdminModule]),
      ],
      controllers: [CountingResultsController],
      providers: [
        tallyRepositoryProvider,
        keyShareRepositoryProvider,
        voteReaderBindingProvider,
        inclusionBindingProvider,
        configQueryBindingProvider,
        processedRegistryProvider,
        pollClosedConsumerProvider,
        submitKeyShareProvider,
        tallyVotesProvider,
        publishResultsProvider,
        getResultsProvider,
        verifyVoteInclusionProvider,
        resultsQueryProvider,
      ],
      // Provided-for-downstream: public-dashboard reads published results here.
      exports: [RESULTS_QUERY_PORT],
    };
  }
}
