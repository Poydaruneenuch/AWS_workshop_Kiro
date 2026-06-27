/**
 * identity-auth HTTP interface adapters (modules/identity-auth/interface/http).
 */
export {
  AuthFlowController,
  type IdentityStartResponse,
  type IdentityCallbackResponse,
  type OtpSendResponse,
  type OtpVerifyResponse,
} from "./auth-flow.controller";

export {
  IdentityStartRequestSchema,
  IdentityCallbackRequestSchema,
  OtpSendRequestSchema,
  OtpVerifyRequestSchema,
  OtpChannelSchema,
  type IdentityStartRequestDto,
  type IdentityCallbackRequestDto,
  type OtpSendRequestDto,
  type OtpVerifyRequestDto,
} from "./dto/auth-flow.dto";

export {
  AccountLockedHttpError,
  OtpExpiredHttpError,
  IdentityAuthErrorCode,
} from "./auth-flow.errors";

export {
  IDENTITY_AUTH_OIDC_CONFIG,
  DEFAULT_IDENTITY_AUTH_OIDC_CONFIG,
  type IdentityAuthOidcConfig,
} from "./identity-auth-oidc.config";
