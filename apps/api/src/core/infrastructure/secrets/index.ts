/**
 * Secrets infrastructure adapters (core/infrastructure/secrets).
 *
 * Outbound adapters implementing the SecretsProvider contract.
 */
export {
  SecretsManagerProvider,
  type SecretsManagerProviderOptions,
} from "./secrets-manager.provider";
export { FakeSecretsProvider } from "./fake-secrets.provider";
export {
  SecretsError,
  SecretNotFoundError,
  SecretsProviderUnavailableError,
} from "./secrets.errors";
