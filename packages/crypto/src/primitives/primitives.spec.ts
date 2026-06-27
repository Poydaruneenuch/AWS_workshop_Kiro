import { describe, expect, it } from "vitest";

import { CiphertextIntegrityError, CryptoArgumentError } from "../errors";
import {
  AES_256_KEY_BYTES,
  GCM_IV_BYTES,
  GCM_TAG_BYTES,
  aesGcmDecrypt,
  aesGcmEncrypt,
  constantTimeEqual,
  generateAes256Key,
  hkdfSha256,
  hmacSha256,
  sha256,
  sha256Hex,
} from "./index";

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

describe("AES-256-GCM (authenticated symmetric encryption)", () => {
  it("round-trips plaintext (encrypt → decrypt)", () => {
    const key = generateAes256Key();
    const plaintext = utf8("vote-payload-scaffolding-001");

    const parts = aesGcmEncrypt(key, plaintext);
    expect(parts.iv).toHaveLength(GCM_IV_BYTES);
    expect(parts.authTag).toHaveLength(GCM_TAG_BYTES);

    const decrypted = aesGcmDecrypt(key, parts);
    expect(decrypted).toEqual(plaintext);
  });

  it("round-trips with additional authenticated data (AAD)", () => {
    const key = generateAes256Key();
    const plaintext = utf8("payload");
    const aad = utf8("context-header");

    const parts = aesGcmEncrypt(key, plaintext, aad);
    expect(aesGcmDecrypt(key, parts, aad)).toEqual(plaintext);
  });

  it("uses a fresh random IV per encryption (no nonce reuse)", () => {
    const key = generateAes256Key();
    const plaintext = utf8("same-input");

    const a = aesGcmEncrypt(key, plaintext);
    const b = aesGcmEncrypt(key, plaintext);
    expect(Buffer.from(a.iv)).not.toEqual(Buffer.from(b.iv));
    expect(Buffer.from(a.ciphertext)).not.toEqual(Buffer.from(b.ciphertext));
  });

  it("detects tampering with the ciphertext (GCM auth tag)", () => {
    const key = generateAes256Key();
    const parts = aesGcmEncrypt(key, utf8("authentic"));

    const tampered = Uint8Array.from(parts.ciphertext);
    tampered[0] ^= 0x01;

    expect(() =>
      aesGcmDecrypt(key, { ...parts, ciphertext: tampered }),
    ).toThrow(CiphertextIntegrityError);
  });

  it("detects tampering with the auth tag", () => {
    const key = generateAes256Key();
    const parts = aesGcmEncrypt(key, utf8("authentic"));

    const tag = Uint8Array.from(parts.authTag);
    tag[0] ^= 0xff;

    expect(() => aesGcmDecrypt(key, { ...parts, authTag: tag })).toThrow(
      CiphertextIntegrityError,
    );
  });

  it("fails to decrypt under the wrong key", () => {
    const parts = aesGcmEncrypt(generateAes256Key(), utf8("secret"));
    expect(() => aesGcmDecrypt(generateAes256Key(), parts)).toThrow(
      CiphertextIntegrityError,
    );
  });

  it("rejects keys of the wrong length", () => {
    const shortKey = new Uint8Array(AES_256_KEY_BYTES - 1);
    expect(() => aesGcmEncrypt(shortKey, utf8("x"))).toThrow(CryptoArgumentError);
  });

  it("rejects malformed IV / auth-tag lengths on decrypt", () => {
    const key = generateAes256Key();
    const parts = aesGcmEncrypt(key, utf8("x"));

    expect(() =>
      aesGcmDecrypt(key, { ...parts, iv: new Uint8Array(GCM_IV_BYTES - 1) }),
    ).toThrow(CryptoArgumentError);
    expect(() =>
      aesGcmDecrypt(key, { ...parts, authTag: new Uint8Array(GCM_TAG_BYTES + 1) }),
    ).toThrow(CryptoArgumentError);
  });
});

describe("SHA-256 / HMAC-SHA-256", () => {
  it("sha256 is deterministic for the same input", () => {
    const data = utf8("audit-entry");
    expect(sha256(data)).toEqual(sha256(data));
  });

  it("sha256 differs for different inputs", () => {
    expect(sha256(utf8("a"))).not.toEqual(sha256(utf8("b")));
  });

  it("sha256Hex produces a stable 64-char lowercase hex digest", () => {
    const hex = sha256Hex(utf8("abc"));
    expect(hex).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("hmacSha256 is deterministic and key-sensitive", () => {
    const key = utf8("mac-key-0000000000000000000000000");
    const msg = utf8("message");
    expect(hmacSha256(key, msg)).toEqual(hmacSha256(key, msg));
    expect(hmacSha256(utf8("other-key"), msg)).not.toEqual(
      hmacSha256(key, msg),
    );
  });

  it("constantTimeEqual compares byte arrays", () => {
    expect(constantTimeEqual(utf8("abc"), utf8("abc"))).toBe(true);
    expect(constantTimeEqual(utf8("abc"), utf8("abd"))).toBe(false);
    expect(constantTimeEqual(utf8("abc"), utf8("ab"))).toBe(false);
  });

  it("hkdfSha256 is deterministic and binds salt/info", () => {
    const ikm = utf8("seed");
    const salt = utf8("salt");
    const a = hkdfSha256(ikm, salt, utf8("info-1"), 32);
    const b = hkdfSha256(ikm, salt, utf8("info-1"), 32);
    const c = hkdfSha256(ikm, salt, utf8("info-2"), 32);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a).toHaveLength(32);
  });
});
