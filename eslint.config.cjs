const electionConfig = require("@election/eslint-config");

/**
 * Root ESLint flat config. Re-exports the shared config so a top-level
 * `pnpm lint` (and editor integration) applies the Clean Architecture
 * import-boundary rules across the whole monorepo.
 */
module.exports = [...electionConfig];
