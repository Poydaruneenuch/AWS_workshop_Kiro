/**
 * Crypto infrastructure adapters (core/infrastructure/crypto).
 *
 * Outbound adapters wiring the `CryptoService` port to a KEK provider — AWS KMS
 * in real environments, or a deterministic offline stand-in for dev/test.
 */
export { CryptoModule, type CryptoModuleOptions } from "./crypto.module";
export { CRYPTO_SERVICE, KEY_PROVIDER } from "./crypto.tokens";
export {
  KmsKeyProvider,
  type KmsKeyProviderOptions,
  type KmsClientLike,
} from "./kms-key-provider";
export { LocalKmsAdapter, type LocalKmsAdapterOptions } from "./local-kms.adapter";
export { asKmsUnavailable } from "./crypto.errors";
