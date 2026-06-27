/**
 * LoadBallot — backs `GET /api/v1/ballot?electionId=` (US-007).
 *
 * Loads the voter's ballots for an open poll: the citywide GOVERNOR ballot plus
 * the COUNCIL ballot for the voter's district, each with the explicit
 * "ไม่ประสงค์ลงคะแนน" (no-vote) option and its pick limit (GOVERNOR ≤ 1,
 * COUNCIL ≤ seatCount). It resolves the voter's DRAFT {@link BallotSession},
 * creating one (insert-or-ignore on `unique(voterId, electionId)`) when absent.
 *
 * Poll-window gate (D3-4): if `getPollStatus(...).isVotingOpen` is false the
 * ballot is not served — {@link PollClosedError}.
 *
 * The voter's `districtCode` / `seatCount` are resolved upstream (the JWT/voter
 * context at the interface layer) and supplied on the request, keeping this
 * layer free of any cross-unit District lookup.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { Clock } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { BallotKind, BallotSession, GOVERNOR_MAX_PICKS } from "../../domain";
import { PollClosedError } from "../errors";
import type { CandidateView, ElectionConfigQueryPort, BallotSessionRepository } from "../ports";

/** Total steps in the voting flow (US-010 progress metadata). */
export const BALLOT_FLOW_TOTAL_STEPS = 4;

/** Request to load a voter's ballots for an election. */
export interface LoadBallotRequest {
  /** Voter loading the ballot (resolved from the session JWT). */
  readonly voterId: string;
  /** Election to load the ballot for. */
  readonly electionId: string;
  /** The voter's district (resolved upstream from the voter/JWT context). */
  readonly districtCode: string;
  /** COUNCIL seat count for the voter's district (1–3, resolved upstream). */
  readonly seatCount: number;
}

/** A candidate as shown on a ballot (no secrecy concern pre-confirm). */
export interface BallotCandidateView {
  readonly candidateId: string;
  readonly number: number;
  readonly name: string;
  readonly party: string | null;
  readonly photoUrl: string | null;
}

/** One ballot the voter sees (GOVERNOR or COUNCIL). */
export interface BallotView {
  readonly kind: BallotKind;
  readonly maxSelections: number;
  readonly candidates: readonly BallotCandidateView[];
  readonly noVoteOption: true;
}

/** Progress metadata for the voting flow (US-010). */
export interface BallotStep {
  readonly current: number;
  readonly total: number;
}

/** Result of loading a voter's ballots. */
export interface LoadBallotResult {
  readonly ballotSessionId: string;
  readonly electionId: string;
  readonly districtCode: string;
  readonly pollOpen: true;
  readonly ballots: readonly BallotView[];
  readonly step: BallotStep;
}

/** Collaborators required by {@link LoadBallot}. */
export interface LoadBallotDeps {
  readonly electionConfig: ElectionConfigQueryPort;
  readonly sessions: BallotSessionRepository;
  readonly clock: Clock;
}

/** Returns true iff the candidate stands on the given ballot kind. */
function isKind(candidate: CandidateView, kind: BallotKind): boolean {
  return String(candidate.ballotType) === kind;
}

function toCandidateView(candidate: CandidateView): BallotCandidateView {
  return {
    candidateId: candidate.candidateId,
    number: candidate.number,
    name: candidate.name,
    party: candidate.party,
    photoUrl: candidate.photoUrl,
  };
}

/** Use case: load a voter's ballots for an open poll (US-007). */
export class LoadBallot {
  constructor(private readonly deps: LoadBallotDeps) {}

  async execute(request: LoadBallotRequest): Promise<Result<LoadBallotResult, AppError>> {
    const now = this.deps.clock.now();

    // (1) Poll-window gate — do not serve a ballot when voting is closed.
    const poll = await this.deps.electionConfig.getPollStatus(request.electionId, now);
    if (!poll.isVotingOpen) {
      return err(
        new PollClosedError(undefined, {
          details: { electionId: request.electionId, state: poll.state },
        }),
      );
    }

    // (2) Candidates for the voter's ballots (citywide GOVERNOR + their district's COUNCIL).
    const candidates = await this.deps.electionConfig.getCandidates(request.districtCode);

    // (3) Resolve or create the voter's DRAFT session (idempotent on (voter, election)).
    const session = await this.resolveSession(request, now);

    // (4) Assemble the ballots with their pick limits and no-vote option.
    const ballots: BallotView[] = [
      {
        kind: BallotKind.GOVERNOR,
        maxSelections: GOVERNOR_MAX_PICKS,
        candidates: candidates.filter((c) => isKind(c, BallotKind.GOVERNOR)).map(toCandidateView),
        noVoteOption: true,
      },
      {
        kind: BallotKind.COUNCIL,
        maxSelections: request.seatCount,
        candidates: candidates.filter((c) => isKind(c, BallotKind.COUNCIL)).map(toCandidateView),
        noVoteOption: true,
      },
    ];

    return ok({
      ballotSessionId: session.id,
      electionId: request.electionId,
      districtCode: request.districtCode,
      pollOpen: true,
      ballots,
      step: { current: 1, total: BALLOT_FLOW_TOTAL_STEPS },
    });
  }

  private async resolveSession(request: LoadBallotRequest, now: Date): Promise<BallotSession> {
    const existing = await this.deps.sessions.findByVoterAndElection(
      request.voterId,
      request.electionId,
    );
    if (existing !== null) {
      return existing;
    }

    const draft = BallotSession.draft({
      id: globalThis.crypto.randomUUID(),
      voterId: request.voterId,
      electionId: request.electionId,
      districtCode: request.districtCode,
      seatCount: request.seatCount,
      createdAt: now,
    });
    const inserted = await this.deps.sessions.insertIfAbsent(draft);
    return inserted.current;
  }
}
