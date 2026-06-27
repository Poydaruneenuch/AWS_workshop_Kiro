import { describe, expect, it } from "vitest";

import { CiphertextIntegrityError, CryptoConfigurationError } from "../errors";
import { createLocalCryptoService } from "../factory";
import { EnvelopeCryptoService } from "./envelope-crypto-service";
import type { DataKey, KeyProvider } from "./key-provider";
import { LocalKeyProvider } from "./local-key-provider";

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/** A KeyProvider with NO MAC capability — exercises the sign/verify guard. */
class NoMacKeyProvider implements KeyProvider {
  private readonly inner = new LocalKeyProvider();
  generateDataKey(keyId?: string): Promise<DataKey> {
    return this.inner.generateDataKey(keyId);
  }
  decryptDataKey(encrypted: Uint8Array, keyId?: string): Promise<Uint8Array> {
    return this.inner.decryptDataKey(encrypted, keyId);
  }
}

describe("EnvelopeCryptoService (CryptoService port)", () => {
  it("encrypt → decrypt round-trips via the local KEK provider", async () => {
    const svc = new EnvelopeCryptoService(new LocalKeyProvider());
    const plaintext = utf8("at-rest payload — foundation scaffolding");

    const ciphertext = await svc.encrypt(plaintext);
    expect(Buffer.from(ciphertext)).not.toEqual(Buffer.from(plaintext));

    const decrypted = await svc.decrypt(ciphertext);
    expect(decrypted).toEqual(plaintext);
  });

  it("produces distinct ciphertexts for identical plaintext (fresh data key)", async () => {
    const svc = new EnvelopeCryptoService(new LocalKeyProvider());
    const plaintext = utf8("repeat");
    const a = await svc.encrypt(plaintext);
    const b = await svc.encrypt(plaintext);
    expect(Buffer.from(a)).not.toEqual(Buffer.from(b));
    expect(await svc.decrypt(a)).toEqual(plaintext);
    expect(await svc.decrypt(b)).toEqual(plaintext);
  });

  it("supports per-keyId KEKs", async () => {
    const svc = new EnvelopeCryptoService(new LocalKeyProvider());
    const plaintext = utf8("scoped");
    const ciphertext = await svc.encrypt(plaintext, "key-A");
    expect(await svc.decrypt(ciphertext, "key-A")).toEqual(plaintext);
  });

  it("rejects a tampered envelope (auth tag protects the payload)", async () => {
    const svc = new EnvelopeCryptoService(new LocalKeyProvider());
    const ciphertext = await svc.encrypt(utf8("authentic"));
    ciphertext[ciphertext.length - 1] ^= 0x01;
    await expect(svc.decrypt(ciphertext)).rejects.toBeInstanceOf(
      CiphertextIntegrityError,
    );
  });

  it("is deterministic across instances sharing a seed (offline reproducibility)", async () => {
    const a = new EnvelopeCryptoService(new LocalKeyProvider({ seed: "shared-seed" }));
    const b = new EnvelopeCryptoService(new LocalKeyProvider({ seed: "shared-seed" }));
    const ciphertext = await a.encrypt(utf8("portable"));
    // A different instance with the same seed can unwrap the data key + decrypt.
    expect(await b.decrypt(ciphertext)).toEqual(utf8("portable"));
  });

  it("cannot decrypt under a provider with a different seed", async () => {
    const a = new EnvelopeCryptoService(new LocalKeyProvider({ seed: "seed-1" }));
    const b = new EnvelopeCryptoService(new LocalKeyProvider({ seed: "seed-2" }));
    const ciphertext = await a.encrypt(utf8("isolated"));
    await expect(b.decrypt(ciphertext)).rejects.toBeInstanceOf(
      CiphertextIntegrityError,
    );
  });

  describe("sign / verify (HMAC-SHA-256)", () => {
    it("verifies a valid signature", async () => {
      const svc = new EnvelopeCryptoService(new LocalKeyProvider());
      const payload = utf8("payload-to-sign");
      const signature = await svc.sign(payload);
      expect(await svc.verify(payload, signature)).toBe(true);
    });

    it("rejects a signature over different content", async () => {
      const svc = new EnvelopeCryptoService(new LocalKeyProvider());
      const signature = await svc.sign(utf8("original"));
      expect(await svc.verify(utf8("modified"), signature)).toBe(false);
    });

    it("throws when the provider has no MAC capability", async () => {
      const svc = new EnvelopeCryptoService(new NoMacKeyProvider());
      await expect(svc.sign(utf8("x"))).rejects.toBeInstanceOf(
        CryptoConfigurationError,
      );
      await expect(svc.verify(utf8("x"), utf8("y"))).rejects.toBeInstanceOf(
        CryptoConfigurationError,
      );
    });

    it("uses an explicit macKeyProvider when supplied", async () => {
      const macProvider = new LocalKeyProvider({ seed: "mac-seed" });
      const svc = new EnvelopeCryptoService(new NoMacKeyProvider(), {
        macKeyProvider: macProvider,
      });
      const payload = utf8("p");
      const signature = await svc.sign(payload);
      expect(await svc.verify(payload, signature)).toBe(true);
    });
  });

  it("createLocalCryptoService yields a working offline service", async () => {
    const svc = createLocalCryptoService({ seed: "factory-seed" });
    const plaintext = utf8("via-factory");
    expect(await svc.decrypt(await svc.encrypt(plaintext))).toEqual(plaintext);
  });
});
