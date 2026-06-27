/**
 * ballot-voting HTTP interface adapters (modules/ballot-voting/interface/http).
 *
 * Exposes the authenticated-voter {@link BallotController}, its request/query
 * DTO schemas, the interface-layer HTTP errors (POLL_CLOSED → 422,
 * INVALID_SELECTION → 422, BALLOT_ALREADY_CONFIRMED → 409, NO_SELECTION_PENDING
 * → 422), the edge district-context reader (+ its Prisma impl), and the DI token
 * the composition root binds. The controller depends only on the application use
 * cases / ports + foundation building blocks (guards, ZodValidationPipe, envelope
 * interceptor, exception filter); port → adapter wiring happens in the module.
 */
export { BallotController } from "./ballot.controller";

export {
  LoadBallotQuerySchema,
  SelectChoicesRequestSchema,
  ReviewBallotQuerySchema,
  ConfirmBallotRequestSchema,
  GetReceiptQuerySchema,
  type LoadBallotQueryDto,
  type SelectChoicesRequestDto,
  type ReviewBallotQueryDto,
  type ConfirmBallotRequestDto,
  type GetReceiptQueryDto,
} from "./dto/ballot.dto";

export {
  BallotVotingErrorCode,
  PollClosedHttpError,
  InvalidSelectionHttpError,
  BallotAlreadyConfirmedHttpError,
  NoSelectionPendingHttpError,
} from "./ballot.errors";

export {
  PrismaBallotVoterContext,
  type BallotVoterContext,
  type BallotVoterContextReader,
} from "./ballot-voter-context";

export { BALLOT_VOTER_CONTEXT } from "./ballot.tokens";
