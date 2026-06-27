/**
 * Persistence infrastructure adapters (core/infrastructure/persistence).
 *
 * Prisma client provider + UnitOfWork transaction boundary. The single place
 * the API touches the database client; repository adapters of each domain unit
 * build on these and implement their domain ports.
 */
export { PrismaService } from "./prisma.service";
export {
  PrismaUnitOfWork,
  toTransactionContext,
  fromTransactionContext,
  type PrismaTransaction,
} from "./prisma-unit-of-work";
export { PersistenceModule } from "./persistence.module";
