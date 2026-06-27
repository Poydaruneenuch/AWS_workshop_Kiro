/**
 * Request DTOs for the {@link ElectionAdminController} (api-spec.md — Endpoints,
 * base `/api/v1/admin`).
 *
 * Each schema is a zod object validated by the foundation {@link ZodValidationPipe}
 * (a failure becomes a 400 VALIDATION_ERROR envelope of `[{ field, issue }]`).
 * Schemas are `.strict()` so unexpected fields are rejected rather than silently
 * dropped. Date fields are accepted as ISO-8601 strings and coerced to `Date`
 * via {@link isoDate} so the controller can hand `Date` values to the use cases.
 *
 * Domain-level rules (openAt < closeAt, GOVERNOR/COUNCIL district rule, candidate
 * number uniqueness, EXTEND monotonicity) are NOT duplicated here — they are
 * enforced by the domain (TimeWindow / CandidateRef / Election / PollSchedule)
 * and surface as the appropriate 400 / 409 via the GlobalExceptionFilter.
 *
 * Date fields are validated as ISO-8601 strings (no zod `.transform`, so the
 * pipe's input/output types stay aligned); the controller converts them to
 * `Date` before calling the use cases.
 *
 * Interface layer: importing `zod` here is allowed (only domain/application stay pure).
 */
import { z } from "zod";

/** A validated ISO-8601 datetime string (with offset / Z). */
const isoDateString = z
  .string()
  .datetime({ offset: true, message: "ต้องเป็นวันเวลา ISO-8601 (เช่น 2026-05-01T08:00:00Z)" });

/** Ballot types accepted when registering a candidate (mirrors domain BallotType). */
export const BallotTypeSchema = z.enum(["GOVERNOR", "COUNCIL"]);

/** `POST /api/v1/admin/elections` — create a DRAFT election event. */
export const CreateElectionRequestSchema = z
  .object({
    name: z.string().min(1, "ต้องระบุชื่อการเลือกตั้ง"),
  })
  .strict();
export type CreateElectionRequestDto = z.infer<typeof CreateElectionRequestSchema>;

/**
 * `POST /api/v1/admin/elections/{id}/candidates` — register a candidate.
 *
 * `districtCode` is required for COUNCIL and forbidden for GOVERNOR; that rule is
 * enforced by the domain {@link CandidateRef} (→ 400 VALIDATION_ERROR), keeping a
 * single source of truth for the ballot invariant.
 */
export const AddCandidateRequestSchema = z
  .object({
    ballotType: BallotTypeSchema,
    districtCode: z.string().min(1).optional(),
    number: z.number().int().min(1, "หมายเลขผู้สมัครต้องเป็นจำนวนเต็มบวก"),
    name: z.string().min(1, "ต้องระบุชื่อผู้สมัคร"),
    party: z.string().min(1).optional(),
    photoUrl: z.string().url("photoUrl ต้องเป็น URL ที่ถูกต้อง").optional(),
  })
  .strict();
export type AddCandidateRequestDto = z.infer<typeof AddCandidateRequestSchema>;

/**
 * `PUT /api/v1/admin/elections/{id}/schedule` — set the open/close window.
 *
 * The `openAt < closeAt` rule is enforced by the domain {@link TimeWindow}
 * (→ 400 VALIDATION_ERROR).
 */
export const SetScheduleRequestSchema = z
  .object({
    openAt: isoDateString,
    closeAt: isoDateString,
  })
  .strict();
export type SetScheduleRequestDto = z.infer<typeof SetScheduleRequestSchema>;

/** Emergency control actions (mirrors application `EmergencyAction`). */
export const EmergencyActionSchema = z.enum(["PAUSE", "RESUME", "EXTEND"]);

/**
 * `POST /api/v1/admin/elections/{id}/emergency` — pause / resume / extend.
 *
 * `newCloseAt` is required for EXTEND (and must move strictly forward — that
 * monotonicity rule, P-EA2, is enforced by the domain `PollSchedule.extend`).
 */
export const EmergencyRequestSchema = z
  .object({
    action: EmergencyActionSchema,
    newCloseAt: isoDateString.optional(),
  })
  .strict();
export type EmergencyRequestDto = z.infer<typeof EmergencyRequestSchema>;

/** Optional `?electionId=` query for the monitor endpoints. */
export const MonitorQuerySchema = z
  .object({
    electionId: z.string().min(1).optional(),
  })
  .strip();
export type MonitorQueryDto = z.infer<typeof MonitorQuerySchema>;
