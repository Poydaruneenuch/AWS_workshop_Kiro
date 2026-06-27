/**
 * BallotKind — the kind of ballot a voter casts in this unit.
 *
 *   GOVERNOR (ผู้ว่าฯ กทม.) — citywide, at most one pick.
 *   COUNCIL  (สก.)         — per-district, at most `seatCount` (1–3) picks.
 *
 * Mirrors election-admin `BallotType` (shared vocabulary) but is owned by the
 * ballot-voting domain so this layer stays decoupled. Pure TypeScript — no
 * framework / IO imports.
 */

/** The kind of ballot a voter casts. */
export enum BallotKind {
  /** ผู้ว่าราชการกรุงเทพมหานคร — citywide, ≤ 1 pick. */
  GOVERNOR = "GOVERNOR",
  /** สมาชิกสภากรุงเทพมหานคร — per-district, ≤ seatCount (1–3) picks. */
  COUNCIL = "COUNCIL",
}

/** All ballot kinds as a readonly tuple (stable iteration order). */
export const ALL_BALLOT_KINDS: readonly BallotKind[] = [BallotKind.GOVERNOR, BallotKind.COUNCIL] as const;

/** Type guard: is the value a known {@link BallotKind}? */
export function isBallotKind(value: unknown): value is BallotKind {
  return typeof value === "string" && (ALL_BALLOT_KINDS as readonly string[]).includes(value);
}
