/**
 * Convenience factory for an offline `CryptoService`.
 *
 * Wires {@link EnvelopeCryptoService} to a deterministic {@link LocalKeyProvider}
 * for dev/test contexts that need a working `CryptoService` with no AWS
 * dependency. Production wiring (KMS) lives in `core/infrastructure/crypto`.
 */
import type { CryptoService } from "@election/shared-types";

import { EnvelopeCryptoService } from "./envelope/envelope-crypto-service";
import {
  LocalKeyProvider,
  type LocalKeyProviderOptions,
} from "./envelope/local-key-provider";

/** Builds a fully offline `CryptoService` backed by a deterministic local KEK. */
export function createLocalCryptoService(
  options: LocalKeyProviderOptions = {},
): CryptoService {
  const provider = new LocalKeyProvider(options);
  return new EnvelopeCryptoService(provider);
}
