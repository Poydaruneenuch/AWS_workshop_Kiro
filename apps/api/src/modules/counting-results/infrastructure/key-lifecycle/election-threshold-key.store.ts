/**
 * ElectionThresholdKeyStore — the narrow persistence seam the
 * {@link TrustedDealerKeyLifecycle} adapter writes/reads its
 * {@link ElectionThresholdKey} rows through.
 *
 * Extracting this seam (rather than touching Prisma inline in the lifecycle)
 * keeps the key-lifecycle adapter — and its contract test — free of a database
 * dependency: the contract test drives an in-memory store, while production
 * binds {@link PrismaElectionThresholdKeyStore}. The record is a plain,
 * serializable row shape (no domain types, no curve points) — point/scalar
 * (de)serialization lives in the lifecycle adapter.
 *
 * Infrastructure layer — Prisma imports are allowed here.
 */
import { Injectable } from "@nestjs/common";

import type { Prisma } from "@prisma/client";

import { PrismaService } from "../../../../core/infrastructure/persistence";

/** A persisted threshold-key row (plain, serializable). */
export interface ElectionThresholdKeyRecord {
  /** Election the key belongs to. */
  readonly electionId: string;
  /** Compressed-hex election public key (`pk = sk·G`). */
  readonly publicKeyHex: string;
  /** Reconstruction threshold `k`. */
  readonly threshold: number;
  /** Total number of trustees `n`. */
  readonly trusteeCount: number;
  /** Each share's PUBLIC point (`s_i·G`), keyed by share index → compressed hex. */
  readonly sharePublics: Readonly<Record<string, string>>;
  /** Each share's SECRET value, encrypted at rest, keyed by share index → base64 envelope. */
  readonly encryptedShares: Readonly<Record<string, string>>;
  /** When the key was generated. */
  readonly createdAt: Date;
}

/** Persistence seam for the interim trusted-dealer threshold key (one per election). */
export interface ElectionThresholdKeyStore {
  /** Loads the threshold-key row for an election, or `null` when none exists. */
  findByElection(electionId: string): Promise<ElectionThresholdKeyRecord | null>;
  /** Inserts a new threshold-key row (unique per election — fails on duplicate). */
  insert(record: ElectionThresholdKeyRecord): Promise<void>;
}

/** Prisma-backed {@link ElectionThresholdKeyStore}. */
@Injectable()
export class PrismaElectionThresholdKeyStore implements ElectionThresholdKeyStore {
  constructor(private readonly prisma: PrismaService) {}

  async findByElection(electionId: string): Promise<ElectionThresholdKeyRecord | null> {
    const row = await this.prisma.electionThresholdKey.findUnique({ where: { electionId } });
    if (row === null) {
      return null;
    }
    return {
      electionId: row.electionId,
      publicKeyHex: row.publicKeyHex,
      threshold: row.threshold,
      trusteeCount: row.trusteeCount,
      sharePublics: row.sharePublics as Readonly<Record<string, string>>,
      encryptedShares: row.encryptedShares as Readonly<Record<string, string>>,
      createdAt: row.createdAt,
    };
  }

  async insert(record: ElectionThresholdKeyRecord): Promise<void> {
    await this.prisma.electionThresholdKey.create({
      data: {
        electionId: record.electionId,
        publicKeyHex: record.publicKeyHex,
        threshold: record.threshold,
        trusteeCount: record.trusteeCount,
        sharePublics: record.sharePublics as unknown as Prisma.InputJsonValue,
        encryptedShares: record.encryptedShares as unknown as Prisma.InputJsonValue,
        createdAt: record.createdAt,
      },
    });
  }
}
