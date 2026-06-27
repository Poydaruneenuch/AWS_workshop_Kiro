/**
 * Request / param DTOs for the public-dashboard interface controller
 * (api-spec.md — base `/api/v1/dashboard`).
 *
 * The single schema is a zod object validated by the foundation
 * {@link ZodValidationPipe} (a failure becomes a 400 VALIDATION envelope of
 * `[{ field, issue }]`). `.strip()` tolerates unrelated keys (mirrors the
 * counting-results / ballot-voting DTOs).
 *
 * The authoritative behaviour lives in the application use cases; the schema
 * here only enforces coarse transport shape so an obviously-malformed id fails
 * fast (400) before reaching a use case.
 *
 * Interface layer: importing `zod` here is allowed (only domain/application stay
 * pure).
 */
import { z } from "zod";

/** A non-empty election identifier (UUID reference owned by election-admin). */
const electionIdString = z.string().trim().uuid("ต้องระบุรหัสการเลือกตั้งเป็น UUID");

/**
 * `:electionId` path parameter — shared by both dashboard endpoints
 * (`results`, `stream`). Validated as a UUID so an obviously-malformed id fails
 * fast (400) before reaching a use case.
 */
export const ElectionIdParamSchema = z
  .object({
    electionId: electionIdString,
  })
  .strip();
export type ElectionIdParamDto = z.infer<typeof ElectionIdParamSchema>;
