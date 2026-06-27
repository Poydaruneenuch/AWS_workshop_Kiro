# Design Document: Foundation (Shared Infrastructure)

## Summary
- **Architecture**: Modular Monolith + Clean Architecture (4 layers, dependency rule) — แยก domain ออกจาก framework เพื่อความถูกต้อง/ทดสอบได้ และตั้ง convention ให้ทุก unit
- **Stack**: Next.js (SSR) / NestJS (Node.js, TypeScript) / PostgreSQL (Prisma) / AWS (ECS/EKS, Redis, KMS, Secrets Manager)
- **Components**: 11 — Domain Primitives, Application Ports, Auth & RBAC, Error/Response, Logging, Event Bus + Outbox, Persistence/UoW, Audit Writer, Crypto & Secrets, Cache, Web Foundation
- **Entities**: 6 (shared kernel/cross-cutting) — Voter, District, UserAccount/Role, AuditEntry, OutboxEvent
- **Endpoints**: 2 cross-cutting — GET /health, GET /auth/me (+ convention: envelope, error, pagination, RBAC)
- **Integrations**: ทะเบียนราษฎร์, ThaiD/NDID, ระบบคูหากลาง (ทั้งหมดผ่าน Anti-Corruption Layer) + in-process event bus/outbox
- **Testing**: PBT Yes (fast-check) — NFR Yes
- **Key Decisions**: Clean Architecture บังคับ + Dependency Rule; transactional outbox สำหรับ domain events; encryption at rest+in transit + KMS

## Architecture

### System Context Diagram
```
            ┌──────────────────────────────────────────────┐
   Public ─▶│  Web (Next.js SSR, WCAG 2.1 AA)               │
   Voter ──▶│                                               │
            └───────────────┬──────────────────────────────┘
                            │ REST /api/v1 (JWT, envelope)
                            ▼
   ┌──────────────────────────────────────────────────────────┐
   │  API — NestJS Modular Monolith                            │
   │  core/ (foundation): auth/RBAC, errors, logging,          │
   │   event bus+outbox, persistence/UoW, audit, crypto, cache │
   │  modules/ (per unit, Clean Architecture 4 layers)         │
   └───┬─────────────┬──────────────┬───────────────┬─────────┘
       │             │              │               │
       ▼             ▼              ▼               ▼
  PostgreSQL      Redis         AWS KMS /        Anti-Corruption
  (RDS,replicas) (cache,       Secrets Mgr       Layer adapters
                 rate-limit)                     │
                                                 ▼
                          ทะเบียนราษฎร์ │ ThaiD/NDID │ ระบบคูหากลาง
```

### Technology Stack
- **Frontend**: Next.js 14 (React 18, SSR), Radix/React Aria + Tailwind (accessible)
- **Backend**: NestJS 10 (Node.js 20, TypeScript 5.4)
- **Database**: PostgreSQL 15 + Prisma 5
- **Infrastructure**: AWS (ECS/EKS, RDS, ElastiCache Redis, KMS, Secrets Manager, ALB+WAF, CloudFront)
- **Key Libraries**: zod, pino, ioredis, passport (OIDC), vitest, testcontainers, playwright, fast-check

### Key Design Decisions
1. **Clean Architecture (บังคับทุก unit)**: domain/application เป็น pure TS, infrastructure implement ports — เพิ่มความถูกต้อง ทดสอบง่าย และกัน coupling กับ framework (ตาม standing rule ของผู้ใช้)
2. **Modular Monolith**: deploy ง่าย เหมาะกับทีม Medium; แยก module ชัดเพื่อ evolve เป็น service ภายหลังได้
3. **Transactional Outbox + domain events**: รับประกัน at-least-once delivery, consumers idempotent — สำคัญต่อ audit/bulletin board
4. **Anti-Corruption Layer**: ทุก external system ถูกห่อที่ชั้น infrastructure — domain ไม่ผูกกับ protocol ภายนอก
5. **Security baseline**: encryption at rest (KMS) + in transit (TLS), RBAC, append-only audit hash chain

## Traceability

> Foundation เป็น unit โครงสร้างพื้นฐาน (ไม่มี user story โดยตรง) — จัดเตรียม capability ที่ stories ของ unit อื่นใช้ ตารางแสดงการรองรับ (enablement)

| Requirement | Component(s) | API/Mechanism | Data Entity | Design File | Status |
|---|---|---|---|---|---|
| US-001..004 (registration) | Persistence, Event Bus, ACL pattern | ACL (registry/polling), events | Voter, District, OutboxEvent | integration.md, data-model.md | ✅ Enabled |
| US-005..006 (identity) | Auth & RBAC | OIDC + JWT, /auth/me | UserAccount/Role | components.md, api-spec.md | ✅ Enabled |
| US-007..010 (ballot/voting) | Web Foundation, Error/Response | accessible UI, envelope | — | components.md | ✅ Enabled |
| US-011..012 (crypto) | Crypto & Secrets, Persistence | KMS, append-only log | (vote-crypto owns) | components.md, nfr.md | ✅ Enabled |
| US-013..015 (counting) | Crypto, Persistence | KMS, read replicas | (counting owns) | components.md | ✅ Enabled |
| US-016..018 (audit) *(FA-06 deferred)* | Audit Writer, Event Bus | hash chain, events | AuditEntry | data-model.md, correctness.md | ⏸️ Base infra only (bulletin board/observer deferred) |
| US-019..021 (admin) | Auth & RBAC, Logging/Observability | RBAC, monitoring | (admin owns) | nfr.md | ✅ Enabled |
| US-022..024 (dashboard) | Cache, Web Foundation | Redis/CDN cache, events | — | nfr.md, integration.md | ✅ Enabled |

### Coverage Summary
- **Requirements covered**: 24/24 enabled ผ่าน shared infrastructure (foundation ไม่ implement story โดยตรง — แต่ละ unit จะ implement ในเฟสของตน)
- **Gaps**: ไม่มี — ทุก US มี foundation capability รองรับ
- **Components without requirement**: ทุก foundation component เป็น infrastructure ที่จัสติฟายได้ (cross-cutting, ใช้โดยหลาย unit)

## Open Questions & Risks
| # | Question/Risk | Impact | Status |
|---|--------------|--------|--------|
| 1 | ไม่มี CI/CD ในช่วงแรก (D3-12) → release/regression อาศัย manual | Medium | Open — แก้ในเฟส deploy |
| 2 | Spec ของ external systems (registry/ThaiD/NDID/คูหากลาง) ยังไม่มีจริง | High | Open — ใช้ ACL + mock จนกว่าจะได้ spec |
| 3 | เป้า 500k concurrent ต้องมี load test ยืนยัน | High | Open — กำหนดเครื่องมือ load test ภายหลัง |

## Detailed Specifications
- [Components](design/components.md) — shared building blocks และ interfaces
- [Data Model](design/data-model.md) — shared kernel + cross-cutting tables
- [API Specification](design/api-spec.md) — convention กลาง + foundation endpoints
- [Integration](design/integration.md) — ACL ภายนอก + inter-unit events/outbox
- [Implementation](design/implementation.md) — repo structure, Clean Architecture layering, setup
- [Testing Strategy](design/testing-strategy.md) — test architecture + coverage mapping
- [Correctness Properties](design/correctness.md) — PBT (audit chain, envelope, RBAC, outbox)
- [Non-Functional Requirements](design/nfr.md) — performance, security, infra, observability

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md | Requirements | ทุก design file (NFR, integrations, roles) |
