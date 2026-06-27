import { beforeAll, describe, expect, it } from "vitest";

import { DependencyUnavailableError } from "../../domain/app-error";
import { KmsKeyProvider } from "./kms-key-provider";

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/** True when the AWS KMS SDK is installed in this environment. */
let sdkAvailable = false;
beforeAll(async () => {
  try {
    await import("@aws-sdk/client-kms");
    sdkAvailable = true;
  } catch {
    sdkAvailable = false;
  }
});

describe("KmsKeyProvider (scaffolding)", () => {
  it("requires a defaultKeyId", () => {
    expect(() => new KmsKeyProvider({ defaultKeyId: "" })).toThrow(
      DependencyUnavailableError,
    );
  });

  it("maps a missing/failed KMS SDK to DependencyUnavailableError", async () => {
    // When the AWS SDK is not installed (offline dev/test), every operation
    // surfaces as a domain DependencyUnavailableError rather than crashing.
    if (sdkAvailable) {
      return; // covered by the guarded integration test below instead
    }
    const provider = new KmsKeyProvider({ defaultKeyId: "alias/election" });
    await expect(provider.generateDataKey()).rejects.toBeInstanceOf(
      DependencyUnavailableError,
    );
    await expect(
      provider.decryptDataKey(new Uint8Array([1, 2, 3])),
    ).rejects.toBeInstanceOf(DependencyUnavailableError);
  });
});

/**
 * Integration-style test against real AWS KMS. Skipped unless explicitly
 * enabled with RUN_KMS_INTEGRATION=1 and a KMS_KEY_ID is provided, so the suite
 * runs offline by default (testing-strategy.md — guarded integration).
 */
const runKmsIntegration =
  process.env.RUN_KMS_INTEGRATION === "1" && Boolean(process.env.KMS_KEY_ID);

describe.skipIf(!runKmsIntegration)("KmsKeyProvider — AWS integration", () => {
  it("generates and decrypts a data key against KMS", async () => {
    const provider = new KmsKeyProvider({
      defaultKeyId: process.env.KMS_KEY_ID as string,
      region: process.env.AWS_REGION,
    });
    const { plaintext, encrypted } = await provider.generateDataKey();
    expect(plaintext.length).toBe(32);
    const unwrapped = await provider.decryptDataKey(encrypted);
    expect(unwrapped).toEqual(plaintext);
  });

  it("round-trips ciphertext through an envelope service", async () => {
    const { EnvelopeCryptoService } = await import("@election/crypto");
    const provider = new KmsKeyProvider({
      defaultKeyId: process.env.KMS_KEY_ID as string,
      region: process.env.AWS_REGION,
    });
    const svc = new EnvelopeCryptoService(provider);
    const plaintext = utf8("kms-integration-payload");
    expect(await svc.decrypt(await svc.encrypt(plaintext))).toEqual(plaintext);
  });
});
