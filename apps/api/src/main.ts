/**
 * API bootstrap entry point (NestJS, foundation).
 *
 * Loads + validates configuration, builds the Nest application from
 * {@link AppModule}, mounts the global `/api/v1` prefix, and starts the HTTP
 * server. Global pipes/filters/interceptors and the correlation-id middleware
 * are wired inside {@link AppModule} (composition root).
 *
 * Degraded-mode friendly: the server boots even when PostgreSQL/Redis are
 * unreachable (PrismaService logs+continues; the cache reports errors lazily),
 * so `/api/v1/health` can report readiness (`503` until both are up) without
 * the process crashing at startup.
 */
import "reflect-metadata";

import { NestFactory } from "@nestjs/core";
import { loadConfig } from "@election/config";

import { AppModule } from "./app.module";

/** Global API prefix (matches api-spec.md — base `/api/v1`). */
const GLOBAL_PREFIX = "api/v1";

export async function bootstrap(): Promise<void> {
  const config = loadConfig();

  const app = await NestFactory.create(AppModule.forRoot(config), {
    // Pino is the app logger; Nest's default logger stays for bootstrap lines.
    bufferLogs: false,
  });

  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);

  // eslint-disable-next-line no-console
  console.log(`[api] foundation API listening on http://localhost:${port}/${GLOBAL_PREFIX}`);
}

void bootstrap();
