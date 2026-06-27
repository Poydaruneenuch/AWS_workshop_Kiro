/**
 * Environment variable schema (zod).
 *
 * Validates the runtime configuration described in
 * implementation.md — Environment Variables. Keep this module dependency-light
 * (zod only) so `@election/config` is safe to import from any layer/package.
 *
 * NOTE: real secret values are never committed. Values such as
 * OIDC_CLIENT_SECRET / JWT_SIGNING_KEY are sourced from AWS Secrets Manager /
 * Parameter Store at runtime (see SecretsProvider).
 */
import { z } from "zod";

/** Supported runtime environments. */
export const NodeEnvSchema = z.enum(["development", "test", "production"]);
export type NodeEnvValue = z.infer<typeof NodeEnvSchema>;

/** A non-empty trimmed string with a contextual error message. */
const requiredString = (label: string) =>
  z
    .string({ required_error: `${label} is required`, invalid_type_error: `${label} must be a string` })
    .trim()
    .min(1, `${label} must not be empty`);

/** A required URL string (any scheme), validated via the WHATWG URL parser. */
const requiredUrl = (label: string) =>
  requiredString(label).url(`${label} must be a valid URL`);

/** A required URL string restricted to one of the allowed schemes. */
const requiredUrlWithScheme = (label: string, schemes: readonly string[]) =>
  requiredUrl(label).refine(
    (value) => schemes.some((scheme) => value.startsWith(`${scheme}://`)),
    `${label} must use one of the following schemes: ${schemes.map((s) => `${s}://`).join(", ")}`,
  );

/**
 * Full environment schema. Each field maps to a row in the Environment
 * Variables table in implementation.md.
 */
export const envSchema = z.object({
  // Postgres connection string (RDS / local docker-compose).
  DATABASE_URL: requiredUrlWithScheme("DATABASE_URL", ["postgresql", "postgres"]),

  // Redis connection (ElastiCache / local docker-compose).
  REDIS_URL: requiredUrlWithScheme("REDIS_URL", ["redis", "rediss"]),

  // Digital ID (ThaiD / NDID) OIDC issuer + client credentials.
  OIDC_ISSUER_URL: requiredUrl("OIDC_ISSUER_URL"),
  OIDC_CLIENT_ID: requiredString("OIDC_CLIENT_ID"),
  OIDC_CLIENT_SECRET: requiredString("OIDC_CLIENT_SECRET"),

  // Internal session signing key (sourced from KMS / Secrets Manager).
  JWT_SIGNING_KEY: requiredString("JWT_SIGNING_KEY").min(
    16,
    "JWT_SIGNING_KEY must be at least 16 characters",
  ),

  // Dedicated salt for hashing the national id (PDPA — keeps the one-way hash
  // domain-separated from the session signing key). Sourced from KMS / Secrets
  // Manager in production. Optional: when unset, the app derives an interim salt
  // from JWT_SIGNING_KEY so dev/test stays self-contained.
  NATIONAL_ID_SALT: requiredString("NATIONAL_ID_SALT")
    .min(16, "NATIONAL_ID_SALT must be at least 16 characters")
    .optional(),

  // AWS KMS key id used for encryption at rest.
  KMS_KEY_ID: requiredString("KMS_KEY_ID"),

  // External system endpoints.
  POLLING_SYSTEM_BASE_URL: requiredUrl("POLLING_SYSTEM_BASE_URL"),
  CIVIL_REGISTRY_BASE_URL: requiredUrl("CIVIL_REGISTRY_BASE_URL"),

  // Runtime environment (defaults to development when unset).
  NODE_ENV: NodeEnvSchema.default("development"),
});

/** The validated, typed application configuration. */
export type AppConfig = z.infer<typeof envSchema>;
