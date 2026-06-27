/**
 * PinoLogger — structured-logging adapter implementing the {@link Logger} port
 * (component #5, Logging Adapter). Outbound adapter: the only place the `pino`
 * dependency is touched. Emits JSON with correlation id bindings supplied by the
 * {@link CorrelationIdMiddleware} (interface layer).
 */
import { pino, type Logger as PinoInstance, type LoggerOptions } from "pino";

import type { LogContext, Logger } from "@election/shared-types";

/** Options accepted by {@link PinoLogger.create}. */
export interface PinoLoggerOptions {
  /** Minimum level to emit (defaults to `info`, or `LOG_LEVEL` env when set). */
  readonly level?: LoggerOptions["level"];
  /** Pretty-print transport for local development (defaults to `false`). */
  readonly pretty?: boolean;
  /** Static bindings merged into every log line (e.g. service name). */
  readonly base?: LogContext;
}

/**
 * Adapts a `pino` instance to the framework-agnostic {@link Logger} port.
 *
 * Pino's call shape is `logger.info(mergeObject, message)`, so each port method
 * forwards the optional structured {@link LogContext} as the merge object.
 */
export class PinoLogger implements Logger {
  private readonly logger: PinoInstance;

  constructor(instance: PinoInstance) {
    this.logger = instance;
  }

  /** Build a {@link PinoLogger} backed by a freshly configured `pino` instance. */
  static create(options: PinoLoggerOptions = {}): PinoLogger {
    const level = options.level ?? process.env.LOG_LEVEL ?? "info";
    const loggerOptions: LoggerOptions = {
      level,
      ...(options.base === undefined ? {} : { base: options.base }),
      ...(options.pretty === true
        ? { transport: { target: "pino-pretty", options: { colorize: true } } }
        : {}),
    };
    return new PinoLogger(pino(loggerOptions));
  }

  trace(message: string, context?: LogContext): void {
    this.logger.trace(context ?? {}, message);
  }

  debug(message: string, context?: LogContext): void {
    this.logger.debug(context ?? {}, message);
  }

  info(message: string, context?: LogContext): void {
    this.logger.info(context ?? {}, message);
  }

  warn(message: string, context?: LogContext): void {
    this.logger.warn(context ?? {}, message);
  }

  error(message: string, context?: LogContext): void {
    this.logger.error(context ?? {}, message);
  }

  fatal(message: string, context?: LogContext): void {
    this.logger.fatal(context ?? {}, message);
  }

  /** Returns a child logger that always includes the given bindings. */
  child(bindings: LogContext): Logger {
    return new PinoLogger(this.logger.child(bindings));
  }
}
