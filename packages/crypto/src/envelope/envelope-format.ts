/**
 * Binary envelope format for {@link EnvelopeCryptoService}.
 *
 * A self-describing byte layout that bundles the wrapped data key with the
 * AES-256-GCM ciphertext so a single opaque `Uint8Array` can be stored /
 * transmitted and later decrypted without out-of-band metadata.
 *
 * Layout (all length fields big-endian):
 * ```
 *   magic    : 4 bytes  "ECRv" (0x45 0x43 0x52 0x76)
 *   version  : 1 byte   0x01
 *   edkLen   : 2 bytes  wrapped-data-key length (uint16)
 *   edk      : edkLen   wrapped data key
 *   iv       : 12 bytes GCM nonce
 *   authTag  : 16 bytes GCM authentication tag
 *   ciphertext: rest    AES-256-GCM ciphertext
 * ```
 */
import { GCM_IV_BYTES, GCM_TAG_BYTES, type AesGcmCiphertext } from "../primitives";
import { MalformedEnvelopeError } from "../errors";

/** Magic marker — ASCII "ECRv" (election crypto envelope). */
export const ENVELOPE_MAGIC = Uint8Array.from([0x45, 0x43, 0x52, 0x76]);
/** Current envelope format version. */
export const ENVELOPE_VERSION = 0x01;

const MAGIC_LEN = ENVELOPE_MAGIC.length;
const VERSION_LEN = 1;
const EDK_LEN_FIELD = 2;
const HEADER_MIN =
  MAGIC_LEN + VERSION_LEN + EDK_LEN_FIELD + GCM_IV_BYTES + GCM_TAG_BYTES;

/** The decoded parts of an envelope. */
export interface EnvelopeParts extends AesGcmCiphertext {
  /** The KEK-wrapped data key. */
  readonly encryptedDataKey: Uint8Array;
}

/** Serializes a wrapped data key + GCM ciphertext into a single envelope. */
export function serializeEnvelope(
  encryptedDataKey: Uint8Array,
  parts: AesGcmCiphertext,
): Uint8Array {
  if (encryptedDataKey.length > 0xffff) {
    throw new MalformedEnvelopeError(
      `Wrapped data key too large: ${encryptedDataKey.length} bytes (max 65535)`,
    );
  }

  const total = HEADER_MIN + encryptedDataKey.length + parts.ciphertext.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let offset = 0;

  out.set(ENVELOPE_MAGIC, offset);
  offset += MAGIC_LEN;
  out[offset] = ENVELOPE_VERSION;
  offset += VERSION_LEN;
  view.setUint16(offset, encryptedDataKey.length, false);
  offset += EDK_LEN_FIELD;
  out.set(encryptedDataKey, offset);
  offset += encryptedDataKey.length;
  out.set(parts.iv, offset);
  offset += GCM_IV_BYTES;
  out.set(parts.authTag, offset);
  offset += GCM_TAG_BYTES;
  out.set(parts.ciphertext, offset);

  return out;
}

/** Parses an envelope back into its parts; throws on any structural defect. */
export function parseEnvelope(envelope: Uint8Array): EnvelopeParts {
  if (envelope.length < HEADER_MIN) {
    throw new MalformedEnvelopeError(
      `Envelope too short: ${envelope.length} bytes (min ${HEADER_MIN})`,
    );
  }

  let offset = 0;
  for (let i = 0; i < MAGIC_LEN; i += 1) {
    if (envelope[offset + i] !== ENVELOPE_MAGIC[i]) {
      throw new MalformedEnvelopeError("Envelope magic mismatch");
    }
  }
  offset += MAGIC_LEN;

  const version = envelope[offset];
  offset += VERSION_LEN;
  if (version !== ENVELOPE_VERSION) {
    throw new MalformedEnvelopeError(`Unsupported envelope version: ${version}`);
  }

  const view = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength);
  const edkLen = view.getUint16(offset, false);
  offset += EDK_LEN_FIELD;

  if (envelope.length < HEADER_MIN + edkLen) {
    throw new MalformedEnvelopeError("Envelope truncated: declared data key exceeds payload");
  }

  const encryptedDataKey = envelope.slice(offset, offset + edkLen);
  offset += edkLen;
  const iv = envelope.slice(offset, offset + GCM_IV_BYTES);
  offset += GCM_IV_BYTES;
  const authTag = envelope.slice(offset, offset + GCM_TAG_BYTES);
  offset += GCM_TAG_BYTES;
  const ciphertext = envelope.slice(offset);

  return { encryptedDataKey, iv, authTag, ciphertext };
}
