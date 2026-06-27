/**
 * BallotController (modules/ballot-voting/interface) — the authenticated-voter
 * HTTP surface (api-spec.md, base `/api/v1/ballot`):
 *
 *   GET  /ballot?electionId=          → load ballots                    (US-007)
 *   POST /ballot/selections           → save draft selections           (US-008)
 *   GET  /ballot/review?electionId=   → review before confirm           (US-008)
 *   POST /ballot/confirm              → confirm + issue receipt (201)    (US-008/009)
 *   GET  /ballot/receipt?electionId=  → read receipt                     (US-009)
 *
 * The controller is a thin inbound adapter: it authenticates + authorizes via
 * the foundation {@link AuthGuard} + {@link RolesGuard} (`@Roles(VOTER)`),
 * validates input with the foundation {@link ZodValidationPipe}, delegates to
 * the application use cases, and returns the result body UNWRAPPED — the
 * foundation {@link ResponseEnvelopeInterceptor} (applied at the class level)
 * wraps it as `{ data, meta }`. Failures are surfaced by throwing an
 * {@link AppError}, which the {@link GlobalExceptionFilter} renders as the error
 * envelope.
 *
 * ## Error mapping (api-spec.md — Error Mapping เพิ่มเติม)
 * The use cases return application errors (`PollClosedError`,
 * `NoSelectionPendingError` — both VALIDATION/400) and domain errors
 * (`InvalidSelectionError` — VALIDATION/400, `BallotAlreadyConfirmedError` —
 * CONFLICT/409). To emit the api-spec semantic codes + statuses — POLL_CLOSED
 * (422), INVALID_SELECTION (422), BALLOT_ALREADY_CONFIRMED (409),
 * NO_SELECTION_PENDING (422) — they are translated here into the interface-layer
 * {@link AppError}s the GlobalExceptionFilter resolves additively (see
 * `ballot.errors.ts` and the filter's `EXTENDED_CODE_TO_STATUS`). All other
 * failures (e.g. NotFoundError → 404, ValidationError → 400) pass straight
 * through. Confirming an already-confirmed ballot is idempotent (the use case
 * replays the existing receipt with 201) — it is NOT an error.
 *
 * ## Identity / district note
 * As with voter-registration there is no session→Voter resolver port; the
 * authenticated `sub` is treated as the `voterId`, and the district context
 * (`districtCode` + `seatCount`) that LoadBallot needs is resolved at the edge
 * by {@link BallotVoterContextReader} STRICTLY from the voter's own Voter row —
 * never from client input (integrity: a voter cannot load/cast another เขต's
 * ballot). The domain/application stay pure.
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

import { AppError, NotFoundError, Role } from "../../../../core/domain";
import {
  GlobalExceptionFilter,
  ResponseEnvelopeInterceptor,
  ZodValidationPipe,
} from "../../../../core/interface";
import {
  AuthGuard,
  CurrentUser,
  Roles,
  RolesGuard,
  type SessionUser,
} from "../../../../core/infrastructure/auth";
import {
  ConfirmBallot,
  GetReceipt,
  LoadBallot,
  ReviewBallot,
  SelectChoices,
  PollClosedError,
  NoSelectionPendingError,
  type ConfirmBallotResult,
  type GetReceiptResult,
  type LoadBallotResult,
  type ReviewBallotResult,
  type SelectChoicesResult,
} from "../../application";
import { InvalidSelectionError, BallotAlreadyConfirmedError } from "../../domain";
import {
  ConfirmBallotRequestSchema,
  GetReceiptQuerySchema,
  LoadBallotQuerySchema,
  ReviewBallotQuerySchema,
  SelectChoicesRequestSchema,
  type ConfirmBallotRequestDto,
  type GetReceiptQueryDto,
  type LoadBallotQueryDto,
  type ReviewBallotQueryDto,
  type SelectChoicesRequestDto,
} from "./dto/ballot.dto";
import {
  BallotAlreadyConfirmedHttpError,
  InvalidSelectionHttpError,
  NoSelectionPendingHttpError,
  PollClosedHttpError,
} from "./ballot.errors";
import type { BallotVoterContextReader } from "./ballot-voter-context";
import { BALLOT_VOTER_CONTEXT } from "./ballot.tokens";

@Controller("ballot")
@UseGuards(AuthGuard, RolesGuard)
@Roles(Role.VOTER)
@UseInterceptors(ResponseEnvelopeInterceptor)
@UseFilters(GlobalExceptionFilter)
export class BallotController {
  constructor(
    @Inject(LoadBallot) private readonly loadBallot: LoadBallot,
    @Inject(SelectChoices) private readonly selectChoices: SelectChoices,
    @Inject(ReviewBallot) private readonly reviewBallot: ReviewBallot,
    @Inject(ConfirmBallot) private readonly confirmBallot: ConfirmBallot,
    @Inject(GetReceipt) private readonly getReceipt: GetReceipt,
    @Inject(BALLOT_VOTER_CONTEXT)
    private readonly voterContext: BallotVoterContextReader,
  ) {}

  /** Load the voter's GOVERNOR + COUNCIL ballots for an open poll (US-007). */
  @Get()
  @HttpCode(200)
  async load(
    @CurrentUser() user: SessionUser | undefined,
    @Query(new ZodValidationPipe(LoadBallotQuerySchema)) query: LoadBallotQueryDto,
  ): Promise<LoadBallotResult> {
    const voterId = user?.sub ?? "";
    const context = await this.voterContext.resolve(voterId);
    if (context === null) {
      throw new NotFoundError("ไม่พบข้อมูลเขตเลือกตั้งของผู้ลงคะแนน", {
        details: { voterId, electionId: query.electionId },
      });
    }

    const result = await this.loadBallot.execute({
      voterId,
      electionId: query.electionId,
      districtCode: context.districtCode,
      seatCount: context.seatCount,
    });
    if (result.isErr()) {
      throw this.toHttpError(result.error);
    }
    return result.value;
  }

  /** Save the voter's draft selections, validating the ballot rules (US-008). */
  @Post("selections")
  @HttpCode(200)
  async select(
    @CurrentUser() user: SessionUser | undefined,
    @Body(new ZodValidationPipe(SelectChoicesRequestSchema)) body: SelectChoicesRequestDto,
  ): Promise<SelectChoicesResult> {
    const result = await this.selectChoices.execute({
      voterId: user?.sub ?? "",
      electionId: body.electionId,
      selections: body.selections,
    });
    if (result.isErr()) {
      throw this.toHttpError(result.error);
    }
    return result.value;
  }

  /** Summarize the voter's draft selections before confirm (US-008). */
  @Get("review")
  @HttpCode(200)
  async review(
    @CurrentUser() user: SessionUser | undefined,
    @Query(new ZodValidationPipe(ReviewBallotQuerySchema)) query: ReviewBallotQueryDto,
  ): Promise<ReviewBallotResult> {
    const result = await this.reviewBallot.execute({
      voterId: user?.sub ?? "",
      electionId: query.electionId,
    });
    if (result.isErr()) {
      throw this.toHttpError(result.error);
    }
    return result.value;
  }

  /**
   * Confirm and submit the ballot → issue receipt (US-008/009). Returns 201.
   * Idempotent: confirming an already-confirmed ballot replays the existing
   * receipt (P-BV2) rather than erroring.
   */
  @Post("confirm")
  @HttpCode(201)
  async confirm(
    @CurrentUser() user: SessionUser | undefined,
    @Body(new ZodValidationPipe(ConfirmBallotRequestSchema)) body: ConfirmBallotRequestDto,
  ): Promise<ConfirmBallotResult> {
    const result = await this.confirmBallot.execute({
      voterId: user?.sub ?? "",
      electionId: body.electionId,
    });
    if (result.isErr()) {
      throw this.toHttpError(result.error);
    }
    return result.value;
  }

  /** Read the voter's opaque voting receipt — no ballot content (US-009, P-BV3). */
  @Get("receipt")
  @HttpCode(200)
  async receipt(
    @CurrentUser() user: SessionUser | undefined,
    @Query(new ZodValidationPipe(GetReceiptQuerySchema)) query: GetReceiptQueryDto,
  ): Promise<GetReceiptResult> {
    const result = await this.getReceipt.execute({
      voterId: user?.sub ?? "",
      electionId: query.electionId,
    });
    if (result.isErr()) {
      throw this.toHttpError(result.error);
    }
    return result.value;
  }

  /**
   * Translates the ballot domain/application errors into the api-spec interface
   * errors (POLL_CLOSED 422 / INVALID_SELECTION 422 / BALLOT_ALREADY_CONFIRMED
   * 409 / NO_SELECTION_PENDING 422). Any other AppError (NotFoundError,
   * ValidationError, DependencyUnavailableError, …) is rethrown unchanged for
   * the foundation filter to map.
   */
  private toHttpError(error: AppError): AppError {
    if (error instanceof PollClosedError) {
      return new PollClosedHttpError(error.message, this.detailsOf(error));
    }
    if (error instanceof NoSelectionPendingError) {
      return new NoSelectionPendingHttpError(error.message, this.detailsOf(error));
    }
    if (error instanceof InvalidSelectionError) {
      return new InvalidSelectionHttpError(error.message, this.detailsOf(error));
    }
    if (error instanceof BallotAlreadyConfirmedError) {
      return new BallotAlreadyConfirmedHttpError(error.message, this.detailsOf(error));
    }
    return error;
  }

  /** Preserves the source error's structured details on the remapped error. */
  private detailsOf(error: AppError): { details?: Record<string, unknown> } {
    return error.details === undefined ? {} : { details: error.details };
  }
}
