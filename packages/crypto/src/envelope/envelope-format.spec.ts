import { describe, expect, it } from "vitest";

import { MalformedEnvelopeError } from "../errors";
import {
  aesGcmEncrypt,
  generateAes256Key,
  type AesGcmCiphertext,
} from "../primitives";
import {
  ENVELOPE_MAGIC,
  ENVELOPE_VERSION,
  parseEnvelope,
  serializeEnvelope,
} from "./envelope-format";

const sampleParts = (): { edk: Uint8Array; parts: AesGcmCiphertext } => {
  const edk = Uint8Array.from([1, 2, 3, 4, 5]);
  const parts = aesGcmEncrypt(generateAes256Key(), new TextEncoder().encode("hi"));
  return { edk, parts };
};

describe("envelope serialize / parse", () => {
  it("round-trips a wrapped data key + ciphertext", () => {
    const { edk, parts } = sampleParts();

    const envelope = serializeEnvelope(edk, parts);
    const decoded = parseEnvelope(envelope);

    expect(decoded.encryptedDataKey).toEqual(edk);
    expect(decoded.iv).toEqual(parts.iv);
    expect(decoded.authTag).toEqual(parts.authTag);
    expect(decoded.ciphertext).toEqual(parts.ciphertext);
  });

  it("starts with the magic marker + version", () => {
    const { edk, parts } = sampleParts();
    const envelope = serializeEnvelope(edk, parts);
    expect(envelope.slice(0, ENVELOPE_MAGIC.length)).toEqual(ENVELOPE_MAGIC);
    expect(envelope[ENVELOPE_MAGIC.length]).toBe(ENVELOPE_VERSION);
  });

  it("rejects a wrapped data key larger than the length field", () => {
    const tooBig = new Uint8Array(0x10000);
    const { parts } = sampleParts();
    expect(() => serializeEnvelope(tooBig, parts)).toThrow(MalformedEnvelopeError);
  });

  it("rejects an envelope that is too short", () => {
    expect(() => parseEnvelope(new Uint8Array(4))).toThrow(MalformedEnvelopeError);
  });

  it("rejects a bad magic marker", () => {
    const { edk, parts } = sampleParts();
    const envelope = serializeEnvelope(edk, parts);
    envelope[0] ^= 0xff;
    expect(() => parseEnvelope(envelope)).toThrow(MalformedEnvelopeError);
  });

  it("rejects an unsupported version", () => {
    const { edk, parts } = sampleParts();
    const envelope = serializeEnvelope(edk, parts);
    envelope[ENVELOPE_MAGIC.length] = 0x02;
    expect(() => parseEnvelope(envelope)).toThrow(MalformedEnvelopeError);
  });

  it("rejects a truncated envelope whose declared data key exceeds payload", () => {
    const { edk, parts } = sampleParts();
    const envelope = serializeEnvelope(edk, parts);
    // Inflate the declared edk length (bytes 5..6, big-endian) beyond the buffer.
    envelope[ENVELOPE_MAGIC.length + 1] = 0xff;
    envelope[ENVELOPE_MAGIC.length + 2] = 0xff;
    expect(() => parseEnvelope(envelope)).toThrow(MalformedEnvelopeError);
  });
});
