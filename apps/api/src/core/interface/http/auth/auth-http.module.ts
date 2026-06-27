/**
 * AuthHttpModule (core/interface/http/auth).
 *
 * Registers the {@link AuthController} (GET /auth/me). Relies on the global
 * {@link AuthModule} (core/infrastructure/auth) for the JwtService/AuthGuard,
 * so it only declares controllers.
 *
 * `forRoot({ enableDevLogin })` ADDITIVELY registers the DEV-ONLY
 * {@link DevAuthController} (`/auth/dev/*`) when `enableDevLogin` is true (the
 * app root passes `NODE_ENV !== "production"`). It is NEVER registered in
 * production. The legacy static usage (`imports: [AuthHttpModule]`) keeps
 * working and registers only the production-safe AuthController.
 */
import { Module, type DynamicModule } from "@nestjs/common";

import { AuthController } from "./auth.controller";
import { DevAuthController } from "./dev-auth.controller";

/** Options for {@link AuthHttpModule.forRoot}. */
export interface AuthHttpModuleOptions {
  /** When true, also register the dev-only `/auth/dev/*` login controller. */
  readonly enableDevLogin?: boolean;
}

@Module({
  controllers: [AuthController],
})
export class AuthHttpModule {
  static forRoot(options: AuthHttpModuleOptions = {}): DynamicModule {
    return {
      module: AuthHttpModule,
      controllers: options.enableDevLogin ? [AuthController, DevAuthController] : [AuthController],
    };
  }
}
