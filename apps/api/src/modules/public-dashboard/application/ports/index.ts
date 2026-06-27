/**
 * Barrel for public-dashboard application ports (all CONSUMED — implemented by
 * Wave-3/4 infrastructure adapters and wired at the NestJS composition root).
 * Pure TypeScript — no framework / IO imports.
 *
 * Consumed ports:
 *   - ResultsQuerySourcePort       (counting-results RESULTS_QUERY_PORT binding)
 *   - ResultsProjectionRepository  (Prisma durable read model — DashboardResults)
 *   - ResultsProjectionCache       (Redis cache-aside via foundation CacheStore)
 *   - ResultsStreamPublisher       (in-process SSE fan-out)
 */
export type { ResultsQuerySourcePort } from "./results-query-source-port";
export type { ResultsProjectionRepository } from "./results-projection-repository";
export type { ResultsProjectionCache } from "./results-projection-cache";
export type {
  ResultsStreamPublisher,
  ResultsStreamListener,
} from "./results-stream-publisher";
