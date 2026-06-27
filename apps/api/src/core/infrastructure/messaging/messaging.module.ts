/**
 * MessagingModule — composition root for Event Bus + transactional Outbox
 * (core/infrastructure/messaging, tasks 7.2–7.3).
 *
 * Wires the in-process EventBus, the transactional outbox writer, the Postgres
 * outbox store, and the background dispatcher so application/interface code
 * depends only on tokens / port types:
 *   - EVENT_BUS      → EventEmitter2EventBus (EventBus port)
 *   - OUTBOX_WRITER  → OutboxWriter (atomic outbox row write inside a UoW)
 *   - OUTBOX_STORE   → PrismaOutboxStore (OutboxStore)
 *   - OutboxDispatcher (background poller: publish + mark published)
 *
 * Register with `MessagingModule.forRoot()` at the application root. The module
 * is `@Global()` so the EventBus + OutboxWriter are injectable across feature
 * modules. Depends on the persistence module providing {@link PrismaService}.
 */
import {
  Global,
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import type { Logger } from "@election/shared-types";

import { LOGGER } from "../logging/logging.tokens";
import { PrismaService } from "../persistence/prisma.service";
import { EventEmitter2EventBus } from "./event-bus.eventemitter2";
import {
  EVENT_BUS,
  OUTBOX_DISPATCHER_OPTIONS,
  OUTBOX_STORE,
  OUTBOX_WRITER,
} from "./messaging.tokens";
import {
  DEFAULT_OUTBOX_DISPATCHER_OPTIONS,
  OutboxDispatcher,
  type OutboxDispatcherOptions,
} from "./outbox-dispatcher";
import { OutboxWriter } from "./outbox-writer";
import { PrismaOutboxStore } from "./prisma-outbox-store";

/** Options for {@link MessagingModule.forRoot}. */
export interface MessagingModuleOptions {
  /** Background dispatcher tuning (poll interval, batch size, autoStart). */
  readonly dispatcher?: OutboxDispatcherOptions;
}

@Global()
@Module({})
export class MessagingModule {
  static forRoot(options: MessagingModuleOptions = {}): DynamicModule {
    const eventBusProvider: Provider = {
      provide: EVENT_BUS,
      useFactory: (logger?: Logger) => new EventEmitter2EventBus(logger),
      inject: [{ token: LOGGER, optional: true }],
    };

    const outboxStoreProvider: Provider = {
      provide: OUTBOX_STORE,
      useFactory: (prisma: PrismaService) => new PrismaOutboxStore(prisma),
      inject: [PrismaService],
    };

    const outboxWriterProvider: Provider = {
      provide: OUTBOX_WRITER,
      useClass: OutboxWriter,
    };

    const dispatcherOptionsProvider: Provider = {
      provide: OUTBOX_DISPATCHER_OPTIONS,
      useValue: {
        ...DEFAULT_OUTBOX_DISPATCHER_OPTIONS,
        ...(options.dispatcher ?? {}),
      },
    };

    return {
      module: MessagingModule,
      providers: [
        eventBusProvider,
        outboxStoreProvider,
        outboxWriterProvider,
        dispatcherOptionsProvider,
        OutboxDispatcher,
      ],
      exports: [EVENT_BUS, OUTBOX_WRITER, OUTBOX_STORE, OutboxDispatcher],
    };
  }
}
