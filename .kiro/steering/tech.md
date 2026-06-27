---
inclusion: always
---

# Tech Steering — online-election-system

## Summary
- **Stack**: TypeScript / NestJS (backend) + Next.js (frontend) / PostgreSQL
- **Architecture**: Modular Monolith + Clean Architecture (4 layers, dependency rule)
- **Infrastructure**: AWS (ECS/EKS, RDS, ElastiCache Redis, KMS, Secrets Manager)

## Stack
- **Languages**: TypeScript 5.4 (Node.js 20 LTS)
- **Frameworks**: NestJS 10 (backend), Next.js 14 / React 18 (frontend, SSR)
- **Build System**: Turborepo + pnpm workspaces (monorepo)
- **Package Manager**: pnpm 9
- **Testing**: Vitest (unit), Testcontainers (integration), Playwright (E2E), fast-check (PBT)

## Architecture
- **Pattern**: Modular Monolith + Clean Architecture ภายในแต่ละ module
- **API Style**: REST + OpenAPI 3.1

## Infrastructure
- **Cloud Provider**: AWS
- **Compute**: Containers (ECS/EKS) + auto-scaling, multi-AZ
- **Database**: PostgreSQL (RDS, read replicas) + Redis (ElastiCache)
- **IaC Tool**: AWS CDK (TypeScript) — เลื่อนไปเฟส deploy (D3-12)

## Patterns & Conventions
- **Architecture pattern**: Clean Architecture — `domain` → `application` → `infrastructure` + `interface`; dependency ชี้เข้าด้านในเสมอ
- **Layer rule**: domain/application = pure TS (ห้าม import NestJS/Prisma/IO); infrastructure เท่านั้นที่ implement ports และแตะ framework/IO; บังคับด้วย ESLint import boundaries
- **Data access**: Repository pattern (domain ports) + Prisma adapters + UnitOfWork
- **API response format**: Envelope `{ data, meta }`; error `{ error: { code, message, details, requestId } }`
- **Error handling**: AppError hierarchy (domain) → global exception filter (interface) map เป็น HTTP
- **Authentication**: OAuth 2.0/OIDC (ThaiD/NDID) + internal JWT (Bearer)
- **Authorization**: RBAC (VOTER, EC_ADMIN, OBSERVER, PUBLIC)
- **Validation**: zod schemas (validation pipe)
- **Logging**: Pino structured JSON + correlation id
- **Events**: domain events ผ่าน in-process EventBus + transactional outbox (at-least-once, idempotent consumers); naming `[domain].[entity].[action]`
- **Encryption**: at rest (KMS) + in transit (TLS 1.2+); **vote-crypto**: end-to-end client-side encryption ด้วย exponential ElGamal บน EC (`@noble/curves`/`@noble/hashes`, pure TS ใน `packages/crypto`) + NIZK Chaum-Pedersen + immutable log (hash chain + Merkle)

## Known Tech Considerations (greenfield — from requirements)
- End-to-end encryption ของบัตรก่อนออกจากเครื่องผู้ใช้
- Unlinkability — แยก identity ออกจาก vote content
- Threshold decryption สำหรับการนับคะแนน
- Immutable / append-only log สำหรับ encrypted votes (public bulletin board)
- Multi-factor authentication + liveness detection
- รองรับ 500,000+ concurrent users, voting transaction < 5s, 99.99% uptime
- Geographic redundancy + failover < 30s, zero vote loss
- WCAG 2.1 AA accessibility
- PDPA compliance + การรับรองจาก กกต.

## Environment Configuration
- Pending design phase.

## CI/CD Pipeline
- Pending design phase.

## Dependency Management
- Pending design phase.
