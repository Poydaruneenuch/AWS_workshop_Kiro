/**
 * AuditModule — composition root for the audit log (core/infrastructure/audit,
 * task 8.3).
 *
 * Wires the cross-cutting audit capability so application / interface code
 * depends only on tokens / port types:
 *   - CLOCK         → {@link SystemClock} (Clock port)
 *   - AUDIT_WRITER  → {@link HashChainAuditWriter} (AuditWriter port,
 *                     append-only + tamper-evident hash chain)
 *   - AuditEventSubscriber routes significant domain events from the EventBus
 *     into the audit log.
 *
 * Register with `AuditModule.forRoot()` at the application root. The module is
 * `@Global()` so the `AUDIT_WRITER` / `CLOCK` are injectable across feature
 * modules. Depends on the persistence module providing {@link PrismaService}
 * and the messaging module providing the `EVENT_BUS`.
 */
import {
  Global,
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import type { Clock } from "@election/shared-types";

import { PrismaService } from "../persistence/prisma.service";
import {
  AUDITED_EVENT_PATTERNS,
  AUDIT_WRITER,
  CLOCK,
} from "./audit.tokens";
import {
  AuditEventSubscriber,
  DEFAULT_AUDITED_EVENT_PATTERNS,
} from "./audit-event-subscriber";
import { HashChainAuditWriter } from "./hash-chain-audit.writer";
import { SystemClock } from "./system.clock";

/** Options for {@link AuditModule.forRoot}. */
export interface AuditModuleOptions {
  /**
   * Event-name patterns the auditing subscriber listens to. Defaults to the
   * significant cross-unit events (integration.md). Use `["**"]` to audit every
   * event.
   */
  readonly auditedEventPatterns?: ReadonlyArray<string>;
}

@Global()
@Module({})
export class AuditModule {
  static forRoot(options: AuditModuleOptions = {}): DynamicModule {
    const clockProvider: Provider = {
      provide: CLOCK,
      useClass: SystemClock,
    };

    const auditWriterProvider: Provider = {
      provide: AUDIT_WRITER,
      useFactory: (prisma: PrismaService, clock: Clock) =>
        new HashChainAuditWriter(prisma, clock),
      inject: [PrismaService, CLOCK],
    };

    const patternsProvider: Provider = {
      provide: AUDITED_EVENT_PATTERNS,
      useValue:
        options.auditedEventPatterns ?? DEFAULT_AUDITED_EVENT_PATTERNS,
    };

    return {
      module: AuditModule,
      providers: [
        clockProvider,
        auditWriterProvider,
        patternsProvider,
        AuditEventSubscriber,
      ],
      exports: [AUDIT_WRITER, CLOCK],
    };
  }
}
