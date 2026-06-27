/**
 * NoopBallotConfirmationConsumer — infrastructure stub implementing
 * {@link BallotConfirmationConsumerPort} (decision D3-5, design Risk #1).
 *
 * vote-crypto will eventually *implement* this port (encrypt the sealed ballot,
 * append it to the immutable bulletin board, then delete the staged
 * {@link SealedBallot}). Until that unit is built, ballot-voting wires this safe
 * no-op so `ConfirmBallot` stays fully functional: it simply **accepts and
 * returns**. It is a drop-in, replaceable adapter — swapping it for the real
 * vote-crypto consumer requires no change to the application layer.
 *
 * SECRECY (P-BV3): the port hands the consumer the sealed selections so a real
 * implementation can encrypt them, but this stub MUST NOT persist them and MUST
 * NOT leak vote content anywhere. It therefore logs only non-secret routing
 * metadata (`ballotSessionId`, `electionId`, `districtCode`, `sealedAt`) — never
 * the `choices` / candidate ids — and keeps nothing in memory.
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link BallotConfirmationConsumerPort} interface.
 */
import type {
  BallotConfirmationConsumerPort,
  BallotConfirmationResult,
  SealedBallot,
} from "../../application/ports";

/**
 * Minimal structured-logging surface (the foundation Pino logger satisfies it).
 * Kept as a local interface so this adapter never imports a concrete logger and
 * stays trivially unit-testable.
 */
export interface BallotHandoffLogger {
  info(message: string, context?: Record<string, unknown>): void;
}

/** Construction dependencies for {@link NoopBallotConfirmationConsumer}. */
export interface NoopBallotConfirmationConsumerOptions {
  /** Optional structured logger; when omitted the consumer is silent. */
  readonly logger?: BallotHandoffLogger;
}

export class NoopBallotConfirmationConsumer
  implements BallotConfirmationConsumerPort
{
  private readonly logger?: BallotHandoffLogger;

  constructor(options: NoopBallotConfirmationConsumerOptions = {}) {
    this.logger = options.logger;
  }

  /**
   * {@inheritDoc BallotConfirmationConsumerPort.acceptConfirmedBallot}
   *
   * No-op: accepts the hand-off and returns. Logs only non-secret routing
   * metadata — never the sealed `choices` (ballot secrecy, P-BV3). Idempotent
   * by construction (it does nothing), so at-least-once redelivery is safe.
   *
   * MJ-4: returns `void` (no durable locator), so ballot-voting keeps the opaque
   * generated receipt tracking id (backward-compatible).
   */
  async acceptConfirmedBallot(sealed: SealedBallot): Promise<BallotConfirmationResult> {
    this.logger?.info(
      "ballot-confirmation: accepted by no-op consumer (vote-crypto not built yet)",
      {
        ballotSessionId: sealed.ballotSessionId,
        electionId: sealed.electionId,
        districtCode: sealed.districtCode,
        sealedAt: sealed.sealedAt,
        // NOTE: `choices` deliberately omitted — vote content must not leak.
      },
    );
  }
}
