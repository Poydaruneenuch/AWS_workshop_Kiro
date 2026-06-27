/**
 * VoterRepository — unit-local application port for the shared-kernel
 * {@link VoterRef} persistence this unit needs (US-001 / US-003).
 *
 * The voter record is owned by the foundation shared kernel; this unit only
 * upserts it by `nationalIdHash` (PDPA — never the raw national id, D3-7) and
 * resolves it by opaque id (to build a {@link VoterRef} for the central-polling
 * ACL). Implemented by `PrismaVoterRepository` in infrastructure (Phase 3); the
 * application layer programs against this interface only.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { VoterRef } from "@election/shared-types";

/** Fields required to upsert a voter by their salted national-id hash. */
export interface UpsertVoterInput {
  /** Salted one-way hash of the national id (the upsert key — never raw PII). */
  readonly nationalIdHash: string;
  /** District the voter is registered in (`BKK-NN`), snapshotted at check time. */
  readonly districtCode: string;
}

/** Persistence contract for the shared-kernel voter record. */
export interface VoterRepository {
  /**
   * Inserts or updates the voter identified by `nationalIdHash`, returning the
   * resulting {@link VoterRef} (stable opaque `voterId` + district). Idempotent:
   * repeated calls for the same hash resolve to the same `voterId` (D3-7).
   */
  upsertByNationalIdHash(input: UpsertVoterInput): Promise<VoterRef>;

  /** Resolves a voter by opaque id, or `null` when unknown. */
  findById(voterId: string): Promise<VoterRef | null>;
}
