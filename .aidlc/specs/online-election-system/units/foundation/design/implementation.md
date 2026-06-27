# Implementation — Unit: foundation

## Code Organization

- **Architecture Pattern**: Modular Monolith (Domain-Driven) + **Clean Architecture** ภายในแต่ละ module
- **Repository Type**: Monorepo (pnpm workspaces + Turborepo)

### Clean Architecture Layering (บังคับใช้ทุก module)
แบ่งเป็น 4 ชั้น โดยใช้ **Dependency Rule**: dependency ชี้เข้าด้านในเสมอ ชั้นในไม่รู้จักชั้นนอก

```
        ┌──────────────────────────────────────────┐
        │  interface (NestJS controllers, presenters)│  ← inbound adapters
        │   ┌──────────────────────────────────────┐ │
        │   │ application (use cases, ports)         │ │  ← orchestration
        │   │   ┌──────────────────────────────────┐ │ │
        │   │   │ domain (entities, VO, domain svc) │ │ │  ← pure business logic
        │   │   └──────────────────────────────────┘ │ │
        │   └──────────────────────────────────────┘ │
        │  infrastructure (Prisma repos, API clients) │  ← outbound adapters (implement domain ports)
        └──────────────────────────────────────────┘
```

- **domain**: entities, value objects, domain services, domain events — pure TS ไม่ import NestJS/Prisma/framework ใด ๆ. ประกาศ **ports** (repository/gateway interfaces) ที่ชั้นนอกต้อง implement
- **application**: use cases / command & query handlers — depends on domain ports เท่านั้น (ไม่รู้จัก Prisma/HTTP)
- **infrastructure**: adapters ที่ implement domain ports (Prisma repositories, external API clients, KMS adapter) — เป็นที่เดียวที่แตะ framework/IO
- **interface**: NestJS controllers, DTO mapping, presenters — เรียก use cases ของ application
- **Dependency injection**: ผูก port → adapter ผ่าน NestJS providers ที่ชั้น module (composition root) เท่านั้น

### Directory Structure
```
online-election-system/
├── apps/
│   ├── api/                      # NestJS backend (modular monolith)
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── app.module.ts
│   │   │   ├── modules/          # one module per domain unit (Clean Architecture inside)
│   │   │   │   ├── voter-registration/
│   │   │   │   │   ├── domain/           # entities, value-objects, ports, domain events
│   │   │   │   │   ├── application/      # use-cases, command/query handlers, dto
│   │   │   │   │   ├── infrastructure/   # prisma repos, external clients (implement ports)
│   │   │   │   │   ├── interface/        # controllers, presenters
│   │   │   │   │   └── *.module.ts       # composition root (wires ports → adapters)
│   │   │   │   ├── identity-auth/        # (same 4-layer structure)
│   │   │   │   ├── ballot-voting/
│   │   │   │   ├── vote-crypto/
│   │   │   │   ├── counting-results/
│   │   │   │   ├── election-admin/
│   │   │   │   └── public-dashboard/
│   │   │   └── core/             # foundation cross-cutting (see below)
│   │   └── test/
│   └── web/                      # Next.js frontend (SSR)
│       ├── src/
│       │   ├── app/              # App Router (interface layer)
│       │   ├── components/       # accessible UI (Radix/React Aria + Tailwind)
│       │   ├── features/         # per-feature: ui + application (hooks/use-cases) + api adapter
│       │   └── lib/
│       └── test/
├── packages/
│   ├── shared-types/             # shared kernel: domain types, DTOs, event schemas, port interfaces
│   ├── config/                   # config loader, env schema (zod)
│   ├── crypto/                   # crypto primitives & KMS adapter scaffolding
│   └── eslint-config/            # shared lint/format config (+ import-boundary rules)
├── prisma/                       # schema.prisma + migrations
├── docker-compose.yml            # local Postgres + Redis
├── turbo.json
├── pnpm-workspace.yaml
└── package.json
```

### Foundation `core/` module (apps/api/src/core)
จัดวางตาม Clean Architecture เช่นกัน — domain primitives ไม่พึ่ง framework, adapters อยู่ชั้น infrastructure
```
core/
├── domain/            # base Entity/ValueObject, DomainEvent base, AppError hierarchy, Result type, Role enum
├── application/       # port interfaces: Logger, EventBus, AuditWriter, Clock, SecretsProvider, UnitOfWork
├── infrastructure/    # adapters: PinoLogger, EventEmitter2 bus, PrismaUnitOfWork, AuditWriter(append-only),
│   │                  #          SecretsManagerProvider, KmsCryptoAdapter, RedisCache
│   ├── auth/          # OIDC/OAuth strategy, JWT, RBAC guards
│   ├── persistence/   # Prisma client provider, transaction/UoW helper
│   └── messaging/     # in-process event bus implementation
└── interface/         # global exception filter, response-envelope interceptor, correlation-id middleware, validation pipe
```

### Module Boundaries & Dependency Rule (enforced)
- แต่ละ domain unit = 1 NestJS module ที่ import เฉพาะ `core` (ผ่าน application ports) และ `packages/shared-types`
- **ชั้น domain/application ห้าม import** NestJS, Prisma, axios, หรือ adapter ใด ๆ (เฉพาะชั้น infrastructure/interface เท่านั้นที่ import ได้)
- ห้าม module domain import กันโดยตรง — สื่อสารผ่าน port interface (ใน shared-types) ที่ inject ตอน runtime หรือ domain events ผ่าน `core` EventBus port
- shared entities (Voter ref, District, Election ref) อยู่ใน `packages/shared-types` (shared kernel)
- บังคับ dependency rule ด้วย ESLint `import/no-restricted-paths` (ตั้งใน `packages/eslint-config`) — ละเมิด = build fail

### Naming Conventions
- ไฟล์: `kebab-case.ts`; class: `PascalCase`; ตัวแปร/ฟังก์ชัน: `camelCase`; const env keys: `UPPER_SNAKE`
- NestJS: `*.module.ts`, `*.service.ts`, `*.controller.ts`, `*.dto.ts`, `*.guard.ts`
- Domain events: `[domain].[entity].[action]` (เช่น `voting.ballot.confirmed`)
- Story/requirement IDs ใน comment/PR: `US-NNN`

## Technology Stack

### Key Dependencies (pinned)
| Dependency | Version | Purpose |
|------------|---------|---------|
| node | 20.x LTS | runtime |
| typescript | 5.4.x | language |
| @nestjs/core | 10.3.x | backend framework |
| next | 14.2.x | frontend SSR |
| react | 18.3.x | UI |
| prisma / @prisma/client | 5.14.x | ORM + migrations |
| @prisma/client | 5.14.x | DB client |
| ioredis | 5.4.x | Redis client |
| zod | 3.23.x | validation |
| pino | 9.x | logging |
| @nestjs/passport + passport | OIDC/OAuth | auth |
| vitest | 1.6.x | unit tests |
| @testcontainers/postgresql | 10.x | integration tests |
| @playwright/test | 1.44.x | E2E |
| fast-check | 3.19.x | property-based testing |
| tailwindcss | 3.4.x | styling |
| @radix-ui/react-* / react-aria | latest stable | accessible components |

### Monorepo Config
- `pnpm-workspace.yaml` → `apps/*`, `packages/*`
- `turbo.json` → pipeline: `build`, `lint`, `test`, `typecheck` (กำหนด `dependsOn: ["^build"]`)

## Development Setup

### Prerequisites
- Node.js 20.x LTS, pnpm 9.x, Docker (สำหรับ Postgres + Redis ภายใน)

### Setup Commands
```bash
pnpm install
docker compose up -d            # start postgres + redis
pnpm prisma migrate dev         # apply migrations
pnpm --filter api dev           # start backend
pnpm --filter web dev           # start frontend
```

### Environment Variables
| Name | Description | Example |
|------|-------------|---------|
| DATABASE_URL | Postgres connection string | postgresql://user:pass@localhost:5432/election |
| REDIS_URL | Redis connection | redis://localhost:6379 |
| OIDC_ISSUER_URL | Digital ID (ThaiD/NDID) issuer | https://oidc.example.gov.th |
| OIDC_CLIENT_ID | OIDC client id | placeholder-client-id |
| OIDC_CLIENT_SECRET | OIDC client secret (จาก Secrets Manager) | placeholder-secret |
| JWT_SIGNING_KEY | internal session signing key (จาก KMS/Secrets) | placeholder-key |
| KMS_KEY_ID | AWS KMS key id สำหรับ encryption | placeholder-kms-id |
| POLLING_SYSTEM_BASE_URL | endpoint ระบบคูหากลาง | https://polling.example.gov.th |
| CIVIL_REGISTRY_BASE_URL | endpoint ทะเบียนราษฎร์ | https://registry.example.gov.th |
| NODE_ENV | environment | development |

> Secrets ทั้งหมดในงานจริงดึงจาก AWS Secrets Manager/Parameter Store ไม่ commit ค่าจริง

## Testing
- **Unit**: Vitest — `pnpm test:unit`
- **Integration**: Vitest + Testcontainers (Postgres) — `pnpm test:int`
- **E2E**: Playwright — `pnpm test:e2e`
- **PBT**: fast-check (รันร่วมกับ unit) — `pnpm test:pbt`
- **Coverage target**: ≥ 80% statements โดยรวม; ส่วน crypto/counting ตั้งเป้า ≥ 95%
