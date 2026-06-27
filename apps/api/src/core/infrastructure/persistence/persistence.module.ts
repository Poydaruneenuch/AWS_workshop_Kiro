/**
 * PersistenceModule — composition root for the database layer
 * (core/infrastructure/persistence).
 *
 * Provides the shared {@link PrismaService} (single PrismaClient for the
 * process) and {@link PrismaUnitOfWork} (transaction boundary). `@Global()` so
 * any module — health controller, AuditModule, MessagingModule, domain unit
 * repositories — can inject them without re-importing this module.
 */
import { Global, Module } from "@nestjs/common";

import { PrismaService } from "./prisma.service";
import { PrismaUnitOfWork } from "./prisma-unit-of-work";

@Global()
@Module({
  providers: [PrismaService, PrismaUnitOfWork],
  exports: [PrismaService, PrismaUnitOfWork],
})
export class PersistenceModule {}
