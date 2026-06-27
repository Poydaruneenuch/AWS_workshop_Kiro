/**
 * BallotVotingModule — composition root for the ballot-voting unit
 * (modules/ballot-voting/ballot-voting.module.ts).
 *
 * Wires the Clean Architecture layers together at the only place the Dependency
 * Rule permits framework/IO + cross-layer assembly:
 *   - Ports → adapters (infrastructure):
 *       BALLOT_DRAFT_STORE            → RedisBallotDraftStore        (BallotDraftPort, over the foundation CACHE_STORE — D3-2)
 *       BALLOT_SESSION_REPOSITORY     → PrismaBallotSessionRepository (BallotSessionRepository, unique(voterId, electionId))
 *       VOTING_RECEIPT_REPOSITORY     → PrismaVotingReceiptRepository (VotingReceiptRepository)
 *       SEALED_BALLOT_REPOSITORY      → PrismaSealedBallotRepository  (SealedBallotRepository)
 *       BALLOT_CONFIRMATION_CONSUMER  → NoopBallotConfirmationConsumer (BallotConfirmationConsumerPort stub — D3-5)
 *       ELECTION_CONFIG_QUERY         → election-admin's provided port (aliased via electionConfigQueryBinding, useExisting — D3-3)
 *       BALLOT_VOTER_CONTEXT          → PrismaBallotVoterContext       (edge district-context read for LoadBallot)
 *   - Use cases (application): LoadBallot, SelectChoices, ReviewBallot,
 *     ConfirmBallot, GetReceipt — built over the bound ports + the foundation
 *     cross-cutting ports (EVENT_BUS, AUDIT_WRITER, CLOCK).
 *   - Controller (interface): {@link BallotController}.
 *
 * ## Cross-unit ELECTION_CONFIG_QUERY (D3-3)
 * The `electionConfigQueryBinding()` provider aliases this unit's local
 * `ELECTION_CONFIG_QUERY` token to election-admin's exported
 * `ELECTION_ADMIN_CONFIG_QUERY` via `useExisting`. For that alias to resolve,
 * the providing module (ElectionAdminModule, which exports ELECTION_CONFIG_QUERY)
 * must be visible to this module's injector. Sibling modules registered in the
 * app root do NOT share exports automatically, so this module IMPORTS the same
 * ElectionAdminModule dynamic-module instance the app root registers — passed in
 * as `options.electionAdminModule`. Reusing the identical module object keeps it
 * a single instance (Nest dedupes by module token), so election-admin's
 * controllers/scheduler are not duplicated.
 *
 * The {@link RedisBallotDraftStore} reuses the foundation `CACHE_STORE` (a global
 * export); this unit owns no raw Redis client.
 *
 * Every provider is wired with `useFactory` + an explicit `inject` array
 * (metadata-free DI), keeping construction robust under vitest/esbuild — and,
 * critically, under the production `node dist/main.js` (tsc CommonJS) build,
 * where nothing pulls vitest into the runtime path.
 *
 * Register at the application root with `BallotVotingModule.forRoot({ redisUrl,
 * electionAdminModule })`. Requires the global PersistenceModule (PrismaService),
 * CacheModule (CACHE_STORE), MessagingModule (EVENT_BUS), AuditModule
 * (AUDIT_WRITER, CLOCK) and AuthModule (guards).
 */
import {
  Module,
  type DynamicModule,
  type ForwardReference,
  type Provider,
  type Type,
} from "@nestjs/common";
import type { AuditWriter, CacheStore, Clock, EventBus } from "@election/shared-types";

import { AUDIT_WRITER, CLOCK } from "../../core/infrastructure/audit/audit.tokens";
import { CACHE_STORE } from "../../core/infrastructure/cache/cache.tokens";
import { EVENT_BUS } from "../../core/infrastructure/messaging/messaging.tokens";
import { PrismaService } from "../../core/infrastructure/persistence";

import {
  ConfirmBallot,
  GetReceipt,
  LoadBallot,
  ReviewBallot,
  SelectChoices,
  type BallotConfirmationConsumerPort,
  type BallotDraftPort,
  type BallotSessionRepository,
  type ElectionConfigQueryPort,
  type SealedBallotRepository,
  type VotingReceiptRepository,
} from "./application";
import { BALLOT_DRAFT_STORE, RedisBallotDraftStore } from "./infrastructure/cache";
import {
  BALLOT_CONFIRMATION_CONSUMER,
  ELECTION_CONFIG_QUERY,
  NoopBallotConfirmationConsumer,
  electionConfigQueryBinding,
} from "./infrastructure/crypto-handoff";
import {
  PrismaBallotSessionRepository,
  PrismaSealedBallotRepository,
  PrismaVotingReceiptRepository,
} from "./infrastructure/persistence";
import {
  BallotController,
  BALLOT_VOTER_CONTEXT,
  PrismaBallotVoterContext,
} from "./interface";
// Token-only import (a `Symbol.for(...)`) from vote-crypto's ballot-handoff
// tokens file — it has no transitive imports, so referencing it here introduces
// NO runtime dependency on the vote-crypto module (no import cycle). When the
// app root passes `voteCryptoConsumerModule`, the BALLOT_CONFIRMATION_CONSUMER
// binding aliases (`useExisting`) this exported token cross-module (D3-9).
import { VOTE_CRYPTO_BALLOT_CONSUMER } from "../vote-crypto/infrastructure/ballot-handoff/ballot-handoff.tokens";

/** DI token for the unit-local BallotSessionRepository binding. */
export const BALLOT_SESSION_REPOSITORY = Symbol.for(
  "election.ballotVoting.ballotSessionRepository",
);

/** DI token for the unit-local VotingReceiptRepository binding. */
export const VOTING_RECEIPT_REPOSITORY = Symbol.for(
  "election.ballotVoting.votingReceiptRepository",
);

/** DI token for the unit-local SealedBallotRepository binding. */
export const SEALED_BALLOT_REPOSITORY = Symbol.for(
  "election.ballotVoting.sealedBallotRepository",
);

/** A NestJS module reference usable in a dynamic module's `imports`. */
type ModuleImport =
  | Type<unknown>
  | DynamicModule
  | Promise<DynamicModule>
  | ForwardReference;

/** Options for {@link BallotVotingModule.forRoot}. */
export interface BallotVotingModuleOptions {
  /** Redis connection string — accepted for parity with the sibling modules. */
  readonly redisUrl?: string;
  /**
   * The election-admin dynamic module instance (the SAME object the app root
   * registers). Imported here so the `ELECTION_CONFIG_QUERY` `useExisting` alias
   * can resolve election-admin's exported provider cross-module. When omitted
   * the alias will fail to resolve at boot — callers MUST pass it.
   */
  readonly electionAdminModule?: ModuleImport;
  /**
   * The vote-crypto dynamic module instance (the SAME object the app root
   * registers). When provided, it is imported here so the
   * `BALLOT_CONFIRMATION_CONSUMER` token can alias (`useExisting`) vote-crypto's
   * exported `VOTE_CRYPTO_BALLOT_CONSUMER` cross-module — replacing the
   * `NoopBallotConfirmationConsumer` stub so a confirmed ballot flows into
   * vote-crypto's `SubmitEncryptedVote` (D3-9). When omitted (the default), the
   * Noop stub is kept (backward-compatible — existing behaviour/tests unchanged).
   */
  readonly voteCryptoConsumerModule?: ModuleImport;
}

@Module({})
export class BallotVotingModule {
  static forRoot(options: BallotVotingModuleOptions = {}): DynamicModule {
    // -- Draft store (over the foundation CACHE_STORE, ephemeral ~15 min, D3-2) -
    const draftStoreProvider: Provider = {
      provide: BALLOT_DRAFT_STORE,
      useFactory: (cache: CacheStore): BallotDraftPort => new RedisBallotDraftStore(cache),
      inject: [CACHE_STORE],
    };

    // -- Prisma repositories --------------------------------------------------
    const sessionRepositoryProvider: Provider = {
      provide: BALLOT_SESSION_REPOSITORY,
      useFactory: (prisma: PrismaService): BallotSessionRepository =>
        new PrismaBallotSessionRepository(prisma),
      inject: [PrismaService],
    };

    const receiptRepositoryProvider: Provider = {
      provide: VOTING_RECEIPT_REPOSITORY,
      useFactory: (prisma: PrismaService): VotingReceiptRepository =>
        new PrismaVotingReceiptRepository(prisma),
      inject: [PrismaService],
    };

    const sealedRepositoryProvider: Provider = {
      provide: SEALED_BALLOT_REPOSITORY,
      useFactory: (prisma: PrismaService): SealedBallotRepository =>
        new PrismaSealedBallotRepository(prisma),
      inject: [PrismaService],
    };

    // -- Confirmation consumer: vote-crypto's real consumer when its module is
    //    provided (alias via useExisting), else the Noop stub (D3-5/D3-9). -----
    const confirmationConsumerProvider: Provider =
      options.voteCryptoConsumerModule === undefined
        ? {
            provide: BALLOT_CONFIRMATION_CONSUMER,
            useFactory: (): BallotConfirmationConsumerPort =>
              new NoopBallotConfirmationConsumer(),
          }
        : {
            provide: BALLOT_CONFIRMATION_CONSUMER,
            useExisting: VOTE_CRYPTO_BALLOT_CONSUMER,
          };

    // -- ELECTION_CONFIG_QUERY → election-admin's provided port (alias, D3-3) -
    const electionConfigQueryProvider: Provider = electionConfigQueryBinding();

    // -- Edge district-context reader for LoadBallot --------------------------
    const voterContextProvider: Provider = {
      provide: BALLOT_VOTER_CONTEXT,
      useFactory: (prisma: PrismaService) => new PrismaBallotVoterContext(prisma),
      inject: [PrismaService],
    };

    // -- Use cases (built over bound ports + foundation cross-cutting ports) ---
    const loadBallotProvider: Provider = {
      provide: LoadBallot,
      useFactory: (electionConfig: ElectionConfigQueryPort, sessions: BallotSessionRepository, clock: Clock) =>
        new LoadBallot({ electionConfig, sessions, clock }),
      inject: [ELECTION_CONFIG_QUERY, BALLOT_SESSION_REPOSITORY, CLOCK],
    };

    const selectChoicesProvider: Provider = {
      provide: SelectChoices,
      useFactory: (sessions: BallotSessionRepository, drafts: BallotDraftPort, clock: Clock) =>
        new SelectChoices({ sessions, drafts, clock }),
      inject: [BALLOT_SESSION_REPOSITORY, BALLOT_DRAFT_STORE, CLOCK],
    };

    const reviewBallotProvider: Provider = {
      provide: ReviewBallot,
      useFactory: (
        sessions: BallotSessionRepository,
        drafts: BallotDraftPort,
        electionConfig: ElectionConfigQueryPort,
      ) => new ReviewBallot({ sessions, drafts, electionConfig }),
      inject: [BALLOT_SESSION_REPOSITORY, BALLOT_DRAFT_STORE, ELECTION_CONFIG_QUERY],
    };

    const confirmBallotProvider: Provider = {
      provide: ConfirmBallot,
      useFactory: (
        electionConfig: ElectionConfigQueryPort,
        sessions: BallotSessionRepository,
        drafts: BallotDraftPort,
        sealedBallots: SealedBallotRepository,
        receipts: VotingReceiptRepository,
        confirmationConsumer: BallotConfirmationConsumerPort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) =>
        new ConfirmBallot({
          electionConfig,
          sessions,
          drafts,
          sealedBallots,
          receipts,
          confirmationConsumer,
          eventBus,
          auditWriter,
          clock,
        }),
      inject: [
        ELECTION_CONFIG_QUERY,
        BALLOT_SESSION_REPOSITORY,
        BALLOT_DRAFT_STORE,
        SEALED_BALLOT_REPOSITORY,
        VOTING_RECEIPT_REPOSITORY,
        BALLOT_CONFIRMATION_CONSUMER,
        EVENT_BUS,
        AUDIT_WRITER,
        CLOCK,
      ],
    };

    const getReceiptProvider: Provider = {
      provide: GetReceipt,
      useFactory: (sessions: BallotSessionRepository, receipts: VotingReceiptRepository) =>
        new GetReceipt({ sessions, receipts }),
      inject: [BALLOT_SESSION_REPOSITORY, VOTING_RECEIPT_REPOSITORY],
    };

    return {
      module: BallotVotingModule,
      imports: [
        ...(options.electionAdminModule === undefined ? [] : [options.electionAdminModule]),
        ...(options.voteCryptoConsumerModule === undefined
          ? []
          : [options.voteCryptoConsumerModule]),
      ],
      controllers: [BallotController],
      providers: [
        draftStoreProvider,
        sessionRepositoryProvider,
        receiptRepositoryProvider,
        sealedRepositoryProvider,
        confirmationConsumerProvider,
        electionConfigQueryProvider,
        voterContextProvider,
        loadBallotProvider,
        selectChoicesProvider,
        reviewBallotProvider,
        confirmBallotProvider,
        getReceiptProvider,
      ],
    };
  }
}
