/**
 * SecretsProvider contract (local, dependency-light).
 *
 * The canonical `SecretsProvider` port lives in the application layer
 * (`apps/api/src/core/application`) and is authored in a separate phase. To
 * avoid coupling during parallel work, this package declares the minimal
 * contract that the infrastructure adapter implements. It can be reconciled
 * with / re-exported from the core port once that exists.
 *
 * This is a type-only declaration — it adds no runtime dependency, so
 * `@election/config` stays safe to import from anywhere.
 */
export interface SecretsProvider {
  /**
   * Retrieve the raw string value of a secret by name/id.
   *
   * @param name - the secret id (Secrets Manager) or parameter name (SSM).
   * @returns the secret value as a string.
   * @throws when the secret does not exist or the backing store is unavailable.
   */
  getSecret(name: string): Promise<string>;

  /**
   * Retrieve a secret and parse it as JSON.
   *
   * @param name - the secret id / parameter name.
   * @returns the parsed object typed as `T`.
   * @throws when the secret is missing, unavailable, or not valid JSON.
   */
  getSecretJson<T = Record<string, unknown>>(name: string): Promise<T>;

  /**
   * Retrieve a secret without throwing when it is absent.
   *
   * @param name - the secret id / parameter name.
   * @returns the secret value, or `undefined` when it does not exist.
   */
  tryGetSecret(name: string): Promise<string | undefined>;
}
