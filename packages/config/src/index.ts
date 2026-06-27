/**
 * @election/config — configuration loader + env schema (zod).
 *
 * Public surface for the configuration package. Dependency-light (zod only) so
 * it is safe to import from any layer or package.
 */
export const CONFIG_PACKAGE = "@election/config" as const;

export {
  envSchema,
  NodeEnvSchema,
  type AppConfig,
  type NodeEnvValue,
} from "./env-schema.js";

export {
  loadConfig,
  ConfigValidationError,
  type EnvSource,
} from "./load-config.js";

export { type SecretsProvider } from "./secrets-provider.js";
