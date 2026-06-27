/**
 * EnvelopeCryptoService — the `CryptoService` port implementation.
 *
 * Implements `@election/shared-types` `CryptoService` using the envelope
 * encryption pattern: each `encrypt` generates a fresh data key via a
 * {@link KeyProvider} (KMS or local), encrypts the payload with AES-256-GCM,
 * and emits a self-describing envelope (wrapped data key + IV + tag + ciphertext).
 * `decrypt` reverses it. `sign`/`verify` use HMAC-SHA-256 over a stable MAC key
 * from a {@link MacKeyProvider}.
 *
 * Foundation-level scaffolding only — no ballot specifics. End-to-end ballot
 * encryption / threshold decryption is implemented later in the vote-crypto unit.
 *
 * This class is pure orchestration; all IO lives behind the provider interfaces.
 */
import type { CryptoService } from "@election/shared-types";

import { CryptoConfigurationError } from "../errors";
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  constantTimeEqual,
  hmacSha256,
} from "../primitives";
import {
  isMacKeyProvider,
  type KeyProvider,
  type MacKeyProvider,
} from "./key-provider";
import { parseEnvelope, serializeEnvelope } from "./envelope-format";

/** Construction options for {@link EnvelopeCryptoService}. */
export interface EnvelopeCryptoServiceOptions {
  /**
   * Source of the stable MAC key for `sign`/`verify`. Defaults to the
   * `keyProvider` when it also implements {@link MacKeyProvider} (e.g. the
   * local provider). When neither is available, `sign`/`verify` reject with a
   * {@link CryptoConfigurationError}.
   */
  readonly macKeyProvider?: MacKeyProvider;
}

/** Zeroes a key buffer after use (best-effort hygiene; not a security guarantee). */
function wipe(key: Uint8Array): void {
  key.fill(0);
}

export class EnvelopeCryptoService implements CryptoService {
  private readonly keyProvider: KeyProvider;
  private readonly macKeyProvider?: MacKeyProvider;

  constructor(keyProvider: KeyProvider, options: EnvelopeCryptoServiceOptions = {}) {
    this.keyProvider = keyProvider;
    this.macKeyProvider =
      options.macKeyProvider ??
      (isMacKeyProvider(keyProvider) ? keyProvider : undefined);
  }

  async encrypt(plaintext: Uint8Array, keyId?: string): Promise<Uint8Array> {
    const dataKey = await this.keyProvider.generateDataKey(keyId);
    try {
      const parts = aesGcmEncrypt(dataKey.plaintext, plaintext);
      return serializeEnvelope(dataKey.encrypted, parts);
    } finally {
      wipe(dataKey.plaintext);
    }
  }

  async decrypt(ciphertext: Uint8Array, keyId?: string): Promise<Uint8Array> {
    const parts = parseEnvelope(ciphertext);
    const dataKey = await this.keyProvider.decryptDataKey(
      parts.encryptedDataKey,
      keyId,
    );
    try {
      return aesGcmDecrypt(dataKey, {
        iv: parts.iv,
        authTag: parts.authTag,
        ciphertext: parts.ciphertext,
      });
    } finally {
      wipe(dataKey);
    }
  }

  async sign(payload: Uint8Array, keyId?: string): Promise<Uint8Array> {
    const macKey = await this.requireMacKey(keyId);
    try {
      return hmacSha256(macKey, payload);
    } finally {
      wipe(macKey);
    }
  }

  async verify(
    payload: Uint8Array,
    signature: Uint8Array,
    keyId?: string,
  ): Promise<boolean> {
    const macKey = await this.requireMacKey(keyId);
    try {
      const expected = hmacSha256(macKey, payload);
      return constantTimeEqual(expected, signature);
    } finally {
      wipe(macKey);
    }
  }

  private async requireMacKey(keyId?: string): Promise<Uint8Array> {
    if (!this.macKeyProvider) {
      throw new CryptoConfigurationError(
        "sign/verify requires a MacKeyProvider; the configured key provider " +
          "does not support MAC keys (KMS-based MAC/signing lands in vote-crypto)",
      );
    }
    return this.macKeyProvider.getMacKey(keyId);
  }
}
