/**
 * Election — aggregate root for an election event.
 *
 * Owns its {@link Candidate} entities and drives the lifecycle state machine
 * (election-status.ts):
 *
 *   DRAFT → CONFIGURED → ACTIVE → CLOSED
 *
 * Invariants enforced here:
 *   - GOVERNOR/COUNCIL district rule (delegated to {@link CandidateRef}).
 *   - Candidate number unique within each `(ballotType, districtCode)` scope.
 *   - Configuration requires ≥ 1 GOVERNOR candidate (and, if a required council
 *     district set is supplied, ≥ 1 COUNCIL candidate per required district).
 *
 * Transitions are total and return {@link Result}; invalid transitions yield a
 * {@link InvalidElectionTransitionError} instead of throwing. Successful
 * configuration records `admin.election.configured`, pulled by the
 * infrastructure layer (transactional outbox).
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { AggregateRoot } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { AppError } from "../../../core/domain";

import { BallotType } from "./ballot-type";
import { Candidate } from "./candidate";
import { ElectionStatus } from "./election-status";
import {
  DuplicateCandidateNumberError,
  IncompleteElectionError,
  InvalidElectionTransitionError,
} from "./errors";
import { ElectionConfiguredEvent } from "./events";

/** Aggregate root configuring an election and its candidates. */
export class Election extends AggregateRoot<string> {
  private _name: string;
  private _status: ElectionStatus;
  private readonly _candidates: Candidate[];
  private readonly _createdAt: Date;

  private constructor(
    id: string,
    name: string,
    status: ElectionStatus,
    candidates: Candidate[],
    createdAt: Date,
  ) {
    super(id);
    this._name = name;
    this._status = status;
    this._candidates = candidates;
    this._createdAt = createdAt;
  }

  /** Creates a new election in {@link ElectionStatus.DRAFT}. */
  static create(id: string, name: string, createdAt: Date = new Date()): Result<Election, AppError> {
    if (typeof id !== "string" || id.trim().length === 0) {
      return err(new InvalidElectionTransitionError("Election id must be a non-empty string"));
    }
    if (typeof name !== "string" || name.trim().length === 0) {
      return err(new InvalidElectionTransitionError("Election name must be a non-empty string"));
    }
    return ok(new Election(id.trim(), name.trim(), ElectionStatus.DRAFT, [], new Date(createdAt.getTime())));
  }

  /** Rehydrates an election from persisted state (no events recorded). */
  static rehydrate(input: {
    id: string;
    name: string;
    status: ElectionStatus;
    candidates: Candidate[];
    createdAt: Date;
  }): Election {
    return new Election(input.id, input.name, input.status, [...input.candidates], new Date(input.createdAt.getTime()));
  }

  /** Election name. */
  get name(): string {
    return this._name;
  }

  /** Current lifecycle status. */
  get status(): ElectionStatus {
    return this._status;
  }

  /** When the election was created. */
  get createdAt(): Date {
    return new Date(this._createdAt.getTime());
  }

  /** A snapshot copy of the registered candidates. */
  get candidates(): readonly Candidate[] {
    return [...this._candidates];
  }

  /**
   * Registers a candidate. Only permitted while {@link ElectionStatus.DRAFT}.
   * Enforces candidate-number uniqueness within the candidate's
   * `(ballotType, districtCode)` scope (the ballot invariant itself is enforced
   * by {@link CandidateRef}). Returns a {@link Result}.
   */
  addCandidate(candidate: Candidate): Result<void, AppError> {
    if (this._status !== ElectionStatus.DRAFT) {
      return err(
        new InvalidElectionTransitionError("เพิ่มผู้สมัครได้เฉพาะตอนสถานะ DRAFT", {
          details: { status: this._status },
        }),
      );
    }

    const scope = candidate.ref.scopeKey();
    const collision = this._candidates.some(
      (existing) => existing.ref.scopeKey() === scope && existing.number === candidate.number,
    );
    if (collision) {
      return err(
        new DuplicateCandidateNumberError(undefined, {
          details: { scope, number: candidate.number },
        }),
      );
    }

    this._candidates.push(candidate);
    return ok(undefined);
  }

  /** Number of GOVERNOR candidates registered. */
  governorCandidateCount(): number {
    return this._candidates.filter((c) => c.ballotType === BallotType.GOVERNOR).length;
  }

  /** Distinct COUNCIL district codes that have at least one candidate. */
  councilDistrictCodes(): readonly string[] {
    const set = new Set<string>();
    for (const c of this._candidates) {
      if (c.ballotType === BallotType.COUNCIL && c.districtCode !== null) {
        set.add(c.districtCode);
      }
    }
    return [...set];
  }

  /**
   * DRAFT → CONFIGURED. Requires ≥ 1 GOVERNOR candidate; if
   * `requiredCouncilDistricts` is supplied, every listed district must have at
   * least one COUNCIL candidate. Records `admin.election.configured`.
   */
  configure(requiredCouncilDistricts: readonly string[] = [], now?: Date): Result<void, AppError> {
    if (this._status !== ElectionStatus.DRAFT) {
      return err(this.invalidTransition("configure", ElectionStatus.CONFIGURED));
    }
    if (this.governorCandidateCount() < 1) {
      return err(new IncompleteElectionError("ต้องมีผู้สมัครผู้ว่าฯ อย่างน้อย 1 คนก่อนยืนยันการตั้งค่า"));
    }

    const covered = new Set(this.councilDistrictCodes());
    const missing = requiredCouncilDistricts.filter((code) => !covered.has(code));
    if (missing.length > 0) {
      return err(
        new IncompleteElectionError("ยังมีเขตที่ไม่มีผู้สมัคร สก.", { details: { missingDistricts: missing } }),
      );
    }

    this._status = ElectionStatus.CONFIGURED;
    this.addDomainEvent(new ElectionConfiguredEvent(this.id, this._candidates.length, covered.size, now));
    return ok(undefined);
  }

  /** CONFIGURED → ACTIVE. */
  activate(): Result<void, AppError> {
    if (this._status !== ElectionStatus.CONFIGURED) {
      return err(this.invalidTransition("activate", ElectionStatus.ACTIVE));
    }
    this._status = ElectionStatus.ACTIVE;
    return ok(undefined);
  }

  /** ACTIVE → CLOSED (terminal). */
  close(): Result<void, AppError> {
    if (this._status !== ElectionStatus.ACTIVE) {
      return err(this.invalidTransition("close", ElectionStatus.CLOSED));
    }
    this._status = ElectionStatus.CLOSED;
    return ok(undefined);
  }

  private invalidTransition(action: string, target: ElectionStatus): InvalidElectionTransitionError {
    return new InvalidElectionTransitionError(`ไม่สามารถ ${action} (→ ${target}) จากสถานะ ${this._status}`, {
      details: { action, from: this._status, to: target },
    });
  }
}
