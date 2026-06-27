/**
 * VoterRegistrationController (modules/voter-registration/interface) — the
 * authenticated-voter HTTP surface (api-spec.md, base `/api/v1/voter`):
 *
 *   POST eligibility/check   → check voting eligibility            (US-001)
 *   POST registrations       → register online for an election     (US-002)
 *   GET  registrations/me    → read own registration + vote status
 *
 * The controller is a thin inbound adapter: it authenticates via the foundation
 * {@link AuthGuard}, validates input with the foundation {@link ZodValidationPipe},
 * delegates to the application use cases, and returns the result body UNWRAPPED —
 * the foundation {@link ResponseEnvelopeInterceptor} (applied at the class level)
 * wraps it as `{ data, meta }`. Failures are surfaced by throwing an
 * {@link AppError}, which the {@link GlobalExceptionFilter} renders as the error
 * envelope.
 *
 * ## Error mapping (api-spec.md — Error Mapping เพิ่มเติม)
 * The completed use cases return the domain errors `NotEligibleError` (FORBIDDEN),
 * `AlreadyRegisteredError` (CONFLICT) and `RegistrationClosedError` (CONFLICT).
 * To emit the api-spec semantic codes + statuses — NOT_ELIGIBLE (403),
 * ALREADY_REGISTERED (409), REGISTRATION_CLOSED (**422**, distinct from 409) —
 * they are translated here into the interface-layer {@link AppError}s the
 * GlobalExceptionFilter resolves additively (see `voter-registration.errors.ts`
 * and the filter's `EXTENDED_CODE_TO_STATUS`). All other failures (e.g.
 * DependencyUnavailableError → 503, ValidationError → 400) pass straight through.
 *
 * ## Identity note (GET registrations/me)
 * The repositories are keyed by the opaque `voterId`; there is no port that
 * resolves a `voterId` from the authenticated session subject (the shared-kernel
 * Voter row carries no OIDC subject — data-model.md). The endpoint therefore
 * treats the authenticated `sub` as the voter identifier and scopes the read by
 * a required `?electionId=`. A production identity link (session ↔ voter) is
 * future work; the contract + wiring here are correct and forward-compatible.
 *
 * Interface layer: may import NestJS + the application use cases/ports + the
 * domain error types; it does not reach into domain internals.
 */
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";

import { AppError } from "../../../../core/domain";
import {
  GlobalExceptionFilter,
  ResponseEnvelopeInterceptor,
  ZodValidationPipe,
} from "../../../../core/interface";
import {
  AuthGuard,
  CurrentUser,
  type SessionUser,
} from "../../../../core/infrastructure/auth";
import {
  CheckEligibility,
  RegisterOnlineVoting,
  type RegistrationRepository,
  type VoteCastRepository,
} from "../../application";
import {
  AlreadyRegisteredError,
  NotEligibleError,
  RegistrationClosedError,
  type RegistrationStatus,
  type VoteCastState,
  type VoteChannel,
} from "../../domain";
import {
  EligibilityCheckRequestSchema,
  MeQuerySchema,
  RegisterRequestSchema,
  type EligibilityCheckRequestDto,
  type MeQueryDto,
  type RegisterRequestDto,
} from "./dto/voter-registration.dto";
import {
  AlreadyRegisteredHttpError,
  NotEligibleHttpError,
  RegistrationClosedHttpError,
} from "./voter-registration.errors";
import {
  REGISTRATION_REPOSITORY,
  VOTE_CAST_REPOSITORY,
} from "./voter-registration.tokens";

/** Response of `POST eligibility/check` (non-PII; no internal voterId). */
export type EligibilityCheckResponse =
  | { readonly eligible: true; readonly districtCode: string }
  | { readonly eligible: false; readonly reasons: readonly string[] };

/** Response of `POST registrations`. */
export interface RegisterResponse {
  readonly registrationId: string;
  readonly status: RegistrationStatus;
  readonly confirmationRef: string;
  readonly districtCode: string;
}

/** Response of `GET registrations/me`. */
export interface MeResponse {
  readonly registration: {
    readonly status: RegistrationStatus;
    readonly districtCode: string;
  } | null;
  readonly voteCast: {
    readonly state: VoteCastState;
    readonly channel: VoteChannel;
  } | null;
}

@Controller("voter")
@UseGuards(AuthGuard)
@UseInterceptors(ResponseEnvelopeInterceptor)
@UseFilters(GlobalExceptionFilter)
export class VoterRegistrationController {
  constructor(
    @Inject(CheckEligibility)
    private readonly checkEligibility: CheckEligibility,
    @Inject(RegisterOnlineVoting)
    private readonly registerOnlineVoting: RegisterOnlineVoting,
    @Inject(REGISTRATION_REPOSITORY)
    private readonly registrations: RegistrationRepository,
    @Inject(VOTE_CAST_REPOSITORY)
    private readonly voteCasts: VoteCastRepository,
  ) {}

  /** Check voting eligibility from the Civil Registry ACL (US-001). */
  @Post("eligibility/check")
  @HttpCode(200)
  async checkEligibilityHandler(
    @Body(new ZodValidationPipe(EligibilityCheckRequestSchema))
    body: EligibilityCheckRequestDto,
  ): Promise<EligibilityCheckResponse> {
    const result = await this.checkEligibility.execute({ nationalId: body.nationalId });
    if (result.isErr()) {
      throw result.error;
    }
    const decision = result.value;
    // Strip the internal voterId — it is never exposed over HTTP (PDPA).
    if (decision.eligible) {
      return { eligible: true, districtCode: decision.districtCode };
    }
    return { eligible: false, reasons: decision.reasons };
  }

  /** Register the voter online for an election within the open window (US-002). */
  @Post("registrations")
  @HttpCode(201)
  async register(
    @Body(new ZodValidationPipe(RegisterRequestSchema))
    body: RegisterRequestDto,
  ): Promise<RegisterResponse> {
    const result = await this.registerOnlineVoting.execute({
      electionId: body.electionId,
      nationalId: body.nationalId,
    });
    if (result.isErr()) {
      throw this.toHttpError(result.error);
    }
    const value = result.value;
    return {
      registrationId: value.registrationId,
      status: value.status,
      confirmationRef: value.confirmationRef,
      districtCode: value.districtCode,
    };
  }

  /** Read the authenticated voter's registration + vote-cast status. */
  @Get("registrations/me")
  @HttpCode(200)
  async me(
    @CurrentUser() user: SessionUser | undefined,
    @Query(new ZodValidationPipe(MeQuerySchema)) query: MeQueryDto,
  ): Promise<MeResponse> {
    // AuthGuard guarantees a user; treat the session subject as the voter id.
    const voterId = user?.sub ?? "";
    const [registration, voteCast] = await Promise.all([
      this.registrations.findByVoterAndElection(voterId, query.electionId),
      this.voteCasts.findByVoterAndElection(voterId, query.electionId),
    ]);

    return {
      registration:
        registration === null
          ? null
          : { status: registration.status, districtCode: registration.districtCode.value },
      voteCast:
        voteCast === null ? null : { state: voteCast.state, channel: voteCast.channel },
    };
  }

  /**
   * Translates the registration domain errors into the api-spec interface errors
   * (NOT_ELIGIBLE 403 / ALREADY_REGISTERED 409 / REGISTRATION_CLOSED 422). Any
   * other AppError (DependencyUnavailableError, ValidationError, …) is rethrown
   * unchanged for the foundation filter to map.
   */
  private toHttpError(error: AppError): AppError {
    if (error instanceof RegistrationClosedError) {
      return new RegistrationClosedHttpError(error.message, this.detailsOf(error));
    }
    if (error instanceof NotEligibleError) {
      return new NotEligibleHttpError(error.message, this.detailsOf(error));
    }
    if (error instanceof AlreadyRegisteredError) {
      return new AlreadyRegisteredHttpError(error.message, this.detailsOf(error));
    }
    return error;
  }

  /** Preserves the domain error's structured details on the remapped error. */
  private detailsOf(error: AppError): { details?: Record<string, unknown> } {
    return error.details === undefined ? {} : { details: error.details };
  }
}
