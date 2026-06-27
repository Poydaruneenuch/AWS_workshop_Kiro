# Testing Strategy — Unit: foundation

## Overview
- **Testing philosophy**: Hybrid (Test-After สำหรับ scaffolding, Outside-In สำหรับ use cases; TDD สำหรับ crypto/counting invariants)
- **Coverage target**: ≥ 80% statements โดยรวม; ส่วน security-critical (crypto, counting, audit hash chain) ≥ 95%
- **Test pyramid**: ฐานกว้างที่ unit (รวม PBT) → integration → E2E แคบสุด

## Frameworks
- **Unit**: Vitest (runner + assertion)
- **Integration**: Vitest + Testcontainers (PostgreSQL, Redis จริงใน container)
- **E2E**: Playwright (Chromium/WebKit/Firefox)
- **PBT**: fast-check (รันใน Vitest)
- **API**: Supertest (HTTP layer ของ NestJS)
- **Load**: [TBD - not decided in D3] (เป้า 500k concurrent จะกำหนดเครื่องมือในเฟส deploy/NFR validation)

## Test Architecture
```
apps/api/
├── src/modules/<unit>/
│   ├── domain/__tests__/         # unit + PBT (pure, no IO)
│   ├── application/__tests__/    # use-case tests (mock ports)
│   └── infrastructure/__tests__/ # adapter integration tests (Testcontainers)
│   └── interface/__tests__/      # controller tests (Supertest)
├── test/
│   ├── integration/              # cross-adapter integration
│   ├── helpers/                  # factories, fixtures, container setup
│   └── mocks/                    # external ACL mocks (registry, ThaiD, polling)
apps/web/
└── test/ (component + Playwright e2e)
tests/properties/                 # shared PBT suites (crypto/counting invariants)
```
- **Naming**: ไฟล์ `*.spec.ts` (unit/integration), `*.e2e.ts` (Playwright), `*.properties.spec.ts` (PBT); test name อธิบายพฤติกรรม
- **Shared utilities**: factories (entity builders), fixtures (seed data), container helpers, ACL mock servers
- **Test data management**: seed ต่อ test ผ่าน factory; isolation ด้วย transaction rollback หรือ truncate ระหว่าง test; container ใหม่ต่อ suite

## Mock Strategy
- **External services**: mock ที่ขอบ ACL adapter (nock/WireMock) — ทะเบียนราษฎร์, ThaiD/NDID, คูหากลาง
- **Database**: Testcontainers Postgres จริงสำหรับ integration; domain/application tests ใช้ in-memory fake repository (implement domain port)
- **Time-dependent**: inject `Clock` port → fake clock ใน test (สำคัญสำหรับเปิด-ปิดหีบ, OTP expiry)
- **File system**: ไม่ใช้โดยตรง; secrets ใช้ fake SecretsProvider

## Environment
- **Test database**: Testcontainers Postgres + `prisma migrate deploy` ก่อน suite
- **Env variables**: `.env.test` แยก (placeholder values)
- **Containers**: Postgres + Redis ผ่าน Testcontainers
- **CI integration**: CI/CD ถูกเลื่อน (D3-12) — รัน test ผ่านสคริปต์ local/manual ก่อน; โครงสร้างพร้อมต่อ pipeline ภายหลัง

## Coverage Mapping (foundation components)
| Component | Test Type |
|-----------|-----------|
| Domain Primitives (Result/Entity/AppError) | Unit + PBT |
| Application Ports (contracts) | Unit (via fakes) |
| Auth & RBAC Adapter | Integration + Supertest |
| Error/Response Handling | Unit + Supertest |
| Event Bus + Outbox | Integration (Testcontainers) |
| Persistence & UnitOfWork | Integration (Testcontainers) |
| Audit Writer (hash chain) | Unit + PBT + Integration |
| Crypto & Secrets Adapter | Unit (fakes) + Integration |
| Cache Adapter (rate limit) | Integration (Redis container) |
| Web Foundation (a11y shell) | Component + Playwright (axe accessibility checks) |

### Critical paths ที่ต้องมี E2E
- Health/readiness, auth login (OIDC mock) → /auth/me, RBAC denial path, accessibility smoke (axe) ของ shell

## Run Commands
- **Unit**: `pnpm test:unit`
- **Integration**: `pnpm test:int`
- **E2E**: `pnpm test:e2e`
- **PBT**: `pnpm test:pbt`
- **All**: `pnpm test`
- **Coverage**: `pnpm test:cov`
