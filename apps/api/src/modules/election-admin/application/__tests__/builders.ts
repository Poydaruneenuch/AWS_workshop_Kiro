/**
 * Domain object builders for election-admin application tests.
 *
 * Thin helpers over the domain factories so the specs stay focused on
 * orchestration. Framework-free.
 */

import { BallotType, Candidate, CandidateRef, Election, PollSchedule, PollScheduleState } from "../../domain";

/** Builds a {@link Candidate}, unwrapping the Result (throws on misuse in tests). */
export function makeCandidate(input: {
  id: string;
  ballotType: BallotType;
  districtCode?: string | null;
  number: number;
  name: string;
  party?: string | null;
  photoUrl?: string | null;
}): Candidate {
  const ref = CandidateRef.create({
    ballotType: input.ballotType,
    districtCode: input.districtCode ?? null,
    number: input.number,
  }).unwrap();
  return Candidate.create(input.id, ref, {
    name: input.name,
    party: input.party ?? null,
    photoUrl: input.photoUrl ?? null,
  }).unwrap();
}

/**
 * Builds an ACTIVE {@link Election} with the supplied candidates (must include
 * ≥ 1 GOVERNOR so `configure` succeeds). Domain events recorded during
 * configuration are cleared.
 */
export function makeActiveElection(id: string, candidates: readonly Candidate[]): Election {
  const election = Election.create(id, `election-${id}`).unwrap();
  for (const candidate of candidates) {
    election.addCandidate(candidate).unwrap();
  }
  election.configure().unwrap();
  election.activate().unwrap();
  election.clearDomainEvents();
  return election;
}

/** Builds a {@link PollSchedule} in a given state via the snapshot rehydrator. */
export function makeSchedule(input: {
  id?: string;
  electionId?: string;
  openAt: Date;
  closeAt: Date;
  state: PollScheduleState;
  pausedAt?: Date | null;
}): PollSchedule {
  return PollSchedule.from({
    id: input.id ?? "sched-1",
    electionId: input.electionId ?? "election-1",
    openAt: input.openAt,
    closeAt: input.closeAt,
    state: input.state,
    pausedAt: input.pausedAt ?? null,
  });
}
