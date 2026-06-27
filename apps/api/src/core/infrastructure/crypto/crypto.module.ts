/**
 * CryptoModule — composition root for crypto (core/infrastructure/crypto).
 *
 * Wires the `CryptoService` port to {@link EnvelopeCryptoService}, backed by a
 * {@link KeyProvider}:
 *   - AWS KMS ({@link KmsKeyProvider}) in real environments (encryption at rest,
 *     D3-15), or
 *   - the deterministic offline {@link LocalKmsAdapter} for dev/test.
 *
 * Application / interface code depends only on the `CRYPTO_SERVICE` token. The
 * module is `@Global()` so the crypto service is injectable across feature
 * modules.
 *
 * Register at the application root, e.g. from `@election/config`:
 *   `CryptoModule.forRoot({ kmsKeyId: cfg.KMS_KEY_ID, useLocal: cfg.NODE_ENV !== "production" })`
 *
 * SCOPE: foundation scaffolding (encryption at rest + KMS envelope). E2E ballot
 * encryption / threshold decryption is implemented in the vote-crypto unit.
 */
import {
  Global,
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import { EnvelopeCryptoService, type KeyProvider } from "@election/crypto";

import { CRYPTO_SERVICE, KEY_PROVIDER } from "./crypto.tokens";
import { KmsKeyProvider } from "./kms-key-provider";
import { LocalKmsAdapter } from "./local-kms.adapter";

/** Options for {@link CryptoModule.forRoot}. */
export interface CryptoModuleOptions {
  /**
   * Use the deterministic offline {@link LocalKmsAdapter} instead of AWS KMS.
   * Intended for dev/test; never enable in production.
   */
  useLocal?: boolean;
  /** AWS KMS key id / ARN / alias (required when `useLocal` is false). */
  kmsKeyId?: string;
  /** AWS region for the KMS client. */
  region?: string;
  /** Deterministic seed for the local adapter (dev/test only). */
  localSeed?: string;
  /** Pre-built key provider (advanced / testing). Overrides the above. */
  keyProvider?: KeyProvider;
}

@Global()
@Module({})
export class CryptoModule {
  static forRoot(options: CryptoModuleOptions = {}): DynamicModule {
    const keyProviderProvider: Provider = {
      provide: KEY_PROVIDER,
      useFactory: (): KeyProvider => CryptoModule.resolveKeyProvider(options),
    };

    const cryptoServiceProvider: Provider = {
      provide: CRYPTO_SERVICE,
      useFactory: (keyProvider: KeyProvider) =>
        new EnvelopeCryptoService(keyProvider),
      inject: [KEY_PROVIDER],
    };

    return {
      module: CryptoModule,
      providers: [keyProviderProvider, cryptoServiceProvider],
      exports: [CRYPTO_SERVICE, KEY_PROVIDER],
    };
  }

  private static resolveKeyProvider(options: CryptoModuleOptions): KeyProvider {
    if (options.keyProvider) {
      return options.keyProvider;
    }
    if (options.useLocal) {
      return new LocalKmsAdapter({ seed: options.localSeed });
    }
    if (!options.kmsKeyId) {
      throw new Error(
        "CryptoModule.forRoot requires `kmsKeyId` when `useLocal` is not set",
      );
    }
    return new KmsKeyProvider({
      defaultKeyId: options.kmsKeyId,
      region: options.region,
    });
  }
}
