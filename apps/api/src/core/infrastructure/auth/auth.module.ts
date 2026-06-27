/**
 * AuthModule — composition root for auth & RBAC (core/infrastructure/auth).
 *
 * Wires the auth infrastructure to DI tokens so application/interface code
 * depends on abstractions:
 *   - JWT_SERVICE → {@link JwtService} (issues/verifies internal session JWTs)
 *   - AuthGuard   → validates the bearer JWT, attaches { sub, role }
 *   - RolesGuard  → enforces `@Roles()` via the pure {@link canAccess} predicate
 *   - OidcStrategy (optional) → Digital ID (ThaiD/NDID) OIDC login
 *
 * Register with `AuthModule.forRoot({ jwt, secretsProvider, oidc })` at the
 * application root. The signing key is fetched from the SecretsProvider at
 * runtime (or supplied statically for tests via `jwt.signingKey`). `@Global()`
 * so the guards and JwtService are injectable across feature modules.
 */
import {
  Global,
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PassportModule } from "@nestjs/passport";
import type { SecretsProvider } from "@election/config";

import { AuthGuard } from "./auth.guard";
import {
  JWT_OPTIONS,
  JWT_SERVICE,
  OIDC_STRATEGY_CONFIG,
  SECRETS_PROVIDER,
} from "./auth.tokens";
import { JwtService, type JwtServiceConfig } from "./jwt.service";
import { OidcStrategy, type OidcStrategyConfig } from "./oidc.strategy";
import { RolesGuard } from "./roles.guard";

/** Options for {@link AuthModule.forRoot}. */
export interface AuthModuleOptions {
  /** JWT signing/verification configuration. */
  readonly jwt?: JwtServiceConfig;
  /**
   * SecretsProvider used to fetch the JWT signing key (and OIDC client secret).
   * Omit only when `jwt.signingKey` is supplied (tests/local).
   */
  readonly secretsProvider?: SecretsProvider;
  /** OIDC strategy configuration; when present, the OidcStrategy is registered. */
  readonly oidc?: OidcStrategyConfig;
}

@Global()
@Module({})
export class AuthModule {
  static forRoot(options: AuthModuleOptions = {}): DynamicModule {
    const providers: Provider[] = [
      { provide: JWT_OPTIONS, useValue: options.jwt ?? {} },
      { provide: SECRETS_PROVIDER, useValue: options.secretsProvider ?? null },
      {
        provide: JWT_SERVICE,
        useFactory: (config: JwtServiceConfig, secrets: SecretsProvider | null) =>
          new JwtService(config, secrets ?? undefined),
        inject: [JWT_OPTIONS, SECRETS_PROVIDER],
      },
      Reflector,
      AuthGuard,
      RolesGuard,
    ];

    if (options.oidc !== undefined) {
      providers.push({ provide: OIDC_STRATEGY_CONFIG, useValue: options.oidc });
      providers.push({
        provide: OidcStrategy,
        useFactory: (config: OidcStrategyConfig) => new OidcStrategy(config),
        inject: [OIDC_STRATEGY_CONFIG],
      });
    }

    return {
      module: AuthModule,
      imports: [PassportModule],
      providers,
      exports: [JWT_SERVICE, JWT_OPTIONS, AuthGuard, RolesGuard],
    };
  }
}
