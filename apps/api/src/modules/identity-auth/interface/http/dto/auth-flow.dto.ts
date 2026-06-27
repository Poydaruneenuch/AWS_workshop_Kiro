/**
 * Request DTOs for the {@link AuthFlowController} (api-spec.md — Endpoints).
 *
 * Each schema is a zod object validated by the foundation {@link ZodValidationPipe}
 * (a failure becomes a 400 VALIDATION_ERROR envelope). Schemas are `.strict()`
 * so unexpected fields are rejected rather than silently dropped. Interface
 * layer: importing `zod` here is allowed (only domain/application stay pure).
 */
import { z } from "zod";

/** Delivery channels accepted for OTP dispatch (mirrors DigitalIdOtpChannel). */
export const OtpChannelSchema = z.enum(["sms", "email"]);

/**
 * `POST /api/v1/auth/identity/start` — begins OIDC Authorization Code + PKCE.
 *
 * No required input; an optional `redirectUri` overrides the configured default
 * (e.g. for multiple registered SPA callbacks).
 */
export const IdentityStartRequestSchema = z
  .object({
    redirectUri: z.string().url().optional(),
  })
  .strict();
export type IdentityStartRequestDto = z.infer<typeof IdentityStartRequestSchema>;

/**
 * `POST /api/v1/auth/identity/callback` — exchanges the authorization code.
 *
 * `state` echoes the value issued by `identity/start`; `codeVerifier` is the
 * PKCE verifier (RFC 7636) the client retained.
 */
export const IdentityCallbackRequestSchema = z
  .object({
    code: z.string().min(1),
    state: z.string().min(1),
    codeVerifier: z.string().min(1).optional(),
  })
  .strict();
export type IdentityCallbackRequestDto = z.infer<typeof IdentityCallbackRequestSchema>;

/**
 * `POST /api/v1/auth/otp/send` — sends an OTP to an identity-verified subject.
 *
 * `subject` is the verified OIDC `sub` returned by `identity/callback`; it is
 * threaded through the request because the flow keeps no server-side session
 * store (state lives only in Redis keyed by the later `otpRef`).
 */
export const OtpSendRequestSchema = z
  .object({
    sessionId: z.string().min(1),
    subject: z.string().min(1),
    channel: OtpChannelSchema.optional(),
  })
  .strict();
export type OtpSendRequestDto = z.infer<typeof OtpSendRequestSchema>;

/**
 * `POST /api/v1/auth/otp/verify` — verifies the submitted OTP and issues a JWT.
 */
export const OtpVerifyRequestSchema = z
  .object({
    sessionId: z.string().min(1),
    otpRef: z.string().min(1),
    code: z.string().min(1),
  })
  .strict();
export type OtpVerifyRequestDto = z.infer<typeof OtpVerifyRequestSchema>;
