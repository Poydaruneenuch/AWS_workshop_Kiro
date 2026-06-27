/**
 * Request / query DTOs for the voter-registration interface controllers
 * (api-spec.md — base `/api/v1/voter`).
 *
 * Each schema is a zod object validated by the foundation {@link ZodValidationPipe}
 * (a failure becomes a 400 VALIDATION_ERROR envelope of `[{ field, issue }]`).
 * Schemas are `.strict()` so unexpected fields are rejected rather than silently
 * dropped (query schemas use `.strip()` to tolerate unrelated query params).
 *
 * PDPA note: the raw national id is accepted only so the application layer can
 * derive the salted `nationalIdHash` (domain `NationalId`); it is never stored
 * raw and never echoed back. The authoritative format / business rules live in
 * the domain (`NationalId`, `RegistrationWindow`, `EligibilityRules`); the
 * schemas here only enforce coarse shape so obviously-malformed input fails fast.
 *
 * Interface layer: importing `zod` here is allowed (only domain/application stay pure).
 */
import { z } from "zod";

/** Thai national id: exactly 13 digits (mirrors the domain `NATIONAL_ID_PATTERN`). */
const nationalIdString = z
  .string()
  .trim()
  .regex(/^\d{13}$/, "เลขประจำตัวประชาชนต้องเป็นตัวเลข 13 หลัก");

/** A non-empty election identifier (UUID reference owned by election-admin). */
const electionIdString = z.string().trim().min(1, "ต้องระบุรหัสการเลือกตั้ง");

/**
 * `POST /api/v1/voter/eligibility/check` — check voting eligibility (US-001).
 * Only the raw national id is supplied (hashed immediately by the domain).
 */
export const EligibilityCheckRequestSchema = z
  .object({
    nationalId: nationalIdString,
  })
  .strict();
export type EligibilityCheckRequestDto = z.infer<typeof EligibilityCheckRequestSchema>;

/**
 * `POST /api/v1/voter/registrations` — register online for an election (US-002).
 *
 * The api-spec request is `{ electionId }`; the completed application use case
 * (`RegisterOnlineVoting`) re-runs the eligibility check, which requires the raw
 * national id to derive the hash. There is no port to resolve a national id from
 * the authenticated session subject, so the interface accepts `nationalId` in
 * the body as well. It is hashed by the domain and never persisted raw (PDPA).
 */
export const RegisterRequestSchema = z
  .object({
    electionId: electionIdString,
    nationalId: nationalIdString,
  })
  .strict();
export type RegisterRequestDto = z.infer<typeof RegisterRequestSchema>;

/**
 * `GET /api/v1/voter/registrations/me` — read the authenticated voter's
 * registration + vote-cast status. The repositories are keyed by
 * `(voterId, electionId)`, so an `electionId` is required to scope the read.
 */
export const MeQuerySchema = z
  .object({
    electionId: electionIdString,
  })
  .strip();
export type MeQueryDto = z.infer<typeof MeQuerySchema>;

/**
 * `POST /api/v1/voter/admin/reconcile` — reconcile pending casts (US-004).
 * `electionId` is optional (omit to reconcile across all elections).
 */
export const ReconcileRequestSchema = z
  .object({
    electionId: electionIdString.optional(),
  })
  .strict();
export type ReconcileRequestDto = z.infer<typeof ReconcileRequestSchema>;
