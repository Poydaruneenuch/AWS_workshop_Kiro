# @election/eslint-config

Shared ESLint (flat config) + Prettier configuration for the
online-election-system monorepo. Its primary job — beyond style — is to
**enforce the Clean Architecture Dependency Rule** at lint time so violations
fail the build.

## Usage

Each app/package adds an `eslint.config.js`:

```js
const electionConfig = require("@election/eslint-config");
module.exports = [...electionConfig];
```

Prettier:

```js
// prettier.config.js
module.exports = require("@election/eslint-config/prettier");
```

## Clean Architecture zones (enforced)

Dependencies always point **inward**:

```
interface ─┐
infrastructure ─┤──▶ application ──▶ domain
```

| Layer            | May import                          | Must NOT import                                  |
| ---------------- | ----------------------------------- | ------------------------------------------------ |
| `domain/`        | (nothing outward — pure TS)         | `application/`, `infrastructure/`, `interface/`  |
| `application/`   | `domain/`                           | `infrastructure/`, `interface/`                  |
| `infrastructure/`| `domain/`, `application/`, framework| —                                                |
| `interface/`     | `application/`, `domain/`, framework| —                                                |

### Rules implementing the boundaries

1. **`import/no-restricted-paths`** (folder zones)
   - `domain/` & `application/` cannot import from `infrastructure/` or `interface/`.
   - `domain/` cannot import from `application/`.
2. **`no-restricted-imports`** (banned framework/IO packages in pure layers)
   - `domain/` & `application/` cannot import `@nestjs/*`, `@prisma/client`,
     `axios`, or `ioredis`.

Any violation is reported as an **error** → `pnpm lint` fails → build fails.
