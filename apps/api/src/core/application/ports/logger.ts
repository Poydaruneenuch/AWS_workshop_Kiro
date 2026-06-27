/**
 * Logger port (application layer surface).
 *
 * Canonical contract lives in `@election/shared-types` so every unit and the web
 * app share one definition. Re-exported here as the application layer's port.
 * Pure TypeScript — no framework / IO imports.
 */
export type { Logger, LogLevel, LogContext } from "@election/shared-types";
