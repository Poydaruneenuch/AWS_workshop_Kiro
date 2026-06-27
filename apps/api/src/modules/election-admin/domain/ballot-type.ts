/**
 * BallotType — the kind of ballot a candidate stands on.
 *
 *   GOVERNOR (ผู้ว่าฯ กทม.) — one seat for all of Bangkok; candidates carry no
 *                            district (districtCode = null).
 *   COUNCIL  (สก.)         — per-district seats; candidates require a districtCode.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** The ballot a candidate competes on (data-model.md — Candidate.ballotType). */
export enum BallotType {
  /** ผู้ว่าราชการกรุงเทพมหานคร — 1 seat, all of Bangkok (no district). */
  GOVERNOR = "GOVERNOR",
  /** สมาชิกสภากรุงเทพมหานคร — per-district seats (requires districtCode). */
  COUNCIL = "COUNCIL",
}
