/**
 * PrismaRegistrationRepository — infrastructure adapter implementing the
 * application {@link RegistrationRepository} port on top of Prisma
 * (components.md — Infrastructure).
 *
 * Persists / loads the {@link OnlineRegistration} aggregate, a single-row write
 * keyed on the `unique(voterId, electionId)` constraint that enforces "at most
 * one online registration per (voter, election)" (data-model.md, D3-6). Row ↔
 * domain translation is delegated to `voter-registration.mapper.ts`.
 */
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { RegistrationRepository } from "../../application/ports";
import type { OnlineRegistration } from "../../domain";

import {
  toDomainOnlineRegistration,
  toOnlineRegistrationCreateInput,
} from "./voter-registration.mapper";

@Injectable()
export class PrismaRegistrationRepository implements RegistrationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inserts a new {@link OnlineRegistration}. A duplicate `(voterId, electionId)`
   * violates the DB unique constraint (P2002) — surfaced to the caller; the
   * application layer rejects duplicates beforehand (AlreadyRegisteredError).
   */
  async save(registration: OnlineRegistration): Promise<void> {
    await this.prisma.onlineRegistration.create({
      data: toOnlineRegistrationCreateInput(registration),
    });
  }

  /**
   * Loads the registration for `(voterId, electionId)`, or `null` when the voter
   * has not registered online for that election. Backed by the
   * `unique(voterId, electionId)` index.
   */
  async findByVoterAndElection(
    voterId: string,
    electionId: string,
  ): Promise<OnlineRegistration | null> {
    const row = await this.prisma.onlineRegistration.findUnique({
      where: { voterId_electionId: { voterId, electionId } },
    });
    return row ? toDomainOnlineRegistration(row) : null;
  }
}
