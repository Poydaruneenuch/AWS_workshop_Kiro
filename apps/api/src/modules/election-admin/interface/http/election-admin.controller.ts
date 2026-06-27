/**
 * ElectionAdminController (modules/election-admin/interface) — the EC-admin HTTP
 * surface (api-spec.md, base `/api/v1/admin`, RBAC EC_ADMIN):
 *
 *   POST elections                       → create a DRAFT election
 *   POST elections/:id/candidates        → register a candidate
 *   PUT  elections/:id/schedule          → set the open/close window
 *   POST elections/:id/open  / close     → manually open / close the poll
 *   POST elections/:id/emergency         → pause / resume / extend
 *
 * The controller is a thin inbound adapter: it authenticates + authorizes via
 * the foundation {@link AuthGuard} + {@link RolesGuard} (`@Roles(EC_ADMIN)`),
 * validates input with the foundation {@link ZodValidationPipe}, delegates to the
 * application use cases, and returns the result body UNWRAPPED — the foundation
 * {@link ResponseEnvelopeInterceptor} (applied at the class level) wraps it as
 * `{ data, meta }`. Use-case / domain failures are surfaced by throwing the
 * {@link AppError}, which the {@link GlobalExceptionFilter} renders as the error
 * envelope (400/401/403/404/409/503 per the AppError hierarchy).
 *
 * Candidate registration has no dedicated application use case, so it is
 * orchestrated here over the {@link ElectionRepositoryPort}: load → domain
 * `addCandidate` (which enforces the DRAFT-only + uniqueness invariants) → save.
 * All ballot rules live in the domain ({@link CandidateRef} / {@link Election}),
 * not in the controller.
 *
 * Interface layer: may import NestJS + the application use cases/ports; it does
 * not reach into domain internals beyond constructing aggregates via their
 * factory methods.
 */
import { randomUUID } from "node:crypto";

import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";

import { NotFoundError, Role } from "../../../../core/domain";
import {
  GlobalExceptionFilter,
  ResponseEnvelopeInterceptor,
  ZodValidationPipe,
} from "../../../../core/interface";
import { AuthGuard, Roles, RolesGuard } from "../../../../core/infrastructure/auth";
import {
  ClosePoll,
  ConfigurePollSchedule,
  CreateElectionEvent,
  OpenPoll,
  TriggerEmergencyControl,
  type ElectionRepositoryPort,
} from "../../application";
import { BallotType, Candidate, CandidateRef, type ElectionStatus, type PollScheduleState } from "../../domain";
import { ELECTION_REPOSITORY } from "./election-admin.tokens";
import {
  AddCandidateRequestSchema,
  CreateElectionRequestSchema,
  EmergencyRequestSchema,
  SetScheduleRequestSchema,
  type AddCandidateRequestDto,
  type CreateElectionRequestDto,
  type EmergencyRequestDto,
  type SetScheduleRequestDto,
} from "./dto/election-admin.dto";

/** Response of `POST elections`. */
export interface CreateElectionResponse {
  readonly electionId: string;
  readonly status: ElectionStatus;
}

/** Response of `POST elections/:id/candidates`. */
export interface AddCandidateResponse {
  readonly candidateId: string;
  readonly electionId: string;
  readonly ballotType: BallotType;
  readonly districtCode: string | null;
  readonly number: number;
}

/** Response of `PUT elections/:id/schedule`. */
export interface SetScheduleResponse {
  readonly scheduleId: string;
  readonly state: PollScheduleState;
}

/** Response of `POST elections/:id/open|close`. */
export interface PollStateResponse {
  readonly electionId: string;
  readonly state: PollScheduleState;
}

/** Response of `POST elections/:id/emergency`. */
export interface EmergencyResponse {
  readonly electionId: string;
  readonly action: EmergencyRequestDto["action"];
  readonly state: PollScheduleState;
  readonly closeAt: string;
}

@Controller("admin")
@UseGuards(AuthGuard, RolesGuard)
@Roles(Role.EC_ADMIN)
@UseInterceptors(ResponseEnvelopeInterceptor)
@UseFilters(GlobalExceptionFilter)
export class ElectionAdminController {
  constructor(
    @Inject(CreateElectionEvent)
    private readonly createElection: CreateElectionEvent,
    @Inject(ConfigurePollSchedule)
    private readonly configureSchedule: ConfigurePollSchedule,
    @Inject(OpenPoll)
    private readonly openPoll: OpenPoll,
    @Inject(ClosePoll)
    private readonly closePoll: ClosePoll,
    @Inject(TriggerEmergencyControl)
    private readonly triggerEmergency: TriggerEmergencyControl,
    @Inject(ELECTION_REPOSITORY)
    private readonly repository: ElectionRepositoryPort,
  ) {}

  /** Create a new election event (DRAFT). */
  @Post("elections")
  @HttpCode(201)
  async create(
    @Body(new ZodValidationPipe(CreateElectionRequestSchema))
    body: CreateElectionRequestDto,
  ): Promise<CreateElectionResponse> {
    const result = await this.createElection.execute({ name: body.name });
    if (result.isErr()) {
      throw result.error;
    }
    return { electionId: result.value.electionId, status: result.value.status };
  }

  /**
   * Register a candidate on an election. Orchestrated over the repository: the
   * domain enforces the DRAFT-only rule, the GOVERNOR/COUNCIL district rule
   * (CandidateRef), and number uniqueness (Election.addCandidate).
   */
  @Post("elections/:id/candidates")
  @HttpCode(201)
  async addCandidate(
    @Param("id") electionId: string,
    @Body(new ZodValidationPipe(AddCandidateRequestSchema))
    body: AddCandidateRequestDto,
  ): Promise<AddCandidateResponse> {
    const election = await this.repository.loadElection(electionId);
    if (election === null) {
      throw new NotFoundError("ไม่พบการเลือกตั้งที่ระบุ", { details: { electionId } });
    }

    const refResult = CandidateRef.create({
      ballotType: body.ballotType === "GOVERNOR" ? BallotType.GOVERNOR : BallotType.COUNCIL,
      districtCode: body.districtCode ?? null,
      number: body.number,
    });
    if (refResult.isErr()) {
      throw refResult.error;
    }

    const candidateId = randomUUID();
    const candidateResult = Candidate.create(candidateId, refResult.value, {
      name: body.name,
      party: body.party ?? null,
      photoUrl: body.photoUrl ?? null,
    });
    if (candidateResult.isErr()) {
      throw candidateResult.error;
    }

    const added = election.addCandidate(candidateResult.value);
    if (added.isErr()) {
      throw added.error;
    }

    await this.repository.saveElection(election);

    return {
      candidateId,
      electionId,
      ballotType: candidateResult.value.ballotType,
      districtCode: candidateResult.value.districtCode,
      number: candidateResult.value.number,
    };
  }

  /** Set (or re-set) the poll open/close window. */
  @Put("elections/:id/schedule")
  @HttpCode(200)
  async setSchedule(
    @Param("id") electionId: string,
    @Body(new ZodValidationPipe(SetScheduleRequestSchema))
    body: SetScheduleRequestDto,
  ): Promise<SetScheduleResponse> {
    const result = await this.configureSchedule.execute({
      electionId,
      openAt: new Date(body.openAt),
      closeAt: new Date(body.closeAt),
    });
    if (result.isErr()) {
      throw result.error;
    }
    return { scheduleId: result.value.scheduleId, state: result.value.state };
  }

  /** Manually open the poll (publishes `admin.poll.opened`). */
  @Post("elections/:id/open")
  @HttpCode(200)
  async open(@Param("id") electionId: string): Promise<PollStateResponse> {
    const result = await this.openPoll.execute({ electionId });
    if (result.isErr()) {
      throw result.error;
    }
    return { electionId: result.value.electionId, state: result.value.state };
  }

  /** Manually close the poll (publishes `admin.poll.closed`). */
  @Post("elections/:id/close")
  @HttpCode(200)
  async close(@Param("id") electionId: string): Promise<PollStateResponse> {
    const result = await this.closePoll.execute({ electionId });
    if (result.isErr()) {
      throw result.error;
    }
    return { electionId: result.value.electionId, state: result.value.state };
  }

  /** Apply an emergency control: PAUSE / RESUME / EXTEND. */
  @Post("elections/:id/emergency")
  @HttpCode(200)
  async emergency(
    @Param("id") electionId: string,
    @Body(new ZodValidationPipe(EmergencyRequestSchema))
    body: EmergencyRequestDto,
  ): Promise<EmergencyResponse> {
    const result = await this.triggerEmergency.execute({
      electionId,
      action: body.action,
      ...(body.newCloseAt === undefined ? {} : { newCloseAt: new Date(body.newCloseAt) }),
    });
    if (result.isErr()) {
      throw result.error;
    }
    return {
      electionId: result.value.electionId,
      action: result.value.action,
      state: result.value.state,
      closeAt: result.value.closeAt,
    };
  }
}
