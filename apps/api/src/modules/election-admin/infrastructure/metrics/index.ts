/**
 * election-admin metrics infrastructure
 * (`modules/election-admin/infrastructure/metrics`).
 *
 * Redis-backed implementation of the `MetricsAggregatorPort`: subscribes to
 * domain events (vote-submitted, security) on the foundation EventBus and serves
 * the real-time monitor snapshot. Wire at the composition root (task 5.3) via
 * the {@link METRICS_AGGREGATOR} token.
 */
export {
  RedisMetricsAggregator,
  VOTE_SUBMITTED_EVENT,
  DEFAULT_SECURITY_EVENT_PATTERNS,
  type RedisMetricsAggregatorDeps,
  type RedisMetricsAggregatorOptions,
  type MetricsLogger,
  type MetricsClock,
} from "./redis-metrics.aggregator";
export { METRICS_AGGREGATOR } from "./metrics.tokens";
