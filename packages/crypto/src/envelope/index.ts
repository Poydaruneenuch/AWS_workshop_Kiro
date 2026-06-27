/**
 * Envelope encryption — `CryptoService` implementation, key-provider contracts,
 * the local (offline) provider, and the binary envelope format.
 */
export {
  type DataKey,
  type KeyProvider,
  type MacKeyProvider,
  isMacKeyProvider,
} from "./key-provider";
export {
  EnvelopeCryptoService,
  type EnvelopeCryptoServiceOptions,
} from "./envelope-crypto-service";
export {
  LocalKeyProvider,
  type LocalKeyProviderOptions,
  DEFAULT_LOCAL_SEED,
  DEFAULT_LOCAL_KEY_ID,
} from "./local-key-provider";
export {
  ENVELOPE_MAGIC,
  ENVELOPE_VERSION,
  serializeEnvelope,
  parseEnvelope,
  type EnvelopeParts,
} from "./envelope-format";
