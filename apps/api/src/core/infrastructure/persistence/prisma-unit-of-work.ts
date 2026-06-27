/**
 * PrismaUnitOfWork — transaction boundary adapter
 * (core/infrastructure/persistence).
 *
 * Implements the {@link UnitOfWork} port from `@election/shared-types` by
 * wrapping `prisma.$transaction`. Work supplied to {@link run} executes inside
 * a single interactive transaction that commits on success and rolls back if
 * the work throws.
 *
 * The transaction handle is exposed to callers as the opaque
 * {@link TransactionContext} (the application layer treats it as opaque).
 * Repository adapters in the infrastructure layer unwrap it back to a Prisma
 * transaction client via {@link fromTransactionContext} to perform writes,
 * keeping mapping concerns out of this boundary.
 */
import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type {
  TransactionContext,
  UnitOfWork,
} from "@election/shared-types";

import { PrismaService } from "./prisma.service";

/** Concrete Prisma transaction client carried by a {@link TransactionContext}. */
export type PrismaTransaction = Prisma.TransactionClient;

@Injectable()
export class PrismaUnitOfWork implements UnitOfWork {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(work: (ctx: TransactionContext) => Promise<T>): Promise<T> {
    // Interactive transaction: Prisma commits when the callback resolves and
    // rolls back automatically if it rejects.
    return this.prisma.$transaction((tx) =>
      work(toTransactionContext(tx)),
    );
  }
}

/** Wraps a Prisma transaction client as the opaque port-level context. */
export function toTransactionContext(
  tx: PrismaTransaction,
): TransactionContext {
  return tx as unknown as TransactionContext;
}

/**
 * Unwraps a {@link TransactionContext} back to the Prisma transaction client.
 * Intended for use by infrastructure repository adapters only.
 */
export function fromTransactionContext(
  ctx: TransactionContext,
): PrismaTransaction {
  return ctx as unknown as PrismaTransaction;
}
