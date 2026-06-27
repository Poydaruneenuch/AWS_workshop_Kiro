/**
 * Request / query DTOs for the vote-crypto interface controller
 * (api-spec.md — base `/api/v1/votes`).
 *
 * Each schema is a zod object validated by the foundation {@link ZodValidationPipe}
 * (a failure becomes a 400 VALIDATION envelope of `[{ field, issue }]`). Query
 * schemas use `.strip()` to tolerate unrelated query params (mirrors the
 * ballot-voting DTOs).
 *
 * The authoritative behaviour lives in the application use cases; the schema
 * here only enforces coarse transport shape so obviously-malformed input fails
 * fast.
 *
 * Interface layer: importing `zod` here is allowed (only domain/application stay pure).
 */
import { z } from "zod";

/** A non-empty election identifier (UUID reference owned by election-admin). */
const electionIdString = z.string().trim().uuid("ต้องระบุรหัสการเลือกตั้งเป็น UUID");

/**
 * `GET /api/v1/votes/encryption-key?electionId=` — fetch an election's public
 * encryption key + group params for end-to-end client-side encryption (US-011).
 *
 * `electionId` is required and must be a UUID.
 */
export const GetEncryptionKeyQuerySchema = z
  .object({
    electionId: electionIdString,
  })
  .strip();
export type GetEncryptionKeyQueryDto = z.infer<typeof GetEncryptionKeyQuerySchema>;
