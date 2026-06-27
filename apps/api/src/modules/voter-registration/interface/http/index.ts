/**
 * voter-registration HTTP interface adapters
 * (modules/voter-registration/interface/http).
 *
 * Exposes the authenticated-voter + EC-admin controllers, their request/query
 * DTO schemas, the interface-layer HTTP errors (NOT_ELIGIBLE → 403,
 * ALREADY_REGISTERED → 409, REGISTRATION_CLOSED → 422), and the DI tokens the
 * composition root binds. Controllers depend only on the application use cases /
 * ports + foundation building blocks (guards, ZodValidationPipe, envelope
 * interceptor, exception filter); port → adapter wiring happens in the module.
 */
export {
  VoterRegistrationController,
  type EligibilityCheckResponse,
  type RegisterResponse,
  type MeResponse,
} from "./voter-registration.controller";

export {
  ReconciliationAdminController,
  type ReconcileResponse,
} from "./reconciliation-admin.controller";

export {
  EligibilityCheckRequestSchema,
  RegisterRequestSchema,
  MeQuerySchema,
  ReconcileRequestSchema,
  type EligibilityCheckRequestDto,
  type RegisterRequestDto,
  type MeQueryDto,
  type ReconcileRequestDto,
} from "./dto/voter-registration.dto";

export {
  VoterRegistrationErrorCode,
  NotEligibleHttpError,
  AlreadyRegisteredHttpError,
  RegistrationClosedHttpError,
} from "./voter-registration.errors";

export {
  REGISTRATION_REPOSITORY,
  VOTE_CAST_REPOSITORY,
  DOUBLE_VOTE_CHECK_PORT,
} from "./voter-registration.tokens";
