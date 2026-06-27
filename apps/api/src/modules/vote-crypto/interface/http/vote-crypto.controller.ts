/**
 * VoteCryptoController (modules/vote-crypto/interface) — the authenticated-voter
 * HTTP surface (api-spec.md, base `/api/v1/votes`):
 *
 *   GET /votes/encryption-key?electionId=  → election public key + params (US-011)
 *
 * The controller is a thin inbound adapter: it authenticates + authorizes via
 * the foundation {@link AuthGuard} + {@link RolesGuard} (`@Roles(VOTER)`),
 * validates input with the foundation {@link ZodValidationPipe}, delegates to
 * the {@link GetElectionEncryptionKey} use case, and returns the result body
 * UNWRAPPED — the foundation {@link ResponseEnvelopeInterceptor} (applied at the
 * class level) wraps it as `{ data, meta }`. Failures are surfaced by throwing
 * the {@link AppError} the use case returns, which the {@link GlobalExceptionFilter}
 * renders as the error envelope.
 *
 * ## Error mapping (api-spec.md — Error Mapping)
 * The encryption-key use case fails closed with {@link ElectionKeyUnavailableError}
 * when no published key is available. That error already carries the foundation
 * `DEPENDENCY_UNAVAILABLE` code, which the GlobalExceptionFilter maps to 503
 * (KEY_UNAVAILABLE semantics — api-spec.md). No additive code→status mapping is
 * required: the foundation filter already resolves it, so the error is rethrown
 * unchanged.
 *
 * ## Submission path note
 * Encrypted-vote submission is NOT a public endpoint here — it flows through the
 * ballot-voting confirm hand-off (`BallotConfirmationConsumerPort`, D3-9). This
 * controller exposes only the read-only encryption-key endpoint.
 *
 * Interface layer: may import NestJS + the application use cases/ports; it does
 * not reach into domain internals.
 */
import {
  Controller,
  Get,
  HttpCode,
  Inject,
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
import {
  AuthGuard,
  Roles,
  RolesGuard,
} from "../../../../core/infrastructure/auth";
import {
  GetElectionEncryptionKey,
  type GetElectionEncryptionKeyResult,
} from "../../application";
import {
  GetEncryptionKeyQuerySchema,
  type GetEncryptionKeyQueryDto,
} from "./dto/vote-crypto.dto";

@Controller("votes")
@UseGuards(AuthGuard, RolesGuard)
@Roles(Role.VOTER)
@UseInterceptors(ResponseEnvelopeInterceptor)
@UseFilters(GlobalExceptionFilter)
export class VoteCryptoController {
  constructor(
    @Inject(GetElectionEncryptionKey)
    private readonly getElectionEncryptionKey: GetElectionEncryptionKey,
  ) {}

  /**
   * Returns the election public key + group params the client uses to encrypt
   * the ballot end-to-end (US-011). `ElectionKeyUnavailableError` → 503.
   */
  @Get("encryption-key")
  @HttpCode(200)
  async encryptionKey(
    @Query(new ZodValidationPipe(GetEncryptionKeyQuerySchema))
    query: GetEncryptionKeyQueryDto,
  ): Promise<GetElectionEncryptionKeyResult> {
    const result = await this.getElectionEncryptionKey.execute({
      electionId: query.electionId,
    });
    if (result.isErr()) {
      // ElectionKeyUnavailableError carries DEPENDENCY_UNAVAILABLE → 503; any
      // other AppError passes straight through to the foundation filter.
      throw result.error;
    }
    return result.value;
  }
}
