/**
 * Logger port — structured logging contract (implemented by PinoLogger in
 * infrastructure, task 5.1). Pure TypeScript — no framework / IO imports.
 */

/** Severity levels (Pino-compatible). */
export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

/** Structured, JSON-serializable log context (e.g. correlationId). */
export type LogContext = Record<string, unknown>;

/** Structured logger contract used by the application layer. */
export interface Logger {
  trace(message: string, context?: LogContext): void;
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
  fatal(message: string, context?: LogContext): void;
  /** Returns a child logger that always includes the given bindings. */
  child(bindings: LogContext): Logger;
}
