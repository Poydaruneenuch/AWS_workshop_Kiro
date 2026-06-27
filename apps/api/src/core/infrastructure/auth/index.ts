/**
 * Auth & RBAC infrastructure (core/infrastructure/auth).
 *
 * OIDC (ThaiD/NDID) login strategy, internal session JWT service, and the
 * AuthGuard / RolesGuard / `@Roles()` / `@CurrentUser()` building blocks plus
 * the pure {@link canAccess} RBAC predicate. Wire via `AuthModule.forRoot()`.
 */
export { canAccess } from "./rbac";
export { JwtService } from "./jwt.service";
export type {
  JwtServiceConfig,
  IssueTokenOptions,
} from "./jwt.service";
export { AuthGuard } from "./auth.guard";
export { RolesGuard } from "./roles.guard";
export { Roles, ROLES_METADATA_KEY } from "./roles.decorator";
export { CurrentUser } from "./current-user.decorator";
export { OidcStrategy, OIDC_STRATEGY_NAME } from "./oidc.strategy";
export type { OidcStrategyConfig } from "./oidc.strategy";
export {
  AuthModule,
  type AuthModuleOptions,
} from "./auth.module";
export {
  REQUEST_USER_PROPERTY,
  extractBearerToken,
  type SessionUser,
  type AuthenticatedRequest,
} from "./session-user";
export {
  JWT_SERVICE,
  JWT_OPTIONS,
  SECRETS_PROVIDER,
  OIDC_STRATEGY_CONFIG,
} from "./auth.tokens";
