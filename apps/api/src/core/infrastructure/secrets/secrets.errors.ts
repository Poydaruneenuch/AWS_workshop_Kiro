/**
 * Local error types for the secrets infrastructure adapter.
 *
 * The canonical `AppError` hierarchy (incl. `DependencyUnavailableError`) lives
 * in `core/domain` and is authored in a separate phase. To avoid coupling
 * during parallel work, the adapter defines its own errors here; they can be
 * reconciled with / extended from the domain hierarchy later.
 */

/** Base error for the secrets adapter. */
export class SecretsError extends Error {
  /** Optional underlying cause (e.g. an AWS SDK error). */
  public override readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "SecretsError";
    this.cause = cause;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Thrown when a requested secret does not exist. */
export class SecretNotFoundError extends SecretsError {
  public readonly secretName: string;

  constructor(secretName: string, cause?: unknown) {
    super(`Secret not found: ${secretName}`, cause);
    this.name = "SecretNotFoundError";
    this.secretName = secretName;
  }
}

/**
 * Thrown when the secrets backend is unreachable / errors, or returns a value
 * that cannot be interpreted (e.g. empty payload, invalid JSON).
 */
export class SecretsProviderUnavailableError extends SecretsError {
  public readonly secretName?: string;

  constructor(message: string, secretName?: string, cause?: unknown) {
    super(message, cause);
    this.name = "SecretsProviderUnavailableError";
    this.secretName = secretName;
  }
}
