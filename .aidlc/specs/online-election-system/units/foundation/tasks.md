# Tasks — Unit: foundation

## Summary
- **Total Tasks**: 32 tasks ใน 12 phases
- **Execution Waves**: 5 waves (มี parallel)
- **Strategy**: แตกตาม component/layer (Clean Architecture), single-concern ~1-2 วัน/task
- **Testing Approach**: Hybrid — TDD สำหรับ logic สำคัญ (audit chain, outbox, RBAC), test-after สำหรับ scaffolding
- **Derived from**: foundation design (components.md, data-model.md, api-spec.md, integration.md, implementation.md, testing-strategy.md, correctness.md, nfr.md)

## Overview
งาน foundation จัดวาง scaffolding และ cross-cutting ตาม Clean Architecture เพื่อให้ทุก domain unit สืบทอด convention เดียวกัน

**Checkbox legend**: `- [ ]` = ยังไม่ทำ, `- [x]` = เสร็จ. Phase = top-level, Task = nested.

## Task Phases

- [x] 1. Monorepo Scaffold & Tooling
  - [x] 1.1 ตั้งค่า monorepo (pnpm workspaces + Turborepo) โครง apps/ + packages/
    - **Deps**: — | **Ref**: implementation.md — Directory Structure
    - สร้าง pnpm-workspace.yaml, turbo.json, package.json root, tsconfig base
  - [x] 1.2 ESLint/Prettier + import-boundary rules (บังคับ Clean Architecture dependency rule)
    - **Deps**: 1.1 | **Ref**: implementation.md — Module Boundaries; corrections.md
    - `packages/eslint-config` ด้วย `import/no-restricted-paths` (domain/application ห้าม import framework/infra)
  - [x] 1.3 docker-compose dev infra (PostgreSQL + Redis) + สคริปต์ dev
    - **Deps**: 1.1 | **Ref**: implementation.md — Development Setup; nfr.md
  - [x] 1.4 ตั้งค่า test runners (Vitest, Testcontainers, Playwright, fast-check) + สคริปต์ test:*
    - **Deps**: 1.1 | **Ref**: testing-strategy.md — Frameworks, Run Commands

- [x] 2. Domain Primitives & Application Ports (core)
  - [x] 2.1 core/domain: Entity/ValueObject/AggregateRoot/DomainEvent base, Result<T,E>, AppError hierarchy, Role enum
    - **Deps**: 1.1 | **Ref**: components.md — Domain Primitives; data-model.md — Role
    - pure TS, ไม่มี dependency framework
  - [x] 2.2 (TDD) unit tests สำหรับ Result/AppError/Role + base types
    - **Deps**: 2.1 | **Ref**: testing-strategy.md — Coverage Mapping
  - [x] 2.3 core/application: port interfaces (Logger, EventBus, AuditWriter, Clock, SecretsProvider, CryptoService, UnitOfWork, CacheStore)
    - **Deps**: 2.1 | **Ref**: components.md — Application Ports
  - [x] 2.4 packages/shared-types: shared kernel types + event schema base + port re-exports
    - **Deps**: 2.1, 2.3 | **Ref**: implementation.md — packages/shared-types

- [x] 3. Configuration & Secrets
  - [x] 3.1 packages/config: env schema (zod) + config loader
    - **Deps**: 1.1 | **Ref**: implementation.md — Environment Variables
  - [x] 3.2 SecretsProvider adapter (AWS Secrets Manager/Parameter Store) + fake provider สำหรับ test
    - **Deps**: 2.3, 3.1 | **Ref**: components.md — Crypto & Secrets; nfr.md — Security

- [x] 4. Persistence & UnitOfWork (infrastructure)
  - [x] 4.1 Prisma setup + schema เริ่มต้น (Voter, District, UserAccount/Role, AuditEntry, OutboxEvent)
    - **Deps**: 1.3, 2.1 | **Ref**: data-model.md — Entities
  - [x] 4.2 Migration เริ่มต้น + append-only constraint (trigger/permission) สำหรับ AuditEntry
    - **Deps**: 4.1 | **Ref**: data-model.md — Migration Strategy
  - [x] 4.3 PrismaService + PrismaUnitOfWork (implements UnitOfWork port) + transaction helper
    - **Deps**: 2.3, 4.1 | **Ref**: components.md — Persistence & UnitOfWork
  - [x] 4.4 (Integration) Testcontainers Postgres + repository/UoW integration tests
    - **Deps**: 4.3 | **Ref**: testing-strategy.md — Environment

- [x] 5. Error, Response & Logging (interface cross-cutting)
  - [x] 5.1 PinoLogger (implements Logger) + CorrelationIdMiddleware
    - **Deps**: 2.3 | **Ref**: components.md — Logging Adapter
  - [x] 5.2 GlobalExceptionFilter (AppError → HTTP) + ResponseEnvelopeInterceptor + ZodValidationPipe
    - **Deps**: 2.1, 2.3 | **Ref**: api-spec.md — Error Format, Response Envelope
  - [x] 5.3 (Test-after) unit + Supertest tests สำหรับ envelope/error mapping
    - **Deps**: 5.2 | **Ref**: testing-strategy.md — Coverage Mapping
  - [x] 5.4 (PBT) property test: envelope round-trip (P2)
    - **Deps**: 5.2 | **Ref**: correctness.md — P2

- [x] 6. Auth & RBAC (infrastructure + interface)
  - [x] 6.1 OIDC/OAuth strategy (Passport) + JWT service + SecretsProvider integration
    - **Deps**: 3.2, 5.1 | **Ref**: components.md — Auth & RBAC; api-spec.md — Auth
  - [x] 6.2 AuthGuard + RolesGuard + @Roles() decorator (RBAC)
    - **Deps**: 6.1, 2.1 | **Ref**: components.md — Auth & RBAC; nfr.md — Roles
  - [x] 6.3 GET /auth/me + /health endpoints
    - **Deps**: 6.2, 4.3 | **Ref**: api-spec.md — Foundation Endpoints
  - [x] 6.4 (TDD) RBAC unit tests + PBT: RBAC decision monotonicity (P3)
    - **Deps**: 6.2 | **Ref**: correctness.md — P3
  - [x] 6.5 (Integration) auth flow integration test (OIDC mock) + /auth/me, /health
    - **Deps**: 6.3 | **Ref**: testing-strategy.md — Critical paths

- [x] 7. Event Bus + Outbox (infrastructure/messaging)
  - [x] 7.1 (TDD) outbox + dispatcher tests + PBT: at-least-once & idempotency (P4)
    - **Deps**: 2.3, 4.3 | **Ref**: correctness.md — P4
  - [x] 7.2 EventBus (EventEmitter2) implements port + event base + naming convention
    - **Deps**: 2.3 | **Ref**: components.md — Event Bus + Outbox
  - [x] 7.3 Transactional Outbox writer (atomic กับ UoW) + background dispatcher
    - **Deps**: 7.2, 4.3 | **Ref**: integration.md — Message Infrastructure
  - [x] 7.4 (Integration) outbox dispatch integration test (Testcontainers)
    - **Deps**: 7.3 | **Ref**: testing-strategy.md — Coverage Mapping

- [x] 8. Audit Writer (infrastructure)
  - [x] 8.1 (TDD) audit hash-chain tests + PBT: chain integrity (P1)
    - **Deps**: 2.3, 4.3 | **Ref**: correctness.md — P1
  - [x] 8.2 AuditWriter (implements port) — append-only + entryHash chain + Clock
    - **Deps**: 8.1, 4.3 | **Ref**: components.md — Audit Writer; data-model.md — AuditEntry
  - [x] 8.3 เชื่อม EventBus → AuditWriter (route domain events สำคัญเข้า audit)
    - **Deps**: 7.2, 8.2 | **Ref**: integration.md — Domain Events

- [x] 9. Crypto & Secrets Adapter
  - [x] 9.1 packages/crypto: crypto primitives + CryptoService (implements port) + KMS adapter scaffolding
    - **Deps**: 2.3, 3.2 | **Ref**: components.md — Crypto & Secrets; nfr.md — Security
  - [x] 9.2 (Test-after) unit tests (fakes) + integration test KMS adapter
    - **Deps**: 9.1 | **Ref**: testing-strategy.md — Coverage Mapping

- [x] 10. Cache & Rate Limiting
  - [x] 10.1 CacheStore (Redis/ioredis) implements port + rate-limit middleware (429 + Retry-After)
    - **Deps**: 2.3, 3.1 | **Ref**: components.md — Cache Adapter; api-spec.md — Rate Limiting
  - [x] 10.2 (Integration) Redis container test: cache + rate limit
    - **Deps**: 10.1 | **Ref**: testing-strategy.md — Environment

- [x] 11. External Integration ACL Ports + Mocks
  - [x] 11.1 ACL port interfaces: CivilRegistry, DigitalId, CentralPolling (ใน shared-types)
    - **Deps**: 2.3, 2.4 | **Ref**: integration.md — External Integrations
  - [x] 11.2 Mock/stub adapters + contract test scaffolding (nock/WireMock) สำหรับ 3 ระบบ
    - **Deps**: 11.1 | **Ref**: integration.md — Integration Testing

- [ ] 12. Web Foundation & E2E Smoke
  - [x] 12.1 Next.js (SSR) shell + Tailwind + Radix/React Aria primitives + i18n (th)
    - **Deps**: 1.1 | **Ref**: components.md — Web Foundation; nfr.md — Accessibility
  - [x] 12.2 Typed API client + feature folder structure (Clean Architecture ฝั่ง FE)
    - **Deps**: 12.1, 2.4 | **Ref**: implementation.md — apps/web
  - [x] 12.3 (E2E) Playwright smoke: /health, login (OIDC mock)→/auth/me, RBAC denial, axe a11y ของ shell
    - **Deps**: 6.5, 12.1 | **Ref**: testing-strategy.md — Critical paths

## Task Summary
| Task | Title | Deps | Status |
|------|-------|------|--------|
| 1.1–1.4 | Monorepo scaffold, lint boundaries, dev infra, test runners | — | ⬜ |
| 2.1–2.4 | Domain primitives, ports, shared-types | 1.1 | ⬜ |
| 3.1–3.2 | Config + secrets | 1.1/2.3 | ⬜ |
| 4.1–4.4 | Prisma, migrations, UoW, integration tests | 1.3/2.1 | ⬜ |
| 5.1–5.4 | Logging, error/envelope, tests, PBT P2 | 2.x | ⬜ |
| 6.1–6.5 | OIDC/JWT, RBAC, endpoints, PBT P3, integration | 3.2/5.1 | ⬜ |
| 7.1–7.4 | Outbox+EventBus, PBT P4, integration | 2.3/4.3 | ⬜ |
| 8.1–8.3 | Audit writer, PBT P1, event routing | 4.3/7.2 | ⬜ |
| 9.1–9.2 | Crypto & secrets adapter + tests | 3.2 | ⬜ |
| 10.1–10.2 | Cache + rate limit + tests | 3.1 | ⬜ |
| 11.1–11.2 | ACL ports + mock adapters | 2.4 | ⬜ |
| 12.1–12.3 | Web shell, API client, E2E smoke | 1.1/6.5 | ⬜ |

## Requirements Coverage
> Foundation เป็น infra-only — ไม่ implement user story โดยตรง แต่ enable ทุก US ผ่าน shared capability

| US | Tasks (enablement) | Status |
|----|-------------------|--------|
| US-001..024 | foundation phases 1–12 (scaffolding/cross-cutting ที่ทุก unit ใช้) | ⬜ Enabled |
| (story-level implementation) | — | ⚠️ Deferred to domain units (voter-registration, identity-auth, ...) |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| Domain Primitives | 2.1, 2.2 |
| Application Ports | 2.3, 2.4 |
| Auth & RBAC | 6.1–6.5 |
| Error/Response Handling | 5.2, 5.3, 5.4 |
| Logging Adapter | 5.1 |
| Event Bus + Outbox | 7.1–7.4 |
| Persistence & UnitOfWork | 4.1–4.4 |
| Audit Writer | 8.1–8.3 |
| Crypto & Secrets | 3.2, 9.1, 9.2 |
| Cache Adapter | 10.1, 10.2 |
| Web Foundation | 12.1–12.3 |
| External ACL (integration.md) | 11.1, 11.2 |
| Entities (data-model) | 4.1, 4.2 |
| Endpoints (/health, /auth/me) | 6.3 |

## Testing Coverage
- **Unit test tasks**: 2.2, 5.3, 6.4, 9.2
- **Integration test tasks**: 4.4, 6.5, 7.4, 9.2, 10.2
- **E2E test tasks**: 12.3 (health, auth, RBAC denial, a11y smoke)
- **Load test tasks**: — (เครื่องมือยังไม่กำหนด; เลื่อนไป performance/deploy phase)
- **PBT tasks**: 5.4 (P2 envelope), 6.4 (P3 RBAC), 7.1 (P4 outbox), 8.1 (P1 audit chain)
- **Coverage summary**: 11/11 components มี test task; 2/2 endpoints มี integration/E2E coverage

## Definition of Done
- โค้ดเป็นไปตาม Clean Architecture (ผ่าน ESLint import-boundary)
- มี unit/integration tests ตามที่ระบุ และผ่านทั้งหมด
- PBT properties (P1–P4) ผ่าน
- ผ่าน type-check + lint
- เอกสาร/README ของ packages อัปเดต
- ทุก component/endpoint มี test coverage ตาม testing-strategy.md

## Execution Waves

| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (Scaffold) | — |
| 2 | P2 (Domain/Ports), P3 (Config/Secrets) | P1 |
| 3 | P4 (Persistence), P5 (Error/Log), P10 (Cache), P11 (ACL ports), P12.1-12.2 (Web shell) | P2, P3 |
| 4 | P6 (Auth/RBAC), P7 (Outbox), P9 (Crypto) | P4, P5 |
| 5 | P8 (Audit), P12.3 (E2E smoke) | P6, P7 |

### File Ownership (parallel waves)
**Wave 2**
- P2 → `apps/api/src/core/domain/**`, `apps/api/src/core/application/**`, `packages/shared-types/**`
- P3 → `packages/config/**`, `apps/api/src/core/infrastructure/secrets/**`

**Wave 3**
- P4 → `prisma/**`, `apps/api/src/core/infrastructure/persistence/**`
- P5 → `apps/api/src/core/infrastructure/logging/**`, `apps/api/src/core/interface/**`
- P10 → `apps/api/src/core/infrastructure/cache/**`
- P11 → `apps/api/src/core/application/ports/external/**` (+ shared-types ACL — coordinate via 2.4 done), `apps/api/src/test/mocks/**`
- P12.1-12.2 → `apps/web/**`

**Wave 4**
- P6 → `apps/api/src/core/infrastructure/auth/**`, `apps/api/src/core/interface/http/auth/**`
- P7 → `apps/api/src/core/infrastructure/messaging/**`
- P9 → `packages/crypto/**`, `apps/api/src/core/infrastructure/crypto/**`

**Wave 5**
- P8 → `apps/api/src/core/infrastructure/audit/**`
- P12.3 → `apps/web/test/e2e/**`, `apps/api/test/e2e/**`

## Notes
- **Technical debt**: CI/CD + IaC (AWS CDK) เลื่อนไปเฟส deploy (D3-12) — release ช่วงแรกเป็น manual
- **Future enhancements**: load testing harness (k6/Locust) สำหรับยืนยันเป้า 500k concurrent; pipeline automation
