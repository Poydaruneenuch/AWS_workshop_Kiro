/**
 * LocalKmsAdapter — offline, deterministic stand-in for AWS KMS (dev/test).
 *
 * Implements the same `@election/crypto` {@link KeyProvider} (and
 * {@link MacKeyProvider}) contract as {@link KmsKeyProvider}, but backed by a
 * deterministic in-memory KEK so the API runs with no AWS dependency. It reuses
 * the audited `LocalKeyProvider` from `@election/crypto` and only adapts the
 * construction surface to mirror the KMS adapter (a `keyId` + `seed`).
 *
 * SECURITY: development/test only. The seed is a non-secret placeholder; real
 * deployments wire {@link KmsKeyProvider}.
 */
import {
  LocalKeyProvider,
  type DataKey,
  type KeyProvider,
  type MacKeyProvider,
} from "@election/crypto";

/** Construction options for {@link LocalKmsAdapter}. */
export interface LocalKmsAdapterOptions {
  /** Deterministic seed for KEK/MAC derivation. Defaults to the package default. */
  readonly seed?: string | Uint8Array;
  /** Default key id used when `keyId` is omitted (mirrors KMS `KMS_KEY_ID`). */
  readonly defaultKeyId?: string;
}

export class LocalKmsAdapter implements KeyProvider, MacKeyProvider {
  private readonly inner: LocalKeyProvider;

  constructor(options: LocalKmsAdapterOptions = {}) {
    this.inner = new LocalKeyProvider({
      seed: options.seed,
      defaultKeyId: options.defaultKeyId,
    });
  }

  generateDataKey(keyId?: string): Promise<DataKey> {
    return this.inner.generateDataKey(keyId);
  }

  decryptDataKey(encrypted: Uint8Array, keyId?: string): Promise<Uint8Array> {
    return this.inner.decryptDataKey(encrypted, keyId);
  }

  getMacKey(keyId?: string): Promise<Uint8Array> {
    return this.inner.getMacKey(keyId);
  }
}
