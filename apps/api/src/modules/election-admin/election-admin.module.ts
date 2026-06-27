/**
 * ElectionAdminModule — composition root for the election-admin unit
 * (modules/election-admin/election-admin.module.ts).
 *
 * Wires the Clean Architecture layers together at the only place the Dependency
 * Rule permits framework/IO + cross-layer assembly:
 *   - Ports → adapters (infrastructure):
 *       ELECTION_REPOSITORY    → PrismaElectionRepository  (ElectionRepositoryPort, via UnitOfWork)
 *       POLL_SCHEDULER         → NestSchedulerAdapter      (PollSchedulerPort; POLL_TRIGGER_HANDLERS
 *                                                           bound to the OpenPoll / ClosePoll use cases)
 *       METRICS_AGGREGATOR     → RedisMetricsAggregator    (MetricsAggregatorPort; start/stop lifecycle)
 *       ELECTION_CONFIG_QUERY  → ElectionConfigQuery       (provided cross-unit sync port)
 *   - Use cases (application): CreateElectionEvent, ConfigurePollSchedule, OpenPoll,
 *     ClosePoll, TriggerEmergencyControl, GetMonitorSnapshot — built over the bound
 *     ports + the foundation cross-cutting ports (EVENT_BUS, AUDIT_WRITER, CLOCK).
 *   - Controllers (interface): {@link ElectionAdminController}, {@link MonitorController}.
 *
 * The scheduler + metrics adapters need a RAW ioredis client (leader-lock /
 * counters). The foundation CacheModule binds `REDIS_CLIENT` to a port wrapper,
 * so — like IdentityAuthModule — this module owns a dedicated raw `Redis`
 * connection built from `redisUrl` (e.g. `@election/config` REDIS_URL), or an
 * injected client for tests.
 *
 * Every provider is wired with `useFactory` + an explicit `inject` array
 * (metadata-free DI), keeping construction robust under vitest/esbuild which do
 * not emit the design-time type metadata Nest's class-token DI relies on.
 *
 * Register at the application root with `ElectionAdminModule.forRoot({ redisUrl,
 * ... })`. Requires the global AuthModule (JWT_SERVICE for the guards),
 * AuditModule (AUDIT_WRITER, CLOCK), MessagingModule (EVENT_BUS), and the
 * persistence providers (PrismaService, PrismaUnitOfWork).
 */
import {
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import { Redis } from "ioredis";
import type { AuditWriter, Clock, EventBus } from "@election/shared-types";

import { AUDIT_WRITER, CLOCK } from "../../core/infrastructure/audit/audit.tokens";
import { EVENT_BUS } from "../../core/infrastructure/messaging/messaging.tokens";
import {
  PrismaService,
  PrismaUnitOfWork,
} from "../../core/infrastructure/persistence";

import {
  ClosePoll,
  ConfigurePollSchedule,
  CreateElectionEvent,
  ElectionConfigQuery,
  GetMonitorSnapshot,
  OpenPoll,
  TriggerEmergencyControl,
  type ElectionRepositoryPort,
  type MetricsAggregatorPort,
  type PollSchedulerPort,
} from "./application";
import { PrismaElectionRepository } from "./infrastructure/persistence";
import {
  METRICS_AGGREGATOR,
  RedisMetricsAggregator,
} from "./infrastructure/metrics";
import {
  NestSchedulerAdapter,
  POLL_SCHEDULER,
  POLL_TRIGGER_HANDLERS,
  type PollTriggerHandlers,
} from "./infrastructure/scheduler";
import {
  DEFAULT_MONITOR_STREAM_OPTIONS,
  ElectionAdminController,
  ELECTION_CONFIG_QUERY,
  ELECTION_REPOSITORY,
  MonitorController,
  MONITOR_STREAM_OPTIONS,
  type MonitorStreamOptions,
} from "./interface";

/** DI token for the raw ioredis client owned by this module. */
export const ELECTION_ADMIN_REDIS = Symbol.for("election.admin.redis");

/** Options for {@link ElectionAdminModule.forRoot}. */
export interface ElectionAdminModuleOptions {
  /** Redis connection string (e.g. `@election/config` REDIS_URL). */
  readonly redisUrl?: string;
  /**
   * Pre-built ioredis client (tests / shared lifecycle). When provided,
   * `redisUrl` is ignored and this module does not own the client lifecycle.
   */
  readonly redisClient?: Redis;
  /** SSE monitor-stream push cadence in ms (default 2000). */
  readonly monitorStreamIntervalMs?: number;
  /** Scheduler leader-lock TTL in ms (default adapter value). */
  readonly schedulerLockTtlMs?: number;
}

@Module({})
export class ElectionAdminModule {
  static forRoot(options: ElectionAdminModuleOptions = {}): DynamicModule {
    // -- Raw ioredis client (scheduler leader-lock + metrics counters) --------
    const redisProvider: Provider = {
      provide: ELECTION_ADMIN_REDIS,
      useFactory: (): Redis =>
        options.redisClient ??
        new Redis(options.redisUrl ?? "redis://localhost:6379", {
          maxRetriesPerRequest: 2,
          lazyConnect: false,
        }),
    };

    // -- Persistence: ElectionRepositoryPort → PrismaElectionRepository -------
    const repositoryProvider: Provider = {
      provide: ELECTION_REPOSITORY,
      useFactory: (prisma: PrismaService, uow: PrismaUnitOfWork): ElectionRepositoryPort =>
        new PrismaElectionRepository(prisma, uow),
      inject: [PrismaService, PrismaUnitOfWork],
    };

    // -- Provided cross-unit sync port: ElectionConfigQuery -------------------
    const configQueryProvider: Provider = {
      provide: ELECTION_CONFIG_QUERY,
      useFactory: (repository: ElectionRepositoryPort) => new ElectionConfigQuery(repository),
      inject: [ELECTION_REPOSITORY],
    };

    // -- Use cases (built over bound ports + foundation cross-cutting ports) --
    const createElectionProvider: Provider = {
      provide: CreateElectionEvent,
      useFactory: (repository: ElectionRepositoryPort, auditWriter: AuditWriter, clock: Clock) =>
        new CreateElectionEvent({ repository, auditWriter, clock }),
      inject: [ELECTION_REPOSITORY, AUDIT_WRITER, CLOCK],
    };

    const openPollProvider: Provider = {
      provide: OpenPoll,
      useFactory: (
        repository: ElectionRepositoryPort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new OpenPoll({ repository, eventBus, auditWriter, clock }),
      inject: [ELECTION_REPOSITORY, EVENT_BUS, AUDIT_WRITER, CLOCK],
    };

    const closePollProvider: Provider = {
      provide: ClosePoll,
      useFactory: (
        repository: ElectionRepositoryPort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new ClosePoll({ repository, eventBus, auditWriter, clock }),
      inject: [ELECTION_REPOSITORY, EVENT_BUS, AUDIT_WRITER, CLOCK],
    };

    // -- Scheduler trigger handlers → OpenPoll / ClosePoll use cases ----------
    const triggerHandlersProvider: Provider = {
      provide: POLL_TRIGGER_HANDLERS,
      useFactory: (openPoll: OpenPoll, closePoll: ClosePoll): PollTriggerHandlers => ({
        async openPoll(electionId: string): Promise<void> {
          const result = await openPoll.execute({ electionId });
          if (result.isErr()) {
            throw result.error;
          }
        },
        async closePoll(electionId: string): Promise<void> {
          const result = await closePoll.execute({ electionId });
          if (result.isErr()) {
            throw result.error;
          }
        },
      }),
      inject: [OpenPoll, ClosePoll],
    };

    // -- PollSchedulerPort → NestSchedulerAdapter (idempotent + leader-lock) --
    const schedulerProvider: Provider = {
      provide: POLL_SCHEDULER,
      useFactory: (redis: Redis, handlers: PollTriggerHandlers): PollSchedulerPort =>
        new NestSchedulerAdapter({
          redis,
          handlers,
          ...(options.schedulerLockTtlMs === undefined
            ? {}
            : { options: { lockTtlMs: options.schedulerLockTtlMs } }),
        }),
      inject: [ELECTION_ADMIN_REDIS, POLL_TRIGGER_HANDLERS],
    };

    const configureScheduleProvider: Provider = {
      provide: ConfigurePollSchedule,
      useFactory: (
        repository: ElectionRepositoryPort,
        scheduler: PollSchedulerPort,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new ConfigurePollSchedule({ repository, scheduler, auditWriter, clock }),
      inject: [ELECTION_REPOSITORY, POLL_SCHEDULER, AUDIT_WRITER, CLOCK],
    };

    const emergencyProvider: Provider = {
      provide: TriggerEmergencyControl,
      useFactory: (
        repository: ElectionRepositoryPort,
        scheduler: PollSchedulerPort,
        eventBus: EventBus,
        auditWriter: AuditWriter,
        clock: Clock,
      ) => new TriggerEmergencyControl({ repository, scheduler, eventBus, auditWriter, clock }),
      inject: [ELECTION_REPOSITORY, POLL_SCHEDULER, EVENT_BUS, AUDIT_WRITER, CLOCK],
    };

    // -- MetricsAggregatorPort → RedisMetricsAggregator (start/stop lifecycle) -
    // The returned instance implements onModuleInit/onModuleDestroy, which Nest
    // invokes to start (subscribe to the EventBus) and stop the aggregator.
    const metricsProvider: Provider = {
      provide: METRICS_AGGREGATOR,
      useFactory: (redis: Redis, eventBus: EventBus, clock: Clock): MetricsAggregatorPort =>
        new RedisMetricsAggregator({ redis, eventBus, clock }),
      inject: [ELECTION_ADMIN_REDIS, EVENT_BUS, CLOCK],
    };

    const getSnapshotProvider: Provider = {
      provide: GetMonitorSnapshot,
      useFactory: (metrics: MetricsAggregatorPort) => new GetMonitorSnapshot({ metrics }),
      inject: [METRICS_AGGREGATOR],
    };

    // -- Interface options ----------------------------------------------------
    const monitorStreamOptionsProvider: Provider = {
      provide: MONITOR_STREAM_OPTIONS,
      useValue: {
        intervalMs:
          options.monitorStreamIntervalMs ?? DEFAULT_MONITOR_STREAM_OPTIONS.intervalMs,
      } satisfies MonitorStreamOptions,
    };

    return {
      module: ElectionAdminModule,
      controllers: [ElectionAdminController, MonitorController],
      providers: [
        redisProvider,
        repositoryProvider,
        configQueryProvider,
        createElectionProvider,
        openPollProvider,
        closePollProvider,
        triggerHandlersProvider,
        schedulerProvider,
        configureScheduleProvider,
        emergencyProvider,
        metricsProvider,
        getSnapshotProvider,
        monitorStreamOptionsProvider,
      ],
      exports: [
        // Provided cross-unit sync port consumed by ballot-voting / counting-results.
        ELECTION_CONFIG_QUERY,
        // Re-exported for integration wiring / tests.
        ELECTION_REPOSITORY,
        POLL_SCHEDULER,
        METRICS_AGGREGATOR,
      ],
    };
  }
}
