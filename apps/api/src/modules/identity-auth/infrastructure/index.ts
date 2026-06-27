/**
 * identity-auth/infrastructure — adapters implementing the unit-local
 * application ports (Clean Architecture infrastructure layer).
 *
 * Framework / IO is allowed here: Redis (ioredis) for ephemeral OTP / lockout
 * state, the foundation JwtService for session issuance, and the ThaiD/NDID ACL
 * (currently delegating to the foundation InMemoryDigitalId for dev/test). The
 * domain/application layers depend only on the port interfaces; the composition
 * root (the identity-auth NestJS module, Phase 4) binds these adapters to the
 * DI tokens re-exported below.
 *
 * Public surface:
 *   - Adapters: RedisOtpStateAdapter, RedisLockoutStateAdapter, SessionJwtIssuer,
 *               NdidDigitalIdAdapter
 *   - DI tokens: OTP_STATE_PORT, LOCKOUT_STATE_PORT, SESSION_ISSUER_PORT,
 *               DIGITAL_ID_PORT
 */

// Adapters.
export { RedisOtpStateAdapter } from "./redis-otp-state.adapter";
export type { RedisOtpStateAdapterOptions } from "./redis-otp-state.adapter";

export { RedisLockoutStateAdapter } from "./redis-lockout-state.adapter";
export type { RedisLockoutStateAdapterOptions } from "./redis-lockout-state.adapter";

export { SessionJwtIssuer } from "./session-jwt.issuer";
export type { SessionJwtIssuerOptions } from "./session-jwt.issuer";

export { NdidDigitalIdAdapter } from "./ndid-digital-id.adapter";

// DI tokens (composition root binds these in Phase 4).
export {
  OTP_STATE_PORT,
  LOCKOUT_STATE_PORT,
  SESSION_ISSUER_PORT,
  DIGITAL_ID_PORT,
} from "./identity-auth.tokens";
