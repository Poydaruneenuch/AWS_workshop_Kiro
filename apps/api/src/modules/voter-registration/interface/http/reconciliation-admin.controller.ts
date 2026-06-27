/**
 * ReconciliationAdminController (modules/voter-registration/interface) — the
 * EC-admin reconciliation surface (api-spec.md, base `/api/v1/voter/admin`,
 * RBAC EC_ADMIN):
 *
 *   POST reconcile  → manually reconcile PENDING_RECONCILIATION casts (US-004)
 *                     → { scanned, reconciled, duplicatesDetected }
 *
 * A thin inbound adapter: authenticates + authorizes via the foundation
 * {@link AuthGuard} + {@link RolesGuard} (`@Roles(EC_ADMIN)`), validates input
 * with the foundation {@link ZodValidationPipe}, delegates to the
 * {@link ReconcilePendingVotes} use case, and returns the run summary UNWRAPPED —
 * the foundation {@link ResponseEnvelopeInterceptor} wraps it as `{ data, meta }`.
 * Use-case failures throw the {@link AppError} for the
 * {@link GlobalExceptionFilter} to render.
 *
 * The same use case also runs on a timer via the infrastructure
 * `ReconciliationScheduler`; the use case is idempotent (correctness.md P-VR2),
 * so the manual endpoint and the scheduled job can never conflict.
 *
 * The provided cross-unit `DoubleVoteCheckPort` (CheckDoubleVote) is exposed by
 * the module as an injectable provider (no HTTP route — consumed in-process by
 * ballot-voting later).
 *
 * Interface layer: may import NestJS + the application use cases; it does not
 * reach into domain internals.
 */
import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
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
import { ReconcilePendingVotes } from "../../application";
import {
  ReconcileRequestSchema,
  type ReconcileRequestDto,
} from "./dto/voter-registration.dto";

/** Response of `POST admin/reconcile` (api-spec.md). */
export interface ReconcileResponse {
  /** Total pending casts examined. */
  readonly scanned: number;
  /** Count resolved to RECONCILED (no booth conflict). */
  readonly reconciled: number;
  /** Count resolved to DUPLICATE_DETECTED (booth conflict). */
  readonly duplicatesDetected: number;
}

@Controller("voter/admin")
@UseGuards(AuthGuard, RolesGuard)
@Roles(Role.EC_ADMIN)
@UseInterceptors(ResponseEnvelopeInterceptor)
@UseFilters(GlobalExceptionFilter)
export class ReconciliationAdminController {
  constructor(
    @Inject(ReconcilePendingVotes)
    private readonly reconcilePendingVotes: ReconcilePendingVotes,
  ) {}

  /** Manually reconcile pending vote casts, optionally scoped to one election. */
  @Post("reconcile")
  @HttpCode(200)
  async reconcile(
    @Body(new ZodValidationPipe(ReconcileRequestSchema))
    body: ReconcileRequestDto,
  ): Promise<ReconcileResponse> {
    const result = await this.reconcilePendingVotes.execute(
      body.electionId === undefined ? {} : { electionId: body.electionId },
    );
    if (result.isErr()) {
      throw result.error;
    }
    const { scanned, reconciled, duplicatesDetected } = result.value;
    return { scanned, reconciled, duplicatesDetected };
  }
}
