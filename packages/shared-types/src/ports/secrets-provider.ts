/**
 * SecretsProvider port — secret retrieval (implemented by an AWS Secrets
 * Manager / Parameter Store adapter, tasks 3.2 / 9.x; D3-14).
 *
 * Pure TypeScript — no framework / IO imports. Adapters throw
 * `DependencyUnavailableError` when the secret store is unreachable.
 */

/** Read-only access to named secrets. */
export interface SecretsProvider {
  /** Resolves the secret for `key`; rejects if the key is absent. */
  get(key: string): Promise<string>;
  /** Resolves the secret for `key`, or `undefined` if it does not exist. */
  getOptional(key: string): Promise<string | undefined>;
}
