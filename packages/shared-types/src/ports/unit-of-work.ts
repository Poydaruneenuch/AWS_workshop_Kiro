/**
 * UnitOfWork port — transaction boundary (implemented by PrismaUnitOfWork,
 * task 4.3). Use cases run business writes plus the outbox write atomically
 * inside `run`. Pure TypeScript — no framework / IO imports.
 */

/**
 * Opaque transaction handle passed to work executed inside a unit of work.
 * Infrastructure adapters cast this to their concrete transaction (e.g. a
 * Prisma transaction client); the application layer treats it as opaque.
 */
export interface TransactionContext {
  readonly __transaction: unique symbol;
}

/** Transaction-boundary contract. */
export interface UnitOfWork {
  /**
   * Runs `work` inside a single transaction, committing on success and rolling
   * back if `work` throws. Returns whatever `work` resolves to.
   */
  run<T>(work: (ctx: TransactionContext) => Promise<T>): Promise<T>;
}
