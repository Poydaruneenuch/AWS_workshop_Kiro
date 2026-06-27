/**
 * SecretsManagerProvider — AWS Secrets Manager adapter (infrastructure layer).
 *
 * Implements the {@link SecretsProvider} contract by retrieving secrets from
 * AWS Secrets Manager. This is an outbound adapter; IO is allowed here (the
 * domain/application layers stay pure and depend only on the port).
 *
 * Secret values are never logged. On backend failure the adapter raises
 * {@link SecretsProviderUnavailableError}; on a missing secret it raises
 * {@link SecretNotFoundError} (cf. components.md — Crypto & Secrets:
 * "throw DependencyUnavailableError when KMS/Secrets is not ready").
 */
import {
  GetSecretValueCommand,
  ResourceNotFoundException,
  SecretsManagerClient,
  type SecretsManagerClientConfig,
} from "@aws-sdk/client-secrets-manager";
import type { SecretsProvider } from "@election/config";

import {
  SecretNotFoundError,
  SecretsProviderUnavailableError,
} from "./secrets.errors";

/** Construction options for {@link SecretsManagerProvider}. */
export interface SecretsManagerProviderOptions {
  /** AWS region. Falls back to the SDK default credential/region chain. */
  region?: string;
  /**
   * Pre-configured client. Primarily for testing / advanced configuration.
   * When provided, `region` is ignored.
   */
  client?: SecretsManagerClient;
  /** Extra client config merged when constructing a client internally. */
  clientConfig?: SecretsManagerClientConfig;
}

export class SecretsManagerProvider implements SecretsProvider {
  private readonly client: SecretsManagerClient;

  constructor(options: SecretsManagerProviderOptions = {}) {
    if (options.client) {
      this.client = options.client;
    } else {
      const config: SecretsManagerClientConfig = { ...options.clientConfig };
      if (options.region) {
        config.region = options.region;
      }
      this.client = new SecretsManagerClient(config);
    }
  }

  async getSecret(name: string): Promise<string> {
    const value = await this.fetch(name);
    if (value === undefined) {
      throw new SecretNotFoundError(name);
    }
    return value;
  }

  async tryGetSecret(name: string): Promise<string | undefined> {
    return this.fetch(name);
  }

  async getSecretJson<T = Record<string, unknown>>(name: string): Promise<T> {
    const raw = await this.getSecret(name);
    try {
      return JSON.parse(raw) as T;
    } catch (cause) {
      // Do not include the raw value in the message — it may be sensitive.
      throw new SecretsProviderUnavailableError(
        `Secret is not valid JSON: ${name}`,
        name,
        cause,
      );
    }
  }

  /** Retrieve a secret value, returning `undefined` when it does not exist. */
  private async fetch(name: string): Promise<string | undefined> {
    if (!name || name.trim().length === 0) {
      throw new SecretsProviderUnavailableError(
        "Secret name must be a non-empty string",
      );
    }

    try {
      const response = await this.client.send(
        new GetSecretValueCommand({ SecretId: name }),
      );

      if (typeof response.SecretString === "string") {
        return response.SecretString;
      }

      if (response.SecretBinary) {
        return Buffer.from(response.SecretBinary).toString("utf-8");
      }

      // Secret exists but has no value payload.
      throw new SecretsProviderUnavailableError(
        `Secret has no value: ${name}`,
        name,
      );
    } catch (error) {
      if (error instanceof ResourceNotFoundException) {
        return undefined;
      }
      if (error instanceof SecretsProviderUnavailableError) {
        throw error;
      }
      throw new SecretsProviderUnavailableError(
        `Failed to retrieve secret: ${name}`,
        name,
        error,
      );
    }
  }
}
