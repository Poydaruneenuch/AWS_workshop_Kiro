/**
 * PrismaService — thin Prisma client provider (core/infrastructure/persistence).
 *
 * Outbound adapter; framework/IO is allowed here (the domain/application layers
 * stay pure and never import Prisma). This is the single shared `PrismaClient`
 * instance for the API process. It manages the connection lifecycle through
 * NestJS module hooks. Adapter mapping concerns live in each unit's repository
 * adapters, not here.
 */
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  /**
   * Opens the database connection when the module starts.
   *
   * A connection failure at boot is logged but NOT thrown: the process still
   * starts so liveness routing and the `/health` readiness probe work (health
   * reports `db: "down"` until the database is reachable). Prisma reconnects
   * lazily on the next query. Fail-fast-at-boot can be layered on later via an
   * explicit readiness gate if required.
   */
  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn(
        `[PrismaService] database not reachable at startup; continuing in degraded mode: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Closes the database connection on shutdown to avoid leaked handles. */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
