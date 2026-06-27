/**
 * KmsKeyProvider — AWS KMS adapter SCAFFOLDING (infrastructure layer).
 *
 * Implements the `@election/crypto` {@link KeyProvider} envelope contract using
 * AWS KMS: `GenerateDataKey` produces a fresh 256-bit data key (plaintext +
 * KEK-wrapped `CiphertextBlob`), and `Decrypt` unwraps it. The KEK (the CMK)
 * never leaves KMS. This is an outbound adapter — IO is allowed here; the
 * domain/application layers depend only on the `CryptoService` port.
 *
 * SCOPE: foundation scaffolding for encryption at rest (D3-15 — KMS). It does
 * NOT implement MAC/signing (it is intentionally not a `MacKeyProvider`); KMS
 * HMAC / threshold signing lands in the vote-crypto unit. On any KMS/transport
 * failure it raises `DependencyUnavailableError`.
 *
 * The `@aws-sdk/client-kms` dependency is pinned in `apps/api/package.json` but
 * is loaded lazily so the package (and the offline dev/test path via
 * {@link LocalKmsAdapter}) does not require the SDK to be installed.
 */
import type { DataKey, KeyProvider } from "@election/crypto";

import { asKmsUnavailable } from "./crypto.errors";

/**
 * Minimal structural view of the AWS KMS client this adapter needs. Declaring
 * it locally avoids a hard compile-time dependency on the SDK types while
 * keeping the call sites type-checked.
 */
export interface KmsClientLike {
  send(command: unknown): Promise<unknown>;
}

/** Construction options for {@link KmsKeyProvider}. */
export interface KmsKeyProviderOptions {
  /**
   * Default KMS key id / ARN / alias used when `keyId` is omitted (e.g. the
   * `KMS_KEY_ID` env value, sourced from config/secrets). Required because KMS
   * `GenerateDataKey` needs a CMK to wrap under.
   */
  readonly defaultKeyId: string;
  /** AWS region. Falls back to the SDK default credential/region chain. */
  readonly region?: string;
  /**
   * Pre-built KMS client (advanced / testing). When provided, `region` is
   * ignored and the adapter does not own the client lifecycle.
   */
  readonly client?: KmsClientLike;
}

/**
 * Lazily import `@aws-sdk/client-kms`. Kept dynamic so environments using only
 * the local adapter (offline dev/test) need not have the SDK installed.
 */
async function loadKmsSdk(): Promise<{
  KMSClient: new (config: { region?: string }) => KmsClientLike;
  GenerateDataKeyCommand: new (input: {
    KeyId: string;
    KeySpec: "AES_256";
  }) => unknown;
  DecryptCommand: new (input: {
    CiphertextBlob: Uint8Array;
    KeyId?: string;
  }) => unknown;
}> {
  try {
    return (await import("@aws-sdk/client-kms")) as never;
  } catch (cause) {
    throw asKmsUnavailable("module load (@aws-sdk/client-kms not installed)", cause);
  }
}

export class KmsKeyProvider implements KeyProvider {
  private readonly defaultKeyId: string;
  private readonly region?: string;
  private clientPromise?: Promise<KmsClientLike>;
  private sdkPromise?: ReturnType<typeof loadKmsSdk>;
  private readonly providedClient?: KmsClientLike;

  constructor(options: KmsKeyProviderOptions) {
    if (!options.defaultKeyId || options.defaultKeyId.trim().length === 0) {
      throw asKmsUnavailable("configuration", new Error("defaultKeyId is required"));
    }
    this.defaultKeyId = options.defaultKeyId;
    this.region = options.region;
    this.providedClient = options.client;
  }

  async generateDataKey(keyId?: string): Promise<DataKey> {
    const sdk = await this.sdk();
    const client = await this.client();
    const KeyId = keyId ?? this.defaultKeyId;

    try {
      const response = (await client.send(
        new sdk.GenerateDataKeyCommand({ KeyId, KeySpec: "AES_256" }),
      )) as { Plaintext?: Uint8Array; CiphertextBlob?: Uint8Array };

      if (!response.Plaintext || !response.CiphertextBlob) {
        throw new Error("KMS GenerateDataKey returned an incomplete response");
      }
      return {
        plaintext: new Uint8Array(response.Plaintext),
        encrypted: new Uint8Array(response.CiphertextBlob),
      };
    } catch (cause) {
      throw asKmsUnavailable("GenerateDataKey", cause);
    }
  }

  async decryptDataKey(encrypted: Uint8Array, keyId?: string): Promise<Uint8Array> {
    const sdk = await this.sdk();
    const client = await this.client();

    try {
      const response = (await client.send(
        new sdk.DecryptCommand({
          CiphertextBlob: encrypted,
          KeyId: keyId ?? this.defaultKeyId,
        }),
      )) as { Plaintext?: Uint8Array };

      if (!response.Plaintext) {
        throw new Error("KMS Decrypt returned no plaintext");
      }
      return new Uint8Array(response.Plaintext);
    } catch (cause) {
      throw asKmsUnavailable("Decrypt", cause);
    }
  }

  private sdk(): ReturnType<typeof loadKmsSdk> {
    this.sdkPromise ??= loadKmsSdk();
    return this.sdkPromise;
  }

  private async client(): Promise<KmsClientLike> {
    if (this.providedClient) {
      return this.providedClient;
    }
    this.clientPromise ??= this.sdk().then(
      (sdk) => new sdk.KMSClient(this.region ? { region: this.region } : {}),
    );
    return this.clientPromise;
  }
}
