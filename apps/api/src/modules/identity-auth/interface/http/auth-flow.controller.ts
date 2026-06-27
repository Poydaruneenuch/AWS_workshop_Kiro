/**
 * AuthFlowController (modules/identity-auth/interface) — the public HTTP surface
 * of the pre-vote authentication flow (api-spec.md, base `/api/v1/auth`):
 *
 *   POST identity/start    → begin OIDC Authorization Code + PKCE
 *   POST identity/callback → exchange code → verify identity → AuthSession
 *   POST otp/send          → dispatch an OTP to the verified subject
 *   POST otp/verify        → verify OTP → issue internal session JWT
 *
 * The controller is a thin inbound adapter: it validates input with the
 * foundation {@link ZodValidationPipe}, delegates to the application use cases,
 * and translates their results to HTTP. Successful bodies are returned
 * unwrapped — the foundation {@link ResponseEnvelopeInterceptor} wraps them as
 * `{ data, meta }`. Failures are surfaced by throwing an {@link AppError} for
 * the {@link GlobalExceptionFilter} to render as the error envelope.
 *
 * OTP-verify outcome → HTTP (api-spec.md):
 *   authenticated → 200 `{ accessToken, expiresIn, subject, role }`
 *   invalid       → 401 UNAUTHORIZED (`details.remainingAttempts`)
 *   locked        → 423 ACCOUNT_LOCKED (`details.lockedUntil`)
 *   expired       → 410 OTP_EXPIRED
 *
 * Interface layer: may import NestJS + the application use cases/tokens; it does
 * not reach into domain internals beyond the foundation primitives (Role).
 */
import { randomUUID, createHash, randomBytes } from "node:crypto";

import { Body, Controller, HttpCode, Inject, Post } from "@nestjs/common";

import { Role, UnauthorizedError } from "../../../../core/domain";
import { ZodValidationPipe } from "../../../../core/interface";
import {
  RequestOtp,
  StartIdentityVerification,
  VerifyOtp,
  type RequestOtpRequest,
  type StartIdentityVerificationRequest,
} from "../../application";
import {
  IdentityCallbackRequestSchema,
  IdentityStartRequestSchema,
  OtpSendRequestSchema,
  OtpVerifyRequestSchema,
  type IdentityCallbackRequestDto,
  type IdentityStartRequestDto,
  type OtpSendRequestDto,
  type OtpVerifyRequestDto,
} from "./dto/auth-flow.dto";
import { AccountLockedHttpError, OtpExpiredHttpError } from "./auth-flow.errors";
import {
  IDENTITY_AUTH_OIDC_CONFIG,
  type IdentityAuthOidcConfig,
} from "./identity-auth-oidc.config";

/** Response of `POST identity/start`. */
export interface IdentityStartResponse {
  /** Provider authorization URL (Authorization Code + PKCE) to redirect to. */
  readonly authorizationUrl: string;
  /** Opaque anti-CSRF state to echo back on callback. */
  readonly state: string;
  /** PKCE S256 code challenge embedded in {@link authorizationUrl}. */
  readonly codeChallenge: string;
}

/** Response of `POST identity/callback`. */
export interface IdentityCallbackResponse {
  /** Server-generated authentication session id (carried through the flow). */
  readonly sessionId: string;
  /** Verified OIDC subject (`sub`) — supply to `otp/send`. */
  readonly subject: string;
  /** Resulting flow state (IDENTITY_VERIFIED). */
  readonly status: string;
}

/** Response of `POST otp/send`. */
export interface OtpSendResponse {
  /** Echoes the request session id. */
  readonly sessionId: string;
  /** Opaque OTP reference to submit to `otp/verify`. */
  readonly otpRef: string;
  /** When the OTP expires (ISO-8601). */
  readonly expiresAt: string;
  /** Channel the OTP was delivered on. */
  readonly channel: string;
}

/** Response of a successful `POST otp/verify`. */
export interface OtpVerifyResponse {
  /** Signed internal session token (Bearer, ~15 min, no refresh). */
  readonly accessToken: string;
  /** Token lifetime in seconds. */
  readonly expiresIn: number;
  /** Authenticated subject (`sub`). */
  readonly subject: string;
  /** Role granted to the session. */
  readonly role: Role;
}

@Controller("auth")
export class AuthFlowController {
  constructor(
    @Inject(StartIdentityVerification)
    private readonly startIdentityVerification: StartIdentityVerification,
    @Inject(RequestOtp)
    private readonly requestOtp: RequestOtp,
    @Inject(VerifyOtp)
    private readonly verifyOtp: VerifyOtp,
    @Inject(IDENTITY_AUTH_OIDC_CONFIG)
    private readonly oidc: IdentityAuthOidcConfig,
  ) {}

  /** Begin OIDC Authorization Code + PKCE: returns the provider redirect URL. */
  @Post("identity/start")
  @HttpCode(200)
  start(
    @Body(new ZodValidationPipe(IdentityStartRequestSchema))
    body: IdentityStartRequestDto,
  ): IdentityStartResponse {
    const state = base64Url(randomBytes(24));
    const codeVerifier = base64Url(randomBytes(32));
    const codeChallenge = base64Url(createHash("sha256").update(codeVerifier).digest());
    const redirectUri = body.redirectUri ?? this.oidc.redirectUri;

    const params = new URLSearchParams({
      response_type: "code",
      client_id: this.oidc.clientId,
      redirect_uri: redirectUri,
      scope: this.oidc.scope ?? "openid",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    return {
      authorizationUrl: `${this.oidc.authorizationEndpoint}?${params.toString()}`,
      state,
      codeChallenge,
    };
  }

  /** Exchange the authorization code, verify identity, and create the session. */
  @Post("identity/callback")
  @HttpCode(200)
  async callback(
    @Body(new ZodValidationPipe(IdentityCallbackRequestSchema))
    body: IdentityCallbackRequestDto,
  ): Promise<IdentityCallbackResponse> {
    const request: StartIdentityVerificationRequest = {
      sessionId: randomUUID(),
      authorizationCode: body.code,
      redirectUri: this.oidc.redirectUri,
      ...(body.codeVerifier === undefined ? {} : { codeVerifier: body.codeVerifier }),
    };

    const result = await this.startIdentityVerification.execute(request);
    if (result.isErr()) {
      throw result.error;
    }

    const { sessionId, subject, status } = result.value;
    return { sessionId, subject, status };
  }

  /** Send an OTP to the identity-verified subject. */
  @Post("otp/send")
  @HttpCode(200)
  async sendOtp(
    @Body(new ZodValidationPipe(OtpSendRequestSchema))
    body: OtpSendRequestDto,
  ): Promise<OtpSendResponse> {
    const request: RequestOtpRequest = {
      sessionId: body.sessionId,
      subject: body.subject,
      ...(body.channel === undefined ? {} : { channel: body.channel }),
    };

    const result = await this.requestOtp.execute(request);
    if (result.isErr()) {
      throw result.error;
    }

    const { sessionId, otpRef, expiresAt, channel } = result.value;
    return { sessionId, otpRef, expiresAt, channel };
  }

  /** Verify the OTP and, on success, issue an internal session JWT. */
  @Post("otp/verify")
  @HttpCode(200)
  async verifyOtpCode(
    @Body(new ZodValidationPipe(OtpVerifyRequestSchema))
    body: OtpVerifyRequestDto,
  ): Promise<OtpVerifyResponse> {
    const result = await this.verifyOtp.execute({
      sessionId: body.sessionId,
      otpRef: body.otpRef,
      code: body.code,
    });
    if (result.isErr()) {
      throw result.error;
    }

    const outcome = result.value;
    switch (outcome.status) {
      case "authenticated":
        return {
          accessToken: outcome.accessToken,
          expiresIn: outcome.expiresIn,
          subject: outcome.subject,
          role: outcome.role,
        };
      case "invalid":
        throw new UnauthorizedError("รหัส OTP ไม่ถูกต้อง", {
          details: { remainingAttempts: outcome.remainingAttempts },
        });
      case "locked":
        throw new AccountLockedHttpError(undefined, {
          details: { lockedUntil: outcome.lockedUntil },
        });
      case "expired":
        throw new OtpExpiredHttpError();
    }
  }
}

/** URL-safe, unpadded Base64 (RFC 7636 §A) for PKCE / state values. */
function base64Url(buffer: Buffer): string {
  return buffer.toString("base64url");
}
