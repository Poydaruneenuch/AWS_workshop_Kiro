/**
 * VoteCryptoModule — composition root for the vote-crypto unit
 * (modules/vote-crypto/vote-crypto.module.ts).
 *
 * Wires the Clean Architecture layers together at the only place the Dependency
 * Rule permits framework/IO + cross-layer assembly:
 *   - Ports → adapters (infrastructure):
 *       ELECTION_KEY_PROVIDER          → CachingElectionKeyProvider(StubElectionKeyProvider, CACHE_STORE)
 *                                        (ElectionKeyProviderPort — cache-aside over the dev stub, D3-8)
 *       ENCRYPTED_VOTE_LOG_REPOSITORY  → PrismaEncryptedVoteLogRepository
 *                                        (EncryptedVoteLogRepository — atomic vote + immutable-log append)
 *       BULLETIN_CHECKPOINT_REPOSITORY → PrismaBulletinCheckpointRepository
 *                                        (BulletinCheckpointRepository — published Merkle-root checkpoints)
 *       ENCRYPTED_VOTE_READER          → useExisting the log repo (EncryptedVoteReaderPort, for counting-results)
 *   - Use cases (application): SubmitEncryptedVote, GetElectionEncryptionKey,
 *     AppendBulletinCheckpoint, GetInclusionProof — built over the bound ports +
 *     the foundation cross-cutting ports (EVENT_BUS, AUDIT_WRITER, CLOCK).
 *   - Ballot hand-off (infrastructure): VOTE_CRYPTO_BALLOT_CONSUMER →
 *     VoteCryptoBallotConfirmationConsumer (ballot-voting's
 *     BallotConfirmationConsumerPort, D3-9), exported so ballot-voting can alias
 *     its BALLOT_CONFIRMATION_CONSUMER to it (useExisting) — replacing the Noop
 *     stub so a confirmed ballot now flows into SubmitEncryptedVote.
 *   - Controller (interface): {@link VoteCryptoController}.
 *
 * ## No reverse dependency on ballot-voting (avoid a circular module dep)
 * This module NEVER imports the ballot-voting module at runtime; it only
 * type-imports ballot-voting's `BallotConfirmationConsumerPort` + `SealedBallot`
 * (compile-time only) inside the already-built consumer adapter. ballot-voting
 * imports THIS module (the shared instance) so its `useExisting` alias resolves
 * the exported `VOTE_CRYPTO_BALLOT_CONSUMER` cross-module.
 *
 * Every provider is wired with `useFactory` + an explicit `inject` array
 * (metadata-free DI), keeping construction robust under vitest/esbuild — and,
 * critically, under the production `node dist/main.js` (tsc CommonJS) build.
 *
 * Register at the application root with `VoteCryptoModule.forRoot({ redisUrl,
 * voteTokenPepper })`. Requires the global PersistenceModule (PrismaService),
 * CacheModule (CACHE_STORE), MessagingModule (EVENT_BUS), AuditModule
 * (AUDIT_WRITER, CLOCK) and AuthModule (guards).
 */
import {
  Module,
  type DynamicModule,
  type ForwardReference,
  type InjectionToken,
  type Provider,
  type Type,
} from "@nestjs/common";
import type { AuditWriter, CacheStore, Clock, EventBus } from "@election/shared-types";

import { AUDIT_WRITER, CLOCK } from "../../core/infrastructure/audit/audit.tokens";
import { CACHE_STORE } from "../../core/infrastructure/cache/cache.tokens";
import { EVENT_BUS } from "../../core/infrastructure/messaging/messaging.tokens";
import { PrismaService } from "../../core/infrastructure/persistence";

import {
  AppendBulletinCheckpoint,
  GetElectionEncryptionKey,
  GetInclusionProof,
  SubmitEncryptedVote,
  type BulletinCheckpointRepository,
  type ElectionKeyProviderPort,
  type EncryptedVoteLogRepository,
} from "./application";
import { CachingElectionKeyProvider } from "./infrastructure/cache";
import {
  ELECTION_KEY_PROVIDER,
  StubElectionKeyProvider,
} from "./infrastructure/key-provider";
import {
  PrismaBulletinCheckpointRepository,
  PrismaEncryptedVoteLogRepository,
} from "./infrastructure/persistence";
import {
  VOTE_CRYPTO_BALLOT_CONSUMER,
  VoteCryptoBallotConfirmationConsumer,
  ElectionConfigCandidateOrdering,
  type OrderingCandidateSource,
  type OrderingCandidateView,
} from "./infrastructure/ballot-handoff";
import { VoteCryptoController } from "./interface";

/** DI token for the unit-local EncryptedVoteLogRepository binding. */
export const ENCRYPTED_VOTE_LOG_REPOSITORY = Symbol.for(
  "election.voteCrypto.encryptedVoteLogRepository",
);

/** DI token for the unit-local BulletinCheckpointRepository binding. */
export const BULLETIN_CHECKPOINT_REPOSITORY = Symbol.for(
  "election.voteCrypto.bulletinCheckpointRepository",
);

/**
 * DI token for the provided-for-downstream EncryptedVoteReaderPort. Bound
 * (`useExisting`) to the SAME PrismaEncryptedVoteLogRepository instance — that
 * adapter implements BOTH ports — and exported for counting-results.
 */
export const ENCRYPTED_VOTE_READER = Symbol.for(
  "election.voteCrypto.encryptedVoteReader",
);

/**
 * DI token for the (optional) MJ-3 candidate-ordering provider built over an
 * external candidate source. Bound only when {@link VoteCryptoModuleOptions.indicatorVector}
 * is enabled; injected into the ballot-confirmation consumer.
 */
export const CANDIDATE_ORDERING = Symbol.for("election.voteCrypto.candidateOrdering");

/** A NestJS module reference usable in a dynamic module's `imports`. */
type ModuleImport =
  | Type<unknown>
  | DynamicModule
  | Promise<DynamicModule>
  | ForwardReference;

/** Options for {@link VoteCryptoModule.forRoot}. */
export interface VoteCryptoModuleOptions {
  /** Redis connection string — accepted for parity with the sibling modules. */
  readonly redisUrl?: string;
  /**
   * Secret pepper for the anonymous, one-way `voteToken` HMAC (US-012). Derived
   * inline at the app root (domain-separated from the JWT signing key) for
   * dev/test; sourced from Secrets Manager in production.
   */
  readonly voteTokenPepper: string;
  /**
   * D3-3 ELECTION-KEY-PROVIDER SWAP (additive, optional). The shared dynamic
   * module instance that PROVIDES + EXPORTS the real election key provider
   * (counting-results' `TrustedDealerKeyLifecycle`). When supplied together with
   * {@link electionKeyProviderToken}, it is imported here and the unit's
   * `ELECTION_KEY_PROVIDER` resolves (cache-aside) to that external provider —
   * REPLACING the dev {@link StubElectionKeyProvider}. When omitted (the
   * default), the dev stub is kept (backward-compatible — existing behaviour /
   * tests unchanged).
   */
  readonly electionKeyProviderModule?: ModuleImport;
  /** Exported token of the external election key provider (e.g. `COUNTING_ELECTION_KEY_PROVIDER`). */
  readonly electionKeyProviderToken?: InjectionToken;
  /**
   * MJ-3 INDICATOR-VECTOR ENABLEMENT (additive, optional). The shared dynamic
   * module instance that PROVIDES + EXPORTS a candidate source (election-admin's
   * `ELECTION_CONFIG_QUERY`). Imported here so the candidate-ordering provider
   * can resolve {@link candidateOrderingSourceToken} cross-module. Required when
   * {@link indicatorVector} is enabled.
   */
  readonly candidateOrderingModule?: ModuleImport;
  /** Exported token of the candidate source (e.g. election-admin `ELECTION_CONFIG_QUERY`). */
  readonly candidateOrderingSourceToken?: InjectionToken;
  /**
   * When `true`, the ballot-confirmation consumer encodes each confirmed ballot
   * as per-candidate 0/1 INDICATOR VECTORS (MJ-3) aligned to candidate-number
   * order via the candidate ordering. Default `false` preserves the legacy
   * candidate-derived-integer encoding exactly (backward-compatible).
   */
  readonly indicatorVector?: boolean;
}

@Module({})
export class VoteCryptoModule {
  static forRoot(options: VoteCryptoModuleOptions): DynamicModule {
    // -- ELECTION_KEY_PROVIDER → cache-aside over the dev stub (D3-8), OR over
    //    the external real key provider when supplied (D3-3 swap) -------------
    const keyProviderProvider: Provider =
      options.electionKeyProviderToken === undefined
        ? {
            provide: ELECTION_KEY_PROVIDER,
            useFactory: (cache: CacheStore): ElectionKeyProviderPort =>
              new CachingElectionKeyProvider(new StubElectionKeyProvider(), cache),
            inject: [CACHE_STORE],
          }
        : {
            provide: ELECTION_KEY_PROVIDER,
            // Cache-aside over the EXTERNAL provider (counting-results'
            // TrustedDealerKeyLifecycle), replacing the dev stub (D3-3). The
            // threshold key is immutable per election, so caching stays correct.
            useFactory: (
              cache: CacheStore,
              external: ElectionKeyProviderPort,
            ): ElectionKeyProviderPort => new CachingElectionKeyProvider(external, cache),
            inject: [CACHE_STORE, options.electionKeyProviderToken],
          };

    // -- Prisma repositories ---------------------------------------------------
    const voteLogRepositoryProvider: Provider = {
      provide: ENCRYPTED_VOTE_LOG_REPOSITORY,
      useFactory: (prisma: PrismaService): EncryptedVoteLogRepository =>
        new PrismaEncryptedVoteLogRepository(prisma),
      inject: [PrismaService],
    };

    const checkpointRepositoryProvider: Provider = {
      provide: BULLETIN_CHECKPOINT_REPOSITORY,
      useFactory: (prisma: PrismaService): BulletinCheckpointRepository =>
        new PrismaBulletinCheckpointRepository(prisma),
      inject: [PrismaService],
    };

    // -- EncryptedVoteReaderPort → the SAME log-repo instance (provided to
    //    counting-results). The adapter implements both ports. ----------------
    const voteReaderProvider: Provider = {
      provide: ENCRYPTED_VOTE_READER,
      useExisting: ENCRYPTED_VOTE_LOG_REPOSITORY,
    };

    // -- Use cases (built over bound ports + foundation cross-cutting ports) ---
    const submitEncryptedVoteProvider: Provider = {
      provide: SubmitEncryptedVote,
      useFactory: (
        keyProvider: ElectionKeyProviderPort,
        voteLog: EncryptedVoteLogRepository,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new SubmitEncryptedVote({ keyProvider, voteLog, eventBus, auditWriter, clock }),
      inject: [ELECTION_KEY_PROVIDER, ENCRYPTED_VOTE_LOG_REPOSITORY, EVENT_BUS, AUDIT_WRITER, CLOCK],
    };

    const getElectionEncryptionKeyProvider: Provider = {
      provide: GetElectionEncryptionKey,
      useFactory: (keyProvider: ElectionKeyProviderPort) =>
        new GetElectionEncryptionKey({ keyProvider }),
      inject: [ELECTION_KEY_PROVIDER],
    };

    const appendBulletinCheckpointProvider: Provider = {
      provide: AppendBulletinCheckpoint,
      useFactory: (
        voteLog: EncryptedVoteLogRepository,
        checkpoints: BulletinCheckpointRepository,
        clock: Clock,
      ) => new AppendBulletinCheckpoint({ voteLog, checkpoints, clock }),
      inject: [ENCRYPTED_VOTE_LOG_REPOSITORY, BULLETIN_CHECKPOINT_REPOSITORY, CLOCK],
    };

    const getInclusionProofProvider: Provider = {
      provide: GetInclusionProof,
      useFactory: (voteLog: EncryptedVoteLogRepository) =>
        new GetInclusionProof({ voteLog }),
      inject: [ENCRYPTED_VOTE_LOG_REPOSITORY],
    };

    // -- Ballot hand-off consumer (replaces ballot-voting's Noop stub, D3-9) ---
    const pepper = new TextEncoder().encode(options.voteTokenPepper);
    const indicatorVector = options.indicatorVector ?? false;

    // MJ-3: when indicator-vector encoding is enabled, build the candidate
    // ordering over the external candidate source (election-admin's
    // ELECTION_CONFIG_QUERY). The source is adapted to the structural ordering
    // shape so this module needs NO compile-time dependency on election-admin.
    let orderingProvider: Provider | undefined;
    if (indicatorVector) {
      if (options.candidateOrderingSourceToken === undefined) {
        throw new Error(
          "VoteCryptoModule.forRoot: candidateOrderingSourceToken is required when indicatorVector is enabled",
        );
      }
      orderingProvider = {
        provide: CANDIDATE_ORDERING,
        useFactory: (source: ExternalCandidateSource) =>
          new ElectionConfigCandidateOrdering(adaptCandidateSource(source)),
        inject: [options.candidateOrderingSourceToken],
      };
    }

    const ballotConsumerProvider: Provider = indicatorVector
      ? {
          provide: VOTE_CRYPTO_BALLOT_CONSUMER,
          useFactory: (
            submitEncryptedVote: SubmitEncryptedVote,
            keyProvider: ElectionKeyProviderPort,
            candidateOrdering: ElectionConfigCandidateOrdering,
          ) =>
            new VoteCryptoBallotConfirmationConsumer({
              submitEncryptedVote,
              keyProvider,
              pepper,
              indicatorVector: true,
              candidateOrdering,
            }),
          inject: [SubmitEncryptedVote, ELECTION_KEY_PROVIDER, CANDIDATE_ORDERING],
        }
      : {
          provide: VOTE_CRYPTO_BALLOT_CONSUMER,
          useFactory: (
            submitEncryptedVote: SubmitEncryptedVote,
            keyProvider: ElectionKeyProviderPort,
          ) =>
            new VoteCryptoBallotConfirmationConsumer({
              submitEncryptedVote,
              keyProvider,
              pepper,
            }),
          inject: [SubmitEncryptedVote, ELECTION_KEY_PROVIDER],
        };

    return {
      module: VoteCryptoModule,
      imports: [
        ...(options.electionKeyProviderModule === undefined
          ? []
          : [options.electionKeyProviderModule]),
        ...(options.candidateOrderingModule === undefined
          ? []
          : [options.candidateOrderingModule]),
      ],
      controllers: [VoteCryptoController],
      providers: [
        keyProviderProvider,
        voteLogRepositoryProvider,
        checkpointRepositoryProvider,
        voteReaderProvider,
        submitEncryptedVoteProvider,
        getElectionEncryptionKeyProvider,
        appendBulletinCheckpointProvider,
        getInclusionProofProvider,
        ...(orderingProvider === undefined ? [] : [orderingProvider]),
        ballotConsumerProvider,
      ],
      // Export the ballot consumer (so ballot-voting can alias it), the
      // provided-for-downstream encrypted-vote reader + the inclusion-proof use
      // case (both consumed by counting-results' cross-unit bindings).
      exports: [VOTE_CRYPTO_BALLOT_CONSUMER, ENCRYPTED_VOTE_READER, GetInclusionProof],
    };
  }
}

/** Minimal structural candidate row read from the external source (MJ-3). */
interface ExternalCandidateRow {
  readonly candidateId: string;
  /** Ballot type — a string ("GOVERNOR" / "COUNCIL"); election-admin's enum fits. */
  readonly ballotType: string;
  readonly districtCode: string | null;
  readonly number: number;
}

/** Minimal structural candidate source (election-admin's ElectionConfigQueryPort fits). */
interface ExternalCandidateSource {
  getCandidates(districtCode: string): Promise<readonly ExternalCandidateRow[]>;
}

/**
 * Adapts an external candidate source (election-admin's `ELECTION_CONFIG_QUERY`)
 * to the vote-crypto {@link OrderingCandidateSource} shape — narrowing the
 * ballot type to the `"GOVERNOR" | "COUNCIL"` union the ordering expects —
 * without importing election-admin types (structural only).
 */
function adaptCandidateSource(source: ExternalCandidateSource): OrderingCandidateSource {
  return {
    async getCandidates(districtCode: string): Promise<readonly OrderingCandidateView[]> {
      const candidates = await source.getCandidates(districtCode);
      return candidates.map((c) => ({
        candidateId: c.candidateId,
        ballotType: c.ballotType === "GOVERNOR" ? "GOVERNOR" : "COUNCIL",
        districtCode: c.districtCode,
        number: c.number,
      }));
    },
  };
}
