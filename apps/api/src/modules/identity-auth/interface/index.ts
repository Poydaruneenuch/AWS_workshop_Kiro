/**
 * identity-auth/interface — inbound adapters (NestJS) for the authentication
 * flow (Clean Architecture interface layer).
 *
 * Exposes the {@link AuthFlowController} (POST identity/start, identity/callback,
 * otp/send, otp/verify), its request DTO schemas, the interface-layer HTTP
 * errors (ACCOUNT_LOCKED → 423, OTP_EXPIRED → 410), and the OIDC config token
 * the composition root binds. The controller depends only on the application
 * use cases + foundation building blocks (ZodValidationPipe, AppError); port →
 * adapter wiring happens in the identity-auth NestJS module.
 */
export * from "./http";
