/**
 * PublicDashboardModule — composition root for the public-dashboard unit
 * (modules/public-dashboard/public-dashboard.module.ts).
 *
 * Wires the Clean Architecture layers at the only place the Dependency Rule
 * permits framework/IO + cross-layer assembly:
 *   - Ports → adapters (infrastructure):
 *       DASHBOARD_PROJECTION_REPOSITORY → PrismaDashboardProjectionRepository (PrismaService)
 *       DASHBOARD_PROJECTION_CACHE      → RedisDashboardProjectionCache       (foundation CACHE_STORE → Redis)
 *       RESULTS_QUERY_SOURCE            → CountingResultsQueryBinding          (counting-results RESULTS_QUERY_PORT)
 *       RESULTS_STREAM_PUBLISHER        → InMemorySseResultsStreamPublisher    (in-process SSE fan-out)
 *       PROCESSED_EVENT_REGISTRY        → CacheStoreProcessedEventRegistry      (durable, foundation CACHE_STORE → Redis)
 *       RESULTS_PUBLISHED_CONSUMER      → ResultsPublishedConsumer              (counting.results.published; onModuleInit/Destroy)
 *   - Use cases (application): GetDashboardResults, RefreshResultsProjection,
 *     SubscribeResultsStream — built over the bound adapter tokens.
 *   - Controller (interface): {@link DashboardController} (public `results` + SSE `stream`).
 *
 * ## Cross-unit wiring (US-022.3 / D3-3)
 * public-dashboard CONSUMES counting-results' provided `RESULTS_QUERY_PORT`
 * (`getPublishedResults`) to pull the identity-free `PublishedResultsView` and
 * build the public projection. The `CountingResultsModule` instance is built
 * ONCE at the app root and passed in here by reference (`forRoot({
 * countingResultsModule })`) and added to `imports`, so the binding's
 * `RESULTS_QUERY_PORT` injection resolves counting-results' exported provider
 * cross-module. public-dashboard never imports counting-results' use-case /
 * adapter classes — only the exported token symbol (a compile-time import) — so
 * there is no JS require cycle (counting-results does not import this unit).
 *
 * Every provider is wired with `useFactory` + an explicit `inject` array
 * (metadata-free DI), keeping construction robust under vitest/esbuild — and the
 * production `node dist/main.js` (tsc CommonJS) build (mirrors
 * counting-results.module.ts).
 *
 * Register at the application root with `PublicDashboardModule.forRoot({
 * countingResultsModule })`, AFTER counting-results. Requires the global
 * PersistenceModule (PrismaService), CacheModule (CACHE_STORE), MessagingModule
 * (EVENT_BUS), AuditModule (CLOCK) and LoggingModule (LOGGER).
 */
import {
  Module,
  type DynamicModule,
  type ForwardReference,
  type Provider,
  type Type,
} from "@nestjs/common";
import type { CacheStore, Clock, EventBus, Logger } from "@election/shared-types";

import { CLOCK } from "../../core/infrastructure/audit/audit.tokens";
import { CACHE_STORE } from "../../core/infrastructure/cache/cache.tokens";
import { LOGGER } from "../../core/infrastructure/logging/logging.tokens";
import { EVENT_BUS } from "../../core/infrastructure/messaging/messaging.tokens";
import type { ProcessedEventRegistry } from "../../core/infrastructure/messaging";
import { PrismaService } from "../../core/infrastructure/persistence";

import {
  GetDashboardResults,
  RefreshResultsProjection,
  SubscribeResultsStream,
  type ResultsProjectionCache,
  type ResultsProjectionRepository,
  type ResultsQuerySourcePort,
  type ResultsStreamPublisher,
} from "./application";
import {
  DASHBOARD_PROJECTION_REPOSITORY,
  PrismaDashboardProjectionRepository,
} from "./infrastructure/persistence";
import {
  DASHBOARD_PROJECTION_CACHE,
  RedisDashboardProjectionCache,
} from "./infrastructure/cache";
import {
  CountingResultsQueryBinding,
  RESULTS_QUERY_SOURCE,
  type UpstreamResultsQueryPort,
} from "./infrastructure/bindings";
import {
  InMemorySseResultsStreamPublisher,
  PROCESSED_EVENT_REGISTRY,
  RESULTS_PUBLISHED_CONSUMER,
  RESULTS_STREAM_PUBLISHER,
  ResultsPublishedConsumer,
} from "./infrastructure/messaging";
import { DashboardController } from "./interface";
import {
  DASHBOARD_STREAM_OPTIONS,
  DEFAULT_DASHBOARD_STREAM_OPTIONS,
} from "./interface";

// counting-results' provided-for-downstream ResultsQueryPort token. Compile-time
// token import only; the providing module INSTANCE is imported by reference at
// runtime (via forRoot options), so there is no JS require cycle
// (counting-results does not import this unit).
import { RESULTS_QUERY_PORT } from "../counting-results/counting-results.module";

/** A NestJS module reference usable in a dynamic module's `imports`. */
type ModuleImport =
  | Type<unknown>
  | DynamicModule
  | Promise<DynamicModule>
  | ForwardReference;

/**
 * Durable {@link ProcessedEventRegistry} over the foundation {@link CacheStore}
 * (Redis-backed in production). Used by the {@link ResultsPublishedConsumer} for
 * eventId-keyed dedupe across instances/restarts (defence in depth on top of the
 * RefreshResultsProjection monotonicity guard, P-PD3). Keyed by an opaque
 * eventId — never PII. A distinct key prefix isolates it from the
 * counting-results registry sharing the same Redis (mirrors that unit's
 * `CacheStoreProcessedEventRegistry`).
 */
export class CacheStoreProcessedEventRegistry implements ProcessedEventRegistry {
  /** ~7 day TTL — long enough to outlive at-least-once redelivery windows. */
  private static readonly TTL_SECONDS = 7 * 24 * 60 * 60;
  private static readonly KEY_PREFIX = "pd:processed:results-published:";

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

/** Options for {@link PublicDashboardModule.forRoot}. */
export interface PublicDashboardModuleOptions {
  /**
   * The counting-results dynamic module instance (the SAME object the app root
   * registers). Imported so the `RESULTS_QUERY_SOURCE` binding resolves
   * counting-results' exported `RESULTS_QUERY_PORT` provider cross-module.
   * Callers MUST pass it.
   */
  readonly countingResultsModule?: ModuleImport;
}

@Module({})
export class PublicDashboardModule {
  static forRoot(options: PublicDashboardModuleOptions = {}): DynamicModule {
    // -- Prisma durable read model (one DashboardResults row per election) ----
    const repositoryProvider: Provider = {
      provide: DASHBOARD_PROJECTION_REPOSITORY,
      useFactory: (prisma: PrismaService): ResultsProjectionRepository =>
        new PrismaDashboardProjectionRepository(prisma),
      inject: [PrismaService],
    };

    // -- Redis cache-aside tier (foundation CACHE_STORE) ----------------------
    const cacheProvider: Provider = {
      provide: DASHBOARD_PROJECTION_CACHE,
      useFactory: (cache: CacheStore): ResultsProjectionCache =>
        new RedisDashboardProjectionCache(cache),
      inject: [CACHE_STORE],
    };

    // -- Cross-unit binding: counting-results RESULTS_QUERY_PORT --------------
    const querySourceProvider: Provider = {
      provide: RESULTS_QUERY_SOURCE,
      useFactory: (upstream: UpstreamResultsQueryPort): ResultsQuerySourcePort =>
        new CountingResultsQueryBinding(upstream),
      inject: [RESULTS_QUERY_PORT],
    };

    // -- In-process SSE fan-out (per instance / per election) -----------------
    const publisherProvider: Provider = {
      provide: RESULTS_STREAM_PUBLISHER,
      useFactory: (): ResultsStreamPublisher => new InMemorySseResultsStreamPublisher(),
      inject: [],
    };

    // -- Durable processed-event registry (foundation CACHE_STORE → Redis) ----
    const processedRegistryProvider: Provider = {
      provide: PROCESSED_EVENT_REGISTRY,
      useFactory: (cache: CacheStore): ProcessedEventRegistry =>
        new CacheStoreProcessedEventRegistry(cache),
      inject: [CACHE_STORE],
    };

    // -- Use cases (built over the bound adapter tokens) ----------------------
    const getDashboardResultsProvider: Provider = {
      provide: GetDashboardResults,
      useFactory: (cache: ResultsProjectionCache, repository: ResultsProjectionRepository) =>
        new GetDashboardResults({ cache, repository }),
      inject: [DASHBOARD_PROJECTION_CACHE, DASHBOARD_PROJECTION_REPOSITORY],
    };

    const refreshResultsProjectionProvider: Provider = {
      provide: RefreshResultsProjection,
      useFactory: (
        source: ResultsQuerySourcePort,
        repository: ResultsProjectionRepository,
        cache: ResultsProjectionCache,
        publisher: ResultsStreamPublisher,
      ) => new RefreshResultsProjection({ source, repository, cache, publisher }),
      inject: [
        RESULTS_QUERY_SOURCE,
        DASHBOARD_PROJECTION_REPOSITORY,
        DASHBOARD_PROJECTION_CACHE,
        RESULTS_STREAM_PUBLISHER,
      ],
    };

    const subscribeResultsStreamProvider: Provider = {
      provide: SubscribeResultsStream,
      useFactory: (
        cache: ResultsProjectionCache,
        repository: ResultsProjectionRepository,
        publisher: ResultsStreamPublisher,
      ) => new SubscribeResultsStream({ cache, repository, publisher }),
      inject: [
        DASHBOARD_PROJECTION_CACHE,
        DASHBOARD_PROJECTION_REPOSITORY,
        RESULTS_STREAM_PUBLISHER,
      ],
    };

    // -- counting.results.published consumer (refresh projection; lifecycle) --
    const resultsPublishedConsumerProvider: Provider = {
      provide: RESULTS_PUBLISHED_CONSUMER,
      useFactory: (
        eventBus: EventBus,
        refresh: RefreshResultsProjection,
        clock: Clock,
        processed: ProcessedEventRegistry,
        logger: Logger,
      ) => new ResultsPublishedConsumer({ eventBus, refresh, clock, processed, logger }),
      inject: [
        EVENT_BUS,
        RefreshResultsProjection,
        CLOCK,
        PROCESSED_EVENT_REGISTRY,
        LOGGER,
      ],
    };

    // -- Interface SSE stream options (heartbeat cadence) ---------------------
    const streamOptionsProvider: Provider = {
      provide: DASHBOARD_STREAM_OPTIONS,
      useValue: DEFAULT_DASHBOARD_STREAM_OPTIONS,
    };

    return {
      module: PublicDashboardModule,
      imports: [
        ...(options.countingResultsModule === undefined
          ? []
          : [options.countingResultsModule]),
      ],
      controllers: [DashboardController],
      providers: [
        repositoryProvider,
        cacheProvider,
        querySourceProvider,
        publisherProvider,
        processedRegistryProvider,
        getDashboardResultsProvider,
        refreshResultsProjectionProvider,
        subscribeResultsStreamProvider,
        resultsPublishedConsumerProvider,
        streamOptionsProvider,
      ],
    };
  }
}
