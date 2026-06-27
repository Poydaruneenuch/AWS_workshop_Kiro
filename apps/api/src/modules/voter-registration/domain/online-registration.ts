/**
 * OnlineRegistration — aggregate root for a voter's advance online registration
 * for an election (US-002).
 *
 * State: a single terminal fact, {@link RegistrationStatus.REGISTERED}. The
 * aggregate is bound to an `electionId`, carries a `districtCode` snapshot taken
 * at registration time, and a `confirmationRef` issued to the voter. At most one
 * registration exists per `(voterId, electionId)` (a DB unique constraint, D3-6).
 *
 * Invariant (data-model.md, correctness.md — P-VR3): a registration may only be
 * created while its {@link RegistrationWindow} is open (`opensAt ≤ now < closesAt`).
 * Window enforcement is independent of eligibility — outside the window
 * {@link OnlineRegistration.register} always fails with {@link RegistrationClosedError}.
 *
 * Creating a registration records `registration.voter.registered-online`, pulled
 * by the infrastructure layer (transactional outbox). Deterministic: callers
 * pass `now`. Pure TypeScript — no framework / IO imports.
 */

import { AggregateRoot } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { AppError } from "../../../core/domain";

import { RegistrationClosedError } from "./errors";
import { VoterRegisteredOnlineEvent } from "./events/voter-registered-online.event";
import { RegistrationStatus } from "./registration-status";
import { DistrictCode } from "./value-objects/district-code";
import { RegistrationWindow } from "./value-objects/registration-window";

/** Aggregate root for an online voting registration. */
export class OnlineRegistration extends AggregateRoot<string> {
  private readonly _voterId: string;
  private readonly _electionId: string;
  private readonly _status: RegistrationStatus;
  private readonly _districtCode: DistrictCode;
  private readonly _confirmationRef: string;
  private readonly _registeredAt: Date;

  private constructor(
    id: string,
    voterId: string,
    electionId: string,
    status: RegistrationStatus,
    districtCode: DistrictCode,
    confirmationRef: string,
    registeredAt: Date,
  ) {
    super(id);
    this._voterId = voterId;
    this._electionId = electionId;
    this._status = status;
    this._districtCode = districtCode;
    this._confirmationRef = confirmationRef;
    this._registeredAt = new Date(registeredAt.getTime());
  }

  /**
   * Registers a voter online for an election. Succeeds iff `window.isOpen(now)`
   * — otherwise fails with {@link RegistrationClosedError} (independent of
   * eligibility, which the use case verifies beforehand). Records
   * `registration.voter.registered-online` on success.
   */
  static register(input: {
    id: string;
    voterId: string;
    electionId: string;
    districtCode: DistrictCode;
    window: RegistrationWindow;
    now: Date;
    confirmationRef: string;
  }): Result<OnlineRegistration, AppError> {
    if (!input.window.isOpen(input.now)) {
      return err(
        new RegistrationClosedError(undefined, {
          details: {
            now: input.now.toISOString(),
            opensAt: input.window.opensAt.toISOString(),
            closesAt: input.window.closesAt.toISOString(),
          },
        }),
      );
    }

    const registration = new OnlineRegistration(
      input.id,
      input.voterId,
      input.electionId,
      RegistrationStatus.REGISTERED,
      input.districtCode,
      input.confirmationRef,
      input.now,
    );
    registration.addDomainEvent(
      new VoterRegisteredOnlineEvent(
        input.id,
        {
          voterId: input.voterId,
          electionId: input.electionId,
          districtCode: input.districtCode.value,
          confirmationRef: input.confirmationRef,
          registeredAt: registration._registeredAt,
        },
        input.now,
      ),
    );
    return ok(registration);
  }

  /** Rehydrates a registration from persisted state (records no events). */
  static rehydrate(input: {
    id: string;
    voterId: string;
    electionId: string;
    status: RegistrationStatus;
    districtCode: DistrictCode;
    confirmationRef: string;
    registeredAt: Date;
  }): OnlineRegistration {
    return new OnlineRegistration(
      input.id,
      input.voterId,
      input.electionId,
      input.status,
      input.districtCode,
      input.confirmationRef,
      input.registeredAt,
    );
  }

  /** Voter who registered. */
  get voterId(): string {
    return this._voterId;
  }

  /** Election the registration is for. */
  get electionId(): string {
    return this._electionId;
  }

  /** Current status (always REGISTERED). */
  get status(): RegistrationStatus {
    return this._status;
  }

  /** District snapshot captured at registration time. */
  get districtCode(): DistrictCode {
    return this._districtCode;
  }

  /** Confirmation reference issued to the voter. */
  get confirmationRef(): string {
    return this._confirmationRef;
  }

  /** When the registration was recorded. */
  get registeredAt(): Date {
    return new Date(this._registeredAt.getTime());
  }
}
