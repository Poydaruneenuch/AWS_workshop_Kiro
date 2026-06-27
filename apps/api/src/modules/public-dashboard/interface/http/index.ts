/**
 * public-dashboard/interface/http — inbound HTTP adapters (NestJS) for the
 * public-dashboard surface (api-spec.md, base `/api/v1/dashboard`).
 *
 * Exposes the {@link DashboardController} (public `results` + SSE `stream`), its
 * `:electionId` param DTO schema, and the SSE stream-options token / default.
 * The controller depends only on the application use cases + the foundation
 * building blocks; port → adapter wiring happens in the public-dashboard NestJS
 * module composition root (Phase 5).
 */
export { DashboardController } from "./dashboard.controller";
export {
  DASHBOARD_STREAM_OPTIONS,
  DEFAULT_DASHBOARD_STREAM_OPTIONS,
  type DashboardStreamOptions,
} from "./dashboard.tokens";
export { ElectionIdParamSchema, type ElectionIdParamDto } from "./dto/dashboard.dto";
