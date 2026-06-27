/**
 * public-dashboard/infrastructure/persistence — barrel.
 *
 * Exposes the Prisma-backed durable read-model adapter (implementing the
 * application {@link ResultsProjectionRepository} port), its row ↔ domain
 * mapper, and the DI token the composition root (Phase 5) binds it to.
 *
 *   - PrismaDashboardProjectionRepository → ResultsProjectionRepository
 *     (durable `DashboardResults` projection; UPSERT by unique electionId —
 *     idempotent, P-PD3; identity-free snapshot only)
 */
export { PrismaDashboardProjectionRepository } from "./prisma-dashboard-projection.repository";
export { DASHBOARD_PROJECTION_REPOSITORY } from "./persistence.tokens";
export * as dashboardResultsMapper from "./dashboard-results.mapper";
