/**
 * election-admin HTTP interface adapters (modules/election-admin/interface/http).
 *
 * Exposes the EC-admin controllers, their request DTO schemas, and the DI tokens
 * the composition root binds. Controllers depend only on the application use
 * cases / ports + foundation building blocks (guards, ZodValidationPipe, envelope
 * interceptor, exception filter); port → adapter wiring happens in the module.
 */
export {
  ElectionAdminController,
  type CreateElectionResponse,
  type AddCandidateResponse,
  type SetScheduleResponse,
  type PollStateResponse,
  type EmergencyResponse,
} from "./election-admin.controller";

export { MonitorController } from "./monitor.controller";

export {
  BallotTypeSchema,
  CreateElectionRequestSchema,
  AddCandidateRequestSchema,
  SetScheduleRequestSchema,
  EmergencyActionSchema,
  EmergencyRequestSchema,
  MonitorQuerySchema,
  type CreateElectionRequestDto,
  type AddCandidateRequestDto,
  type SetScheduleRequestDto,
  type EmergencyRequestDto,
  type MonitorQueryDto,
} from "./dto/election-admin.dto";

export {
  ELECTION_REPOSITORY,
  ELECTION_CONFIG_QUERY,
  MONITOR_STREAM_OPTIONS,
  DEFAULT_MONITOR_STREAM_OPTIONS,
  type MonitorStreamOptions,
} from "./election-admin.tokens";
