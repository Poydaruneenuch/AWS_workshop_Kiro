/**
 * FakeSecretsProvider — in-memory {@link SecretsProvider} for tests.
 *
 * No IO. Seed it with safe placeholder values; never use real secrets.
 */
import type { SecretsProvider } from "@election/config";

import {
  SecretNotFoundError,
  SecretsProviderUnavailableError,
} from "./secrets.errors";

export class FakeSecretsProvider implements SecretsProvider {
  private readonly store: Map<string, string>;

  constructor(initial: Record<string, string> = {}) {
    this.store = new Map(Object.entries(initial));
  }

  /** Seed or overwrite a secret value. Returns `this` for chaining. */
  set(name: string, value: string): this {
    this.store.set(name, value);
    return this;
  }

  /** Store a JSON-serializable value as a secret. Returns `this` for chaining. */
  setJson(name: string, value: unknown): this {
    this.store.set(name, JSON.stringify(value));
    return this;
  }

  /** Remove a secret. Returns `true` when a value was deleted. */
  delete(name: string): boolean {
    return this.store.delete(name);
  }

  /** Remove all stored secrets. */
  clear(): void {
    this.store.clear();
  }

  async getSecret(name: string): Promise<string> {
    const value = this.store.get(name);
    if (value === undefined) {
      throw new SecretNotFoundError(name);
    }
    return value;
  }

  async tryGetSecret(name: string): Promise<string | undefined> {
    return this.store.get(name);
  }

  async getSecretJson<T = Record<string, unknown>>(name: string): Promise<T> {
    const raw = await this.getSecret(name);
    try {
      return JSON.parse(raw) as T;
    } catch (cause) {
      throw new SecretsProviderUnavailableError(
        `Secret is not valid JSON: ${name}`,
        name,
        cause,
      );
    }
  }
}
