/**
 * Shared ESLint flat config for online-election-system.
 *
 * Exposes a reusable flat-config array. Each package/app provides its own
 * `eslint.config.js` of the form:
 *
 *   const electionConfig = require("@election/eslint-config");
 *   module.exports = [...electionConfig];
 *
 * ---------------------------------------------------------------------------
 * Clean Architecture import boundaries (corrections.md — STANDING RULE)
 * ---------------------------------------------------------------------------
 * Dependency Rule: dependencies always point INWARD.
 *
 *   interface ─┐
 *   infrastructure ─┤──▶ application ──▶ domain
 *
 * Zones (enforced below):
 *   - `domain/`      = innermost. Pure TS. May import nothing outward.
 *   - `application/` = use cases + ports. May import `domain/` only.
 *   - `infrastructure/` = outbound adapters (Prisma, HTTP, KMS, Redis). The
 *                         only place framework/IO is allowed.
 *   - `interface/`   = inbound adapters (NestJS controllers, presenters).
 *
 * Rules:
 *   1. `domain/` and `application/` MUST NOT import from `infrastructure/`
 *      or `interface/`  (enforced via import/no-restricted-paths).
 *   2. `domain/` MUST NOT import from `application/`            (inner ≠ outer).
 *   3. `domain/` and `application/` MUST NOT import framework / IO packages:
 *      @nestjs/*, @prisma/client, axios, ioredis  (no-restricted-imports).
 *
 * A violation fails lint (and therefore the build).
 */

const tsParser = require("@typescript-eslint/parser");
const tsPlugin = require("@typescript-eslint/eslint-plugin");
const importPlugin = require("eslint-plugin-import");
const prettierConfig = require("eslint-config-prettier");
const globals = require("globals");

/** Folder-boundary zones for the Dependency Rule. */
const cleanArchZones = [
  {
    target: ["**/domain/**", "**/application/**"],
    from: ["**/infrastructure/**"],
    message:
      "Clean Architecture violation: domain/application must not import from infrastructure/ (dependencies point inward).",
  },
  {
    target: ["**/domain/**", "**/application/**"],
    from: ["**/interface/**"],
    message:
      "Clean Architecture violation: domain/application must not import from interface/ (dependencies point inward).",
  },
  {
    target: ["**/domain/**"],
    from: ["**/application/**"],
    message:
      "Clean Architecture violation: domain/ must not import from application/ (domain is the innermost layer).",
  },
];

/** Framework / IO packages banned from the pure inner layers. */
const bannedInnerLayerImports = [
  { group: ["@nestjs/*", "@nestjs"], message: "domain/application must stay framework-free: no @nestjs/* imports." },
  { group: ["@prisma/client"], message: "domain/application must not touch the ORM: no @prisma/client imports." },
  { group: ["axios"], message: "domain/application must not perform IO: no axios imports." },
  { group: ["ioredis"], message: "domain/application must not perform IO: no ioredis imports." },
];

module.exports = [
  // Ignore build artifacts globally.
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/coverage/**",
      "**/*.tsbuildinfo",
    ],
  },

  // Base config for all TypeScript sources.
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: "module",
      },
      globals: {
        ...globals.node,
        ...globals.es2022,
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      import: importPlugin,
    },
    settings: {
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
        },
        node: {
          extensions: [".js", ".jsx", ".ts", ".tsx"],
        },
      },
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      "no-console": "warn",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "off",
      // Enforce the folder-level Dependency Rule everywhere.
      "import/no-restricted-paths": ["error", { zones: cleanArchZones }],
    },
  },

  // Inner-layer guard: domain/ and application/ stay pure (no framework/IO).
  {
    files: ["**/domain/**/*.ts", "**/application/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: bannedInnerLayerImports }],
    },
  },

  // Test files may relax a few rules.
  {
    files: ["**/*.spec.ts", "**/*.e2e.ts", "**/__tests__/**/*.ts", "**/test/**/*.ts"],
    rules: {
      "no-console": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },

  // Turn off stylistic rules that conflict with Prettier (keep last).
  {
    rules: {
      ...prettierConfig.rules,
    },
  },
];
