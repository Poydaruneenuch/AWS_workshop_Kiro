/**
 * RegisterOnlineVoting — use case backing `POST /api/v1/voter/registrations`
 * (US-002).
 *
 * Flow (components.md, api-spec.md): enforce the {@link RegistrationWindow} FIRST
 * (so window enforcement is independent of eligibility — correctness.md P-VR3) →
 * verify eligibility via {@link CheckEligibility} → reject a duplicate
 * registration → create the {@link OnlineRegistration} aggregate → persist it →
 * publish `registration.voter.registered-online` (EventBus / outbox) → audit →
 * return the confirmation reference.
 *
 * Error mapping (api-spec.md):
 *   - outside the window / no window → {@link RegistrationClosedError} (422)
 *   - not eligible                   → {@link NotEligibleError}       (403)
 *   - already registered             → {@link AlreadyRegisteredError} (409)
 *   - civil-registry outage          → DependencyUnavailableError      (503)
 *
 * Orchestration only: depends solely on ports + the domain + the CheckEligibility
 * use case. Pure TypeScript — no framework / IO imports.
 */

import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import {
  AlreadyRegisteredError,
  DistrictCode,
  NotEligibleError,
  OnlineRegistration,
  RegistrationClosedError,
  RegistrationStatus,
} from "../../domain";
import type { RegistrationRepository, RegistrationWindowRepository } from "../ports";
import { toEventEnvelope } from "../support/event-envelope";
import type { CheckEligibility } from "./check-eligibility";

/** Request to register a voter online for an election. */
export interface RegisterOnlineVotingRequest {
  /** Raw national id (13 digits) — used for the eligibility check / hash. */
  readonly nationalId: string;
  /** The election to register for. */
  readonly electionId: string;
}

/** Result of a successful online registration. */
export interface RegisterOnlineVotingResult {
  /** The new registration's id. */
  readonly registrationId: string;
  /** The resulting status (always REGISTERED on success). */
  readonly status: RegistrationStatus;
  /** Confirmation reference issued to the voter. */
  readonly confirmationRef: string;
  /** District the registration is bound to (`BKK-NN`). */
  readonly districtCode: string;
}

/** Collaborators required by {@link RegisterOnlineVoting}. */
export interface RegisterOnlineVotingDeps {
  readonly checkEligibility: CheckEligibility;
  readonly registrationWindows: RegistrationWindowRepository;
  readonly registrations: RegistrationRepository;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: register a voter online within the open window. */
export class RegisterOnlineVoting {
  constructor(private readonly deps: RegisterOnlineVotingDeps) {}

  async execute(
    request: RegisterOnlineVotingRequest,
  ): Promise<Result<RegisterOnlineVotingResult, AppError>> {
    const now = this.deps.clock.now();

    // (1) Window enforcement FIRST — independent of eligibility (P-VR3). A
    //     missing window is treated as "registration closed".
    const window = await this.deps.registrationWindows.findByElection(request.electionId);
    if (window === null || !window.isOpen(now)) {
      return err(
        new RegistrationClosedError(undefined, {
          details: { electionId: request.electionId, now: now.toISOString() },
        }),
      );
    }

    // (2) Eligibility (US-001 flow reused) — propagates DependencyUnavailableError.
    const eligibility = await this.deps.checkEligibility.execute({ nationalId: request.nationalId });
    if (eligibility.isErr()) {
      return err(eligibility.error);
    }
    const decision = eligibility.value;
    if (!decision.eligible) {
      return err(new NotEligibleError(undefined, { details: { reasons: decision.reasons } }));
    }

    // (3) Reject a duplicate registration (also DB-enforced, D3-6).
    const existing = await this.deps.registrations.findByVoterAndElection(
      decision.voterId,
      request.electionId,
    );
    if (existing !== null) {
      return err(
        new AlreadyRegisteredError(undefined, {
          details: { voterId: decision.voterId, electionId: request.electionId },
        }),
      );
    }

    // (4) Build the aggregate (re-checks the window — consistent with step 1).
    const districtCodeResult = DistrictCode.create(decision.districtCode);
    if (districtCodeResult.isErr()) {
      return err(districtCodeResult.error);
    }

    const registrationId = globalThis.crypto.randomUUID();
    const confirmationRef = globalThis.crypto.randomUUID();
    const registrationResult = OnlineRegistration.register({
      id: registrationId,
      voterId: decision.voterId,
      electionId: request.electionId,
      districtCode: districtCodeResult.value,
      window,
      now,
      confirmationRef,
    });
    if (registrationResult.isErr()) {
      return err(registrationResult.error);
    }
    const registration = registrationResult.value;

    // (5) Persist, publish, audit.
    await this.deps.registrations.save(registration);

    for (const event of registration.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }

    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "VoterRegisteredOnline",
      entityRef: registration.id,
      metadata: {
        voterId: decision.voterId,
        electionId: request.electionId,
        districtCode: decision.districtCode,
      },
    });

    return ok({
      registrationId: registration.id,
      status: registration.status,
      confirmationRef: registration.confirmationRef,
      districtCode: registration.districtCode.value,
    });
  }
}
