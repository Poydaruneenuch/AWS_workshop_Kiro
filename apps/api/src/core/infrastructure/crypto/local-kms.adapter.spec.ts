import { describe, expect, it } from "vitest";
import { EnvelopeCryptoService } from "@election/crypto";

import { LocalKmsAdapter } from "./local-kms.adapter";

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

// Offline, deterministic — exercises the dev/test KMS stand-in with no AWS.
describe("LocalKmsAdapter (offline KMS stand-in)", () => {
  it("backs an EnvelopeCryptoService encrypt → decrypt round-trip", async () => {
    const svc = new EnvelopeCryptoService(new LocalKmsAdapter());
    const plaintext = utf8("encryption-at-rest scaffolding");
    const ciphertext = await svc.encrypt(plaintext);
    expect(await svc.decrypt(ciphertext)).toEqual(plaintext);
  });

  it("generates + unwraps data keys (envelope contract)", async () => {
    const adapter = new LocalKmsAdapter();
    const { plaintext, encrypted } = await adapter.generateDataKey();
    expect(await adapter.decryptDataKey(encrypted)).toEqual(plaintext);
  });

  it("is deterministic across instances sharing a seed", async () => {
    const a = new EnvelopeCryptoService(new LocalKmsAdapter({ seed: "kms-seed" }));
    const b = new EnvelopeCryptoService(new LocalKmsAdapter({ seed: "kms-seed" }));
    const ciphertext = await a.encrypt(utf8("portable"));
    expect(await b.decrypt(ciphertext)).toEqual(utf8("portable"));
  });

  it("provides a stable MAC key for sign/verify", async () => {
    const svc = new EnvelopeCryptoService(new LocalKmsAdapter({ seed: "mac" }));
    const payload = utf8("sign-me");
    const signature = await svc.sign(payload);
    expect(await svc.verify(payload, signature)).toBe(true);
  });
});
