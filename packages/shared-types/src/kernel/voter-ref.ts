/**
 * VoterRef — minimal, privacy-preserving reference to an eligible voter.
 *
 * Shared kernel. Carries only an opaque voter id plus the voter's district —
 * never PII or anything linkable to ballot content (PDPA + unlinkability,
 * data-model.md). Pure TypeScript — no framework / IO imports.
 */

import type { DistrictCode } from "./district-code";

/** Opaque reference to a voter known to the system. */
export interface VoterRef {
  /** Stable opaque voter identifier (UUID). Not the national id. */
  readonly voterId: string;
  /** District the voter is registered in. */
  readonly districtCode: DistrictCode;
}
