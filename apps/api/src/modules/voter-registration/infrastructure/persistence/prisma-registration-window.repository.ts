/**
 * PrismaRegistrationWindowRepository — infrastructure adapter implementing the
 * application {@link RegistrationWindowRepository} port on top of Prisma
 * (components.md — Infrastructure, D3-8).
 *
 * Read-only adapter: loads an election's online-{@link RegistrationWindow} (one
 * per election, `unique(electionId)`). A missing window resolves to `null`,
 * which the application layer treats as "registration closed". Row ↔ domain
 * translation is delegated to `voter-registration.mapper.ts`.
 */
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { RegistrationWindowRepository } from "../../application/ports";
import type { RegistrationWindow } from "../../domain";

import { toDomainRegistrationWindow } from "./voter-registration.mapper";

@Injectable()
export class PrismaRegistrationWindowRepository implements RegistrationWindowRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Loads the {@link RegistrationWindow} for `electionId`, or `null` when no
   * window has been configured. Backed by the `unique(electionId)` index.
   */
  async findByElection(electionId: string): Promise<RegistrationWindow | null> {
    const row = await this.prisma.registrationWindow.findUnique({ where: { electionId } });
    return row ? toDomainRegistrationWindow(row) : null;
  }
}
