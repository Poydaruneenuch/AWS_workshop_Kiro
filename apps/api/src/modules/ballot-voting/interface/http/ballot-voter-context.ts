/**
 * BallotVoterContextReader — resolves the `districtCode` + COUNCIL `seatCount`
 * that {@link LoadBallot} needs for a voter, from the shared-kernel
 * Voter/District tables.
 *
 * ## Why this lives in the interface layer
 * `LoadBallot` is intentionally pure: it receives `voterId`, `electionId`,
 * `districtCode` and `seatCount` on its request and never performs a cross-unit
 * District lookup. Something at the edge must resolve the district context for
 * the authenticated voter. There is no session→Voter resolver port yet (the same
 * documented identity gap as voter-registration), so this thin read is confined
 * to the interface layer (where framework/IO is allowed) rather than leaking
 * into the domain/application layers. It is the pragmatic seam described in the
 * task note — a thin Prisma read of the shared-kernel Voter (districtCode) +
 * District (seatCount).
 *
 * ## Identity / resolution strategy (documented pragmatic choice)
 *   1. Treat the authenticated session subject (`sub`) as the `voterId` (the
 *      voter-registration precedent). Look up the Voter row by id and join its
 *      District for the seat count.
 *   2. If the voter row cannot be resolved (the session↔voter link is not yet
 *      established in dev, or `sub` is not a Voter uuid), return `null` — the
 *      controller surfaces 404.
 *
 * SECURITY (integrity): the district is derived SOLELY from the authenticated
 * voter's Voter row — never from client-supplied input. A voter therefore can
 * only ever load/cast the ballots for their own registered district; there is
 * no client override that could let them vote in another เขต. (A real
 * session→Voter resolver will replace step 1; the trust boundary stays the
 * same.)
 *
 * Outbound/edge adapter — framework / IO is allowed here.
 */
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../../../../core/infrastructure/persistence";

/** Resolved district context for a voter's ballots. */
export interface BallotVoterContext {
  /** The voter's district code. */
  readonly districtCode: string;
  /** COUNCIL seat count for that district (1–3). */
  readonly seatCount: number;
}

/** Resolves a voter's district context for {@link LoadBallot}. */
export interface BallotVoterContextReader {
  /**
   * Resolves the `districtCode` + `seatCount` for the authenticated `voterId`
   * STRICTLY from their Voter row (never from client input). Returns `null`
   * when the voter cannot be resolved (→ controller 404).
   */
  resolve(voterId: string): Promise<BallotVoterContext | null>;
}

/** Prisma-backed {@link BallotVoterContextReader} over the shared-kernel tables. */
@Injectable()
export class PrismaBallotVoterContext implements BallotVoterContextReader {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves the voter's district context via the Voter row (the session
   * subject is treated as the voter id). The district is taken only from the
   * voter's own record — there is no client-supplied override (integrity).
   * Returns `null` when the voter row cannot be resolved.
   */
  async resolve(voterId: string): Promise<BallotVoterContext | null> {
    try {
      const voter = await this.prisma.voter.findUnique({
        where: { id: voterId },
        select: { districtCode: true, district: { select: { seatCount: true } } },
      });
      if (voter === null) {
        return null;
      }
      return { districtCode: voter.districtCode, seatCount: voter.district.seatCount };
    } catch {
      // A malformed id (e.g. `sub` is not a uuid) raises a Prisma validation
      // error — treat it as "not resolvable" (fail closed → 404).
      return null;
    }
  }
}
