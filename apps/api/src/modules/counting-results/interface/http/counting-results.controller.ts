/**
 * CountingResultsController (modules/counting-results/interface) — the
 * counting-results HTTP surface (api-spec.md, base `/api/v1/counting`):
 *
 *   POST /counting/:electionId/key-shares  (EC_ADMIN) → SubmitDecryptionKeyShare
 *   POST /counting/:electionId/tally       (EC_ADMIN) → TallyVotes
 *   POST /counting/:electionId/publish     (EC_ADMIN) → PublishResults
 *   GET  /counting/:electionId/results     (public)   → GetResults
 *   GET  /counting/:electionId/verify      (public)   → VerifyVoteInclusion
 *
 * The controller is a thin inbound adapter: it authenticates + authorizes the
 * three administrative endpoints via the foundation {@link AuthGuard} +
 * {@link RolesGuard} (`@Roles(Role.EC_ADMIN)`), validates input with the
 * foundation {@link ZodValidationPipe}, delegates to the application use cases,
 * and returns the result body UNWRAPPED — the foundation
 * {@link ResponseEnvelopeInterceptor} (applied at the class level) wraps it as
 * `{ data, meta }`. The two PUBLIC read endpoints (`results`, `verify`) carry NO
 * guards, matching the observer / media transparency requirement (api-spec.md).
 *
 * ## RBAC note (EC_ADMIN | TRUSTEE)
 * api-spec.md gates `key-shares` to `EC_ADMIN | TRUSTEE`. The foundation
 * {@link Role} enum (VOTER / EC_ADMIN / OBSERVER / PUBLIC) has no `TRUSTEE` role,
 * and the role enum is frozen foundation domain (out of this phase's scope). The
 * endpoint is therefore gated to `EC_ADMIN`: trustee submissions are performed
 * under an EC_ADMIN-managed session, and the submitting trustee is identified by
 * the `trusteeId` in the body (not by the auth principal). See the phase report.
 *
 * ## Error mapping (api-spec.md — Error Mapping)
 * Use-case failures are surfaced by mapping the returned {@link AppError} to its
 * documented HTTP status + semantic code via {@link toCountingHttpError}
 * (POLL_OPEN / THRESHOLD_NOT_MET / INVALID_DLEQ_PROOF / KEY_UNAVAILABLE /
 * NOT_FOUND), then throwing. Errors not in that table pass through unchanged for
 * the {@link GlobalExceptionFilter} to map by their foundation code (e.g.
 * ConflictError → 409). No domain error is mutated.
 *
 * Interface layer: may import NestJS + the application use cases/ports; it does
 * not reach into domain internals.
 */
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";

import { Role } from "../../../../core/domain";
import {
  GlobalExceptionFilter,
  ResponseEnvelopeInterceptor,
  ZodValidationPipe,
} from "../../../../core/interface";
import { AuthGuard, Roles, RolesGuard } from "../../../../core/infrastructure/auth";
import {
  GetResults,
  PublishResults,
  SubmitDecryptionKeyShare,
  TallyVotes,
  VerifyVoteInclusion,
  type PublishedResultsView,
  type PublishResultsResult,
  type SubmitDecryptionKeyShareResult,
  type TallyVotesResult,
  type VerifyVoteInclusionResult,
} from "../../application";
import { toCountingHttpError } from "./counting-error.mapping";
import {
  ElectionIdParamSchema,
  SubmitKeySharesBodySchema,
  VerifyQuerySchema,
  type ElectionIdParamDto,
  type SubmitKeySharesBodyDto,
  type VerifyQueryDto,
} from "./dto/counting.dto";

@Controller("counting")
@UseInterceptors(ResponseEnvelopeInterceptor)
@UseFilters(GlobalExceptionFilter)
export class CountingResultsController {
  constructor(
    @Inject(SubmitDecryptionKeyShare)
    private readonly submitDecryptionKeyShare: SubmitDecryptionKeyShare,
    @Inject(TallyVotes) private readonly tallyVotes: TallyVotes,
    @Inject(PublishResults) private readonly publishResults: PublishResults,
    @Inject(GetResults) private readonly getResults: GetResults,
    @Inject(VerifyVoteInclusion) private readonly verifyVoteInclusion: VerifyVoteInclusion,
  ) {}

  /**
   * A trustee submits its verifiable partial decryptions + DLEQ proofs
   * (US-013.2). 422 POLL_OPEN before close, 422 INVALID_DLEQ_PROOF on a bad
   * proof, 409 CONFLICT on an idempotent replay path.
   */
  @Post(":electionId/key-shares")
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(Role.EC_ADMIN)
  async submitKeyShares(
    @Param(new ZodValidationPipe(ElectionIdParamSchema)) params: ElectionIdParamDto,
    @Body(new ZodValidationPipe(SubmitKeySharesBodySchema)) body: SubmitKeySharesBodyDto,
  ): Promise<SubmitDecryptionKeyShareResult> {
    const result = await this.submitDecryptionKeyShare.execute({
      electionId: params.electionId,
      trusteeId: body.trusteeId,
      partials: body.partials,
    });
    if (result.isErr()) {
      throw toCountingHttpError(result.error);
    }
    return result.value;
  }

  /**
   * Threshold-decrypts + tallies the election once the poll is closed and `k`
   * partials are collected (US-013/US-014). 422 POLL_OPEN / 422 THRESHOLD_NOT_MET
   * / 503 KEY_UNAVAILABLE / 409 ALREADY_DECRYPTED on the respective failures.
   */
  @Post(":electionId/tally")
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(Role.EC_ADMIN)
  async tally(
    @Param(new ZodValidationPipe(ElectionIdParamSchema)) params: ElectionIdParamDto,
  ): Promise<TallyVotesResult> {
    const result = await this.tallyVotes.execute({ electionId: params.electionId });
    if (result.isErr()) {
      throw toCountingHttpError(result.error);
    }
    return result.value;
  }

  /**
   * Publishes the decrypted results + universal-verifiability transcript and
   * emits `counting.results.published` (US-014).
   */
  @Post(":electionId/publish")
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(Role.EC_ADMIN)
  async publish(
    @Param(new ZodValidationPipe(ElectionIdParamSchema)) params: ElectionIdParamDto,
  ): Promise<PublishResultsResult> {
    const result = await this.publishResults.execute({ electionId: params.electionId });
    if (result.isErr()) {
      throw toCountingHttpError(result.error);
    }
    return result.value;
  }

  /**
   * PUBLIC read of an election's published results (US-014): governor citywide +
   * per-district council + turnout / no-vote + verification refs. 404 NOT_FOUND
   * when the tally has not been published yet (fail-closed public read).
   */
  @Get(":electionId/results")
  async results(
    @Param(new ZodValidationPipe(ElectionIdParamSchema)) params: ElectionIdParamDto,
  ): Promise<PublishedResultsView> {
    const result = await this.getResults.execute({ electionId: params.electionId });
    if (result.isErr()) {
      throw toCountingHttpError(result.error);
    }
    return result.value;
  }

  /**
   * PUBLIC individual verifiability (US-015): proves a vote (by opaque
   * `trackingId` = vote-crypto voteToken) is recorded + included under the
   * published Merkle root + whether it has been counted — WITHOUT ballot
   * content. 404 NOT_FOUND when the token is not on the bulletin board.
   */
  @Get(":electionId/verify")
  async verify(
    @Param(new ZodValidationPipe(ElectionIdParamSchema)) params: ElectionIdParamDto,
    @Query(new ZodValidationPipe(VerifyQuerySchema)) query: VerifyQueryDto,
  ): Promise<VerifyVoteInclusionResult> {
    const result = await this.verifyVoteInclusion.execute({
      electionId: params.electionId,
      trackingId: query.trackingId,
    });
    if (result.isErr()) {
      throw toCountingHttpError(result.error);
    }
    return result.value;
  }
}
