/**
 * Request / query DTOs for the ballot-voting interface controller
 * (api-spec.md — base `/api/v1/ballot`).
 *
 * Each schema is a zod object validated by the foundation {@link ZodValidationPipe}
 * (a failure becomes a 400 VALIDATION envelope of `[{ field, issue }]`). Request
 * body schemas are `.strict()` so unexpected fields are rejected; query schemas
 * use `.strip()` to tolerate unrelated query params.
 *
 * The authoritative business rules live in the ballot-voting domain
 * (`BallotSelectionRules`, `BallotSession`) and the application use cases; the
 * schemas here only enforce coarse transport shape so obviously-malformed input
 * fails fast. In particular the per-ballot pick limits (GOVERNOR ≤ 1,
 * COUNCIL ≤ seatCount) and the abstain/pick mutual exclusion are NOT enforced
 * here — they are the domain's responsibility (P-BV1), surfaced as
 * INVALID_SELECTION (422).
 *
 * Interface layer: importing `zod` here is allowed (only domain/application stay pure).
 */
import { z } from "zod";

import { BallotKind } from "../../../domain";

/** A non-empty election identifier (UUID reference owned by election-admin). */
const electionIdString = z.string().trim().min(1, "ต้องระบุรหัสการเลือกตั้ง");

/**
 * `GET /api/v1/ballot?electionId=` — load the voter's ballots (US-007).
 *
 * `electionId` is required. The district + seat count are resolved SOLELY from
 * the authenticated voter's Voter row (no client-supplied district override —
 * integrity: a voter cannot load another เขต's ballot).
 */
export const LoadBallotQuerySchema = z
  .object({
    electionId: electionIdString,
  })
  .strip();
export type LoadBallotQueryDto = z.infer<typeof LoadBallotQuerySchema>;

/** One per-ballot choice on the `POST /selections` request. */
const BallotChoiceSchema = z
  .object({
    kind: z.nativeEnum(BallotKind),
    candidateIds: z.array(z.string().trim().min(1)).default([]),
    noVote: z.boolean(),
  })
  .strict();

/**
 * `POST /api/v1/ballot/selections` — save the voter's draft selections (US-008).
 * The selection rules themselves are validated by the domain, not here.
 */
export const SelectChoicesRequestSchema = z
  .object({
    electionId: electionIdString,
    selections: z.array(BallotChoiceSchema).min(1, "ต้องมีอย่างน้อยหนึ่งบัตร"),
  })
  .strict();
export type SelectChoicesRequestDto = z.infer<typeof SelectChoicesRequestSchema>;

/** `GET /api/v1/ballot/review?electionId=` — review draft selections (US-008). */
export const ReviewBallotQuerySchema = z
  .object({
    electionId: electionIdString,
  })
  .strip();
export type ReviewBallotQueryDto = z.infer<typeof ReviewBallotQuerySchema>;

/** `POST /api/v1/ballot/confirm` — confirm and submit the ballot (US-008/009). */
export const ConfirmBallotRequestSchema = z
  .object({
    electionId: electionIdString,
  })
  .strict();
export type ConfirmBallotRequestDto = z.infer<typeof ConfirmBallotRequestSchema>;

/** `GET /api/v1/ballot/receipt?electionId=` — read the voting receipt (US-009). */
export const GetReceiptQuerySchema = z
  .object({
    electionId: electionIdString,
  })
  .strip();
export type GetReceiptQueryDto = z.infer<typeof GetReceiptQuerySchema>;
