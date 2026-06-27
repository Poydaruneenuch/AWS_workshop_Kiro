/**
 * PrismaVoterRepository — infrastructure adapter implementing the application
 * {@link VoterRepository} port on top of Prisma (components.md — Infrastructure).
 *
 * The voter record is owned by the foundation shared kernel; this unit only
 * upserts it by `nationalIdHash` (PDPA — never raw PII, D3-7) and resolves it by
 * opaque id to build a {@link VoterRef}. The `upsert` keyed on the unique
 * `nationalIdHash` is idempotent: repeated calls for the same hash resolve to the
 * same `voterId`.
 *
 * Row ↔ domain translation is delegated to `voter-registration.mapper.ts`. This
 * is the only voter-registration class (alongside the sibling repos) allowed to
 * touch Prisma; the domain / application layers depend on the port only.
 */
import { Injectable } from "@nestjs/common";
import type { VoterRef } from "@election/shared-types";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { UpsertVoterInput, VoterRepository } from "../../application/ports";

import { toVoterRef } from "./voter-registration.mapper";

@Injectable()
export class PrismaVoterRepository implements VoterRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inserts or updates the shared-kernel voter identified by `nationalIdHash`,
   * returning the resulting {@link VoterRef}. Idempotent on the unique hash key:
   * an existing voter keeps its stable `voterId` while its `districtCode`
   * snapshot is refreshed (D3-7).
   */
  async upsertByNationalIdHash(input: UpsertVoterInput): Promise<VoterRef> {
    const row = await this.prisma.voter.upsert({
      where: { nationalIdHash: input.nationalIdHash },
      create: {
        nationalIdHash: input.nationalIdHash,
        districtCode: input.districtCode,
      },
      update: {
        districtCode: input.districtCode,
      },
    });
    return toVoterRef(row);
  }

  /** Resolves a voter by opaque id, or `null` when unknown. */
  async findById(voterId: string): Promise<VoterRef | null> {
    const row = await this.prisma.voter.findUnique({ where: { id: voterId } });
    return row ? toVoterRef(row) : null;
  }
}
