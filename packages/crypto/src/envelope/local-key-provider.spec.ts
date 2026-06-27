import { describe, expect, it } from "vitest";

import { MalformedEnvelopeError } from "../errors";
import { AES_256_KEY_BYTES } from "../primitives";
import {
  DEFAULT_LOCAL_KEY_ID,
  DEFAULT_LOCAL_SEED,
  LocalKeyProvider,
} from "./local-key-provider";

describe("LocalKeyProvider", () => {
  it("generates a 256-bit plaintext data key + wrapped form", async () => {
    const provider = new LocalKeyProvider();
    const { plaintext, encrypted } = await provider.generateDataKey();
    expect(plaintext).toHaveLength(AES_256_KEY_BYTES);
    expect(encrypted.length).toBeGreaterThan(0);
  });

  it("unwraps a generated data key (round-trip)", async () => {
    const provider = new LocalKeyProvider();
    const { plaintext, encrypted } = await provider.generateDataKey();
    const unwrapped = await provider.decryptDataKey(encrypted);
    expect(unwrapped).toEqual(plaintext);
  });

  it("derives different KEKs per keyId (cross-key unwrap fails)", async () => {
    const provider = new LocalKeyProvider();
    const { encrypted } = await provider.generateDataKey("key-A");
    await expect(provider.decryptDataKey(encrypted, "key-B")).rejects.toThrow();
  });

  it("derives a deterministic, key-scoped MAC key", async () => {
    const a = new LocalKeyProvider({ seed: "s" });
    const b = new LocalKeyProvider({ seed: "s" });
    expect(await a.getMacKey()).toEqual(await b.getMacKey());
    expect(await a.getMacKey("k1")).not.toEqual(await a.getMacKey("k2"));
    expect(await a.getMacKey()).toHaveLength(AES_256_KEY_BYTES);
  });

  it("accepts a Uint8Array seed and a custom default key id", async () => {
    const provider = new LocalKeyProvider({
      seed: new TextEncoder().encode("bytes-seed"),
      defaultKeyId: "custom",
    });
    const { plaintext, encrypted } = await provider.generateDataKey();
    expect(await provider.decryptDataKey(encrypted)).toEqual(plaintext);
  });

  it("rejects a wrapped key that is too short", async () => {
    const provider = new LocalKeyProvider();
    await expect(
      provider.decryptDataKey(new Uint8Array(4)),
    ).rejects.toBeInstanceOf(MalformedEnvelopeError);
  });

  it("exposes non-secret defaults", () => {
    expect(DEFAULT_LOCAL_KEY_ID).toBe("local-dev");
    expect(DEFAULT_LOCAL_SEED).toContain("placeholder");
  });
});
