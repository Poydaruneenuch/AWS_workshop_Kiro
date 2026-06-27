/**
 * Request / param / query DTOs for the counting-results interface controller
 * (api-spec.md — base `/api/v1/counting`).
 *
 * Each schema is a zod object validated by the foundation {@link ZodValidationPipe}
 * (a failure becomes a 400 VALIDATION envelope of `[{ field, issue }]`). Param /
 * query schemas use `.strip()` to tolerate unrelated keys (mirrors the
 * vote-crypto / ballot-voting DTOs).
 *
 * The authoritative behaviour lives in the application use cases; the schema
 * here only enforces coarse transport shape so obviously-malformed input fails
 * fast. The DLEQ proof + curve points are kept as opaque strings — the use case
 * (`SubmitDecryptionKeyShare`) decodes + cryptographically verifies them and
 * fails closed on any malformed value.
 *
 * Interface layer: importing `zod` here is allowed (only domain/application stay pure).
 */
import { z } from "zod";

/** A non-empty election identifier (UUID reference owned by election-admin). */
const electionIdString = z.string().trim().uuid("ต้องระบุรหัสการเลือกตั้งเป็น UUID");

/** A non-empty hex/opaque string (curve point or scalar) — decoded by the use case. */
const nonEmptyString = z.string().trim().min(1);

/**
 * `:electionId` path parameter — shared by every counting endpoint. Validated as
 * a UUID so an obviously-malformed id fails fast (400) before reaching a use case.
 */
export const ElectionIdParamSchema = z
  .object({
    electionId: electionIdString,
  })
  .strip();
export type ElectionIdParamDto = z.infer<typeof ElectionIdParamSchema>;

/**
 * One trustee partial decryption (per aggregated column), in canonical column
 * order. `index` is the contributing share's Shamir index; `c1` / `partial` are
 * compressed-hex curve points; `dleq` is the JSON DLEQ proof (decimal-string
 * scalars). The use case verifies every proof — the schema only checks shape.
 */
export const KeySharePartialSchema = z
  .object({
    index: z.number().int().nonnegative(),
    c1: nonEmptyString,
    partial: nonEmptyString,
    dleq: z
      .object({
        challenge: nonEmptyString,
        response: nonEmptyString,
      })
      .passthrough(),
  })
  .strip();
export type KeySharePartialDto = z.infer<typeof KeySharePartialSchema>;

/**
 * `POST /api/v1/counting/:electionId/key-shares` body — a trustee's verifiable
 * partial decryptions (US-013.2). `trusteeId` identifies the submitting trustee;
 * `partials` is the per-column partial-decryption + DLEQ list.
 */
export const SubmitKeySharesBodySchema = z
  .object({
    trusteeId: nonEmptyString,
    partials: z.array(KeySharePartialSchema).min(1, "ต้องมี partial อย่างน้อย 1 รายการ"),
  })
  .strip();
export type SubmitKeySharesBodyDto = z.infer<typeof SubmitKeySharesBodySchema>;

/**
 * `GET /api/v1/counting/:electionId/verify?trackingId=` query — individual
 * verifiability (US-015). `trackingId` is the opaque vote-crypto voteToken.
 */
export const VerifyQuerySchema = z
  .object({
    trackingId: nonEmptyString,
  })
  .strip();
export type VerifyQueryDto = z.infer<typeof VerifyQuerySchema>;
