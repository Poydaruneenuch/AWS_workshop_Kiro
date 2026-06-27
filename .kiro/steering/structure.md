---
inclusion: always
---

# Structure Steering — online-election-system

## Summary
- **Repo type**: Monorepo (pnpm workspaces + Turborepo)
- **Key source directories**: `apps/api` (NestJS), `apps/web` (Next.js), `packages/*` (shared-types, config, crypto, eslint-config)
- **Main entry points**: `apps/api/src/main.ts`, `apps/web/src/app`

## Repository
- **Type**: Monorepo
- **Root**: pnpm workspaces; แต่ละ domain unit = NestJS module ใน `apps/api/src/modules/<unit>` จัดวางตาม Clean Architecture (domain/application/infrastructure/interface)

## Key Directories
| Directory | Purpose | Key Contents |
|-----------|---------|--------------|
| apps/api/src/core | foundation cross-cutting | auth, errors, logging, events+outbox, persistence/UoW, audit, crypto, cache |
| apps/api/src/modules/<unit> | domain units (Clean Architecture) | domain / application / infrastructure / interface |
| apps/web | frontend (SSR, WCAG 2.1 AA) | app/, components/, features/, lib/ |
| packages/shared-types | shared kernel | domain types, DTOs, event schemas, port interfaces |
| packages/config | config + env schema (zod) | config loader |
| packages/crypto | crypto primitives + KMS adapter | scaffolding |
| prisma | DB schema + migrations | schema.prisma |

## Key Files
| File | Purpose | Notes |
|------|---------|-------|
| apps/api/src/main.ts | API bootstrap | NestJS |
| apps/api/src/app.module.ts | root module | wires core + domain modules |
| pnpm-workspace.yaml | workspace config | apps/*, packages/* |
| turbo.json | task pipeline | build/lint/test/typecheck |
| docker-compose.yml | local infra | Postgres + Redis |

## Entry Points
| Entry | Type | Description |
|-------|------|-------------|
| apps/api/src/main.ts | API server | NestJS modular monolith |
| apps/web/src/app | Web (SSR) | Next.js App Router |
| Outbox dispatcher | Worker | publishes domain events from outbox |
