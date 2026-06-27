/**
 * ElectionRef — reference to an election (contest) within the system.
 *
 * Shared kernel. Bangkok runs two kinds of contest: the city-wide Governor
 * (ผู้ว่าฯ กทม.) and the per-district Council member (สก.). Pure TypeScript —
 * no framework / IO imports.
 */

import type { DistrictCode } from "./district-code";

/** Kind of election contest. */
export enum ElectionKind {
  /** City-wide Governor election (ผู้ว่าฯ กทม.). */
  GOVERNOR = "GOVERNOR",
  /** Per-district Council member election (สก.). */
  COUNCIL = "COUNCIL",
}

/** Reference to a specific election contest. */
export interface ElectionRef {
  /** Stable election/contest identifier (UUID). */
  readonly electionId: string;
  /** Whether this is a governor (city-wide) or council (per-district) contest. */
  readonly kind: ElectionKind;
  /**
   * District scope for {@link ElectionKind.COUNCIL} contests; omitted for the
   * city-wide {@link ElectionKind.GOVERNOR} contest.
   */
  readonly districtCode?: DistrictCode;
}
