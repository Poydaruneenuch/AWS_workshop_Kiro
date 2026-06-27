/**
 * Health feature — public surface.
 *
 * Demonstrates the frontend Clean Architecture convention:
 *   ui/          → React components (presentation)
 *   application/ → use-case hooks + ports + domain-shaped types (no transport)
 *   api/         → adapters implementing the ports via the typed API client
 *
 * Only re-export what other features/pages should consume.
 */
export { HealthStatusCard } from "./ui/health-status-card";
export { useHealthStatus, type HealthState, type HealthPhase } from "./application/use-health-status";
export type { HealthStatus, HealthGateway, DependencyStatus } from "./application/health.types";
export { createHealthGateway, healthGateway } from "./api/health.adapter";
