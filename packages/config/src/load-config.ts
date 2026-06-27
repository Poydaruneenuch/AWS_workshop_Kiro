/**
 * Configuration loader.
 *
 * `loadConfig()` parses the process environment against {@link envSchema},
 * fails fast with a clear error that lists every missing/invalid key, and
 * returns a deeply-frozen, strongly-typed config object so callers cannot
 * mutate configuration at runtime.
 */
import type { ZodError } from "zod";

import { type AppConfig, envSchema } from "./env-schema.js";

/**
 * A loose environment source. Matches the shape of `process.env` without
 * requiring `@types/node`, keeping this package dependency-light.
 */
export type EnvSource = Record<string, string | undefined>;

/**
 * Thrown when the environment fails schema validation. The message lists each
 * offending key so misconfiguration is obvious at startup.
 */
export class ConfigValidationError extends Error {
  /** The structured zod issues, in case callers want machine-readable detail. */
  public readonly issues: ZodError["issues"];

  constructor(message: string, error: ZodError) {
    super(message);
    this.name = "ConfigValidationError";
    this.issues = error.issues;
    // Preserve prototype chain when targeting ES5-ish transpile targets.
    Object.setPrototypeOf(this, ConfigValidationError.prototype);
  }
}

/**
 * Read `process.env` without depending on `@types/node`. Falls back to an empty
 * object in non-Node runtimes so validation reports the variables as missing.
 */
function readProcessEnv(): EnvSource {
  const globalProcess = (
    globalThis as { process?: { env?: EnvSource } }
  ).process;
  return globalProcess?.env ?? {};
}

/** Recursively freeze an object so the returned config is immutable. */
function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/**
 * Parse and validate the environment, returning a frozen typed config.
 *
 * @param env - environment source (defaults to `process.env`).
 * @throws {ConfigValidationError} when one or more variables are missing/invalid.
 */
export function loadConfig(
  env: EnvSource = readProcessEnv(),
): Readonly<AppConfig> {
  const result = envSchema.safeParse(env);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const key = issue.path.length > 0 ? issue.path.join(".") : "(root)";
        return `  - ${key}: ${issue.message}`;
      })
      .join("\n");

    throw new ConfigValidationError(
      `Invalid environment configuration. Fix the following before starting:\n${details}`,
      result.error,
    );
  }

  return deepFreeze(result.data);
}
