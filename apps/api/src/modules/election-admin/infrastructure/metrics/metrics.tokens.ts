/**
 * Dependency-injection tokens for the election-admin metrics infrastructure
 * (`modules/election-admin/infrastructure/metrics`).
 *
 * The composition root (task 5.3) binds {@link METRICS_AGGREGATOR} to the
 * concrete {@link RedisMetricsAggregator} so the application layer
 * (GetMonitorSnapshot) depends only on the abstract `MetricsAggregatorPort`.
 */

/** Token bound to a `MetricsAggregatorPort` implementation (RedisMetricsAggregator). */
export const METRICS_AGGREGATOR = Symbol.for("election.admin.metricsAggregator");
