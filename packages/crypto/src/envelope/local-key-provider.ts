/**
 * LocalKeyProvider — deterministic, in-memory KEK key provider for dev/test.
 *
 * Stands in for AWS KMS so the system runs fully offline. The KEK is derived
 * deterministically (HKDF-SHA-256) from a configurable seed, so the same seed
 * always yields the same KEK and any envelope it produced can be decrypted by a
 * fresh instance sharing that seed — useful for reproducible tests.
 *
 * Data keys themselves are still random per `generateDataKey` (true envelope
 * encryption); only the KEK and MAC key are deterministic.
 *
 * SECURITY: not for production. The seed is a non-secret placeholder; real
 * deployments use {@link KmsKeyProvider} backed by AWS KMS.
 */
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  generateAes256Key,
  hkdfSha256,
  type AesGcmCiphertext,
} from "../primitives";
import { MalformedEnvelopeError } from "../errors";
import type { DataKey, KeyProvider, MacKeyProvider } from "./key-provider";

/** Default, non-secret development seed. Never use in production. */
export const DEFAULT_LOCAL_SEED =
  "election-local-dev-kek-seed-placeholder-do-not-use-in-prod";

/** Default KEK id when a caller does not specify one. */
export const DEFAULT_LOCAL_KEY_ID = "local-dev";

const KEK_SALT = new TextEncoder().encode("election/crypto/kek/v1");
const MAC_SALT = new TextEncoder().encode("election/crypto/mac/v1");
const KEY_BYTES = 32;

// Compact wrapped-key layout: iv(12) | authTag(16) | ciphertext(rest).
const WRAP_IV = 12;
const WRAP_TAG = 16;

/** Options for {@link LocalKeyProvider}. */
export interface LocalKeyProviderOptions {
  /** Deterministic seed for KEK/MAC derivation. Defaults to {@link DEFAULT_LOCAL_SEED}. */
  readonly seed?: string | Uint8Array;
  /** Default key id used when `keyId` is omitted. Defaults to {@link DEFAULT_LOCAL_KEY_ID}. */
  readonly defaultKeyId?: string;
}

export class LocalKeyProvider implements KeyProvider, MacKeyProvider {
  private readonly seed: Uint8Array;
  private readonly defaultKeyId: string;

  constructor(options: LocalKeyProviderOptions = {}) {
    this.seed =
      typeof options.seed === "string"
        ? new TextEncoder().encode(options.seed)
        : (options.seed ?? new TextEncoder().encode(DEFAULT_LOCAL_SEED));
    this.defaultKeyId = options.defaultKeyId ?? DEFAULT_LOCAL_KEY_ID;
  }

  async generateDataKey(keyId?: string): Promise<DataKey> {
    const plaintext = generateAes256Key();
    const kek = this.deriveKek(keyId);
    const wrapped = aesGcmEncrypt(kek, plaintext);
    return { plaintext, encrypted: this.packWrapped(wrapped) };
  }

  async decryptDataKey(encrypted: Uint8Array, keyId?: string): Promise<Uint8Array> {
    const kek = this.deriveKek(keyId);
    return aesGcmDecrypt(kek, this.unpackWrapped(encrypted));
  }

  async getMacKey(keyId?: string): Promise<Uint8Array> {
    const info = new TextEncoder().encode(`mac:${keyId ?? this.defaultKeyId}`);
    return hkdfSha256(this.seed, MAC_SALT, info, KEY_BYTES);
  }

  /** Deterministically derives a per-keyId KEK from the seed. */
  private deriveKek(keyId?: string): Uint8Array {
    const info = new TextEncoder().encode(`kek:${keyId ?? this.defaultKeyId}`);
    return hkdfSha256(this.seed, KEK_SALT, info, KEY_BYTES);
  }

  private packWrapped(parts: AesGcmCiphertext): Uint8Array {
    const out = new Uint8Array(WRAP_IV + WRAP_TAG + parts.ciphertext.length);
    out.set(parts.iv, 0);
    out.set(parts.authTag, WRAP_IV);
    out.set(parts.ciphertext, WRAP_IV + WRAP_TAG);
    return out;
  }

  private unpackWrapped(wrapped: Uint8Array): AesGcmCiphertext {
    if (wrapped.length < WRAP_IV + WRAP_TAG) {
      throw new MalformedEnvelopeError("Wrapped data key too short");
    }
    return {
      iv: wrapped.slice(0, WRAP_IV),
      authTag: wrapped.slice(WRAP_IV, WRAP_IV + WRAP_TAG),
      ciphertext: wrapped.slice(WRAP_IV + WRAP_TAG),
    };
  }
}
