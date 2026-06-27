/**
 * LoggingModule — composition root for structured logging
 * (core/infrastructure/logging).
 *
 * Binds the {@link LOGGER} port token to a configured {@link PinoLogger}
 * adapter. `@Global()` so any provider (e.g. the GlobalExceptionFilter,
 * MessagingModule's EventBus) can inject the logger via the token.
 */
import { Global, Module, type DynamicModule } from "@nestjs/common";

import { LOGGER } from "./logging.tokens";
import { PinoLogger, type PinoLoggerOptions } from "./pino.logger";

@Global()
@Module({})
export class LoggingModule {
  static forRoot(options: PinoLoggerOptions = {}): DynamicModule {
    return {
      module: LoggingModule,
      providers: [{ provide: LOGGER, useFactory: () => PinoLogger.create(options) }],
      exports: [LOGGER],
    };
  }
}
