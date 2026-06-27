/**
 * Application-layer contracts for the health feature.
 *
 * This layer is framework- and transport-agnostic: it declares WHAT the feature
 * needs (a `HealthGateway` port + domain-shaped types) without knowing HOW data
 * is fetched. The `api/` adapter implements the port; the `ui/` layer consumes
 * the hook. Dependencies point inward (ui → application ← api).
 */

/** Health of an individual dependency. */
export type DependencyStatus = "ok" | "down";

/** Domain-shaped health snapshot (api-spec.md GET /health `data`). */
export interface HealthStatus {
  readonly status: DependencyStatus;
  readonly db: DependencyStatus;
  readonly redis: DependencyStatus;
}

/**
 * Port the application layer depends on. The concrete implementation lives in
 * `features/health/api` and uses the typed API client.
 */
export interface HealthGateway {
  getHealth(signal?: AbortSignal): Promise<HealthStatus>;
}
