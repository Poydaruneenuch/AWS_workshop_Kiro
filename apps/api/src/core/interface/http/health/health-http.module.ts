/**
 * HealthHttpModule (core/interface/http/health).
 *
 * Registers the {@link HealthController} (GET /health). Depends on the
 * PrismaService (persistence module) and the CACHE_STORE token (global
 * CacheModule) being available in the application root.
 */
import { Module } from "@nestjs/common";

import { HealthController } from "./health.controller";

@Module({
  controllers: [HealthController],
})
export class HealthHttpModule {}
