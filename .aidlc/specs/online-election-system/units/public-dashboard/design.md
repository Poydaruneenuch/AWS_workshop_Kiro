# Design Document: public-dashboard

## Summary
- **Architecture**: NestJS module ตาม Clean Architecture (สืบทอด convention จาก foundation) — domain/application pure, infrastructure/interface adapters; + หน้าเว็บ public บน Next.js (`apps/web`, SSR, WCAG 2.1 AA)
- **Role**: read-side / consumer — ไม่เป็นเจ้าของผลคะแนน (counting-results เป็นเจ้าของ). สร้าง read model (projection) จาก event + provided port แล้ว serve สาธารณะแบบ cache-aside
- **Stack**: TS/NestJS + PostgreSQL/Prisma (1 read-model table) + Redis (cache) + SSE; Next.js 14 public page; foundation EventBus/CacheStore/UnitOfWork/Logger
- **Scope (D3-1)**: **US-022 เท่านั้น** (ผล real-time สาธารณะ + turnout). US-023 (แผนที่/เปรียบเทียบ) + US-024 (export) เลื่อน Phase 2 — ออกแบบ endpoint/projection เผื่อขยาย
- **Components**: 4 — Domain (PublicResultsProjector + PublicResultsView), Application (GetDashboardResults / RefreshResultsProjection / SubscribeResultsStream + ports), Infrastructure (counting-results query binding + Prisma projection repo + Redis cache + results-published consumer + SSE publisher), Interface (DashboardController + Next.js page)
- **Entities**: 1 — DashboardResults (read-model projection, identity-free)
- **Endpoints**: 2 — GET results (public, cacheable), GET stream (public, SSE)
- **Integrations**: consume `counting.results.published`; consume counting-results `ResultsQueryPort` (`RESULTS_QUERY_PORT`)
- **Testing**: PBT Yes — P-PD1 projection fidelity, P-PD2 public-payload secrecy, P-PD3 refresh/consumer idempotency
- **Key Decisions**: event-driven projection + cache-aside + CDN headers; SSE real-time; eventually consistent (fail-closed ก่อน publish); identity-free whitelist (PDPA/ballot secrecy)

## Architecture

### Context (ภายใน modular monolith)
```
[counting-results] ──counting.results.published {electionId,publishedAt}──▶ [ResultsPublishedConsumer] (idempotent)
     └─ RefreshResultsProjection
          ├─ ResultsQuerySourcePort.getPublishedResults  ◀── counting-results RESULTS_QUERY_PORT (PublishedResultsView, identity-free)
          ├─ PublicResultsProjector (whitelist identity-free)
          ├─ ResultsProjectionRepository.save (Postgres DashboardResults) + ResultsProjectionCache (Redis) invalidate/warm
          └─ ResultsStreamPublisher.publish(snapshot)
[public/สื่อ] ─GET /dashboard/{id}/results─▶ GetDashboardResults (cache → durable; 404 ถ้ายังไม่ publish; Cache-Control → CDN)
[public/สื่อ] ─GET /dashboard/{id}/stream──▶ SubscribeResultsStream ─▶ SSE (snapshot + updates + heartbeat)
[apps/web]    ─SSR + SSE──────────────────▶ DashboardController
```

### Technology Stack
- **Backend**: NestJS 10 (Node 20, TS 5.4) — module ใน modular monolith
- **Frontend**: Next.js 14 / React 18 (SSR), Headless UI + Tailwind, WCAG 2.1 AA
- **Database**: PostgreSQL 15 + Prisma 5 (read-model table `DashboardResults`)
- **Cache / real-time**: Redis (foundation CacheStore, cache-aside) + Server-Sent Events
- **Reuse จาก foundation**: EventBus + Outbox (consume), CacheStore, UnitOfWork/Prisma, Logger, ResponseEnvelope/GlobalExceptionFilter, ProcessedEventRegistry pattern, RBAC (ไม่ใช้ — public)

### Key Design Decisions (จาก D3)
1. **Scope MVP = US-022 (D3-1)** — real-time public results + turnout; US-023/US-024 เลื่อน Phase 2 แต่ออกแบบ endpoint/projection เผื่อ
2. **Deliver Backend API + Next.js public page (D3-2)** — SSR, WCAG 2.1 AA
3. **Event-driven projection (D3-3)** — subscribe `counting.results.published` (idempotent) → pull `ResultsQueryPort` → durable projection (Postgres) + Redis; serve จาก projection
4. **Turnout จาก PublishedResultsView (D3-4)** — แสดงหลังประกาศผล (MVP); live mid-day turnout เลื่อน Phase 2
5. **SSE (D3-5)** — push อัปเดต real-time (ตามแนว election-admin monitor)
6. **Read scalability (D3-6)** — Redis cache-aside + invalidate on publish + `Cache-Control` (CDN/edge)
7. **Eventually consistent (D3-8)** — expose `publishedAt`/`lastUpdatedAt`; ยังไม่ publish = ไม่แสดง (fail-closed)
8. **Identity-free public payload (D3-9)** — whitelist เฉพาะ aggregate + verification refs; ไม่มี PII/เนื้อหาบัตร/voteToken

## Traceability

| Requirement | Component(s) | API/Mechanism | Data Entity | Status |
|---|---|---|---|---|
| US-022 (ผล real-time สาธารณะ + turnout, ไม่ต้อง login) | PublicResultsProjector, GetDashboardResults, RefreshResultsProjection, SubscribeResultsStream, ResultsPublishedConsumer, SSE publisher, DashboardController, Next.js page | GET /dashboard/{id}/results, GET /dashboard/{id}/stream (SSE); consume counting.results.published + ResultsQueryPort | DashboardResults | ✅ Covered |
| US-023 (แผนที่ กทม./เปรียบเทียบครั้งก่อน) | — | — | — | ⚠️ Deferred (Phase 2, Low — D3-1; ต้องมีชุดข้อมูลครั้งก่อน + geo layer) |
| US-024 (export CSV/JSON) | — | — | — | ⚠️ Deferred (Phase 2, Low — D3-1; whitelist เดียวกับ public view, PDPA-safe) |

### Coverage Summary
- **Requirements covered**: 1/1 ในขอบเขต (US-022); US-023/US-024 deferred โดยตั้งใจ (Phase 2)
- **Reverse check**: ทุก component map กับ US-022 — ไม่มี component ลอย
- **Consumes**: counting-results `counting.results.published` + `ResultsQueryPort`

## Open Questions & Risks
| # | Risk | Impact | Status |
|---|------|--------|--------|
| 1 | SSE fan-out แบบ multi-instance — แต่ละ instance refresh จาก event เอง (broadcast เฉพาะ subscriber ของ instance นั้น). วันเลือกตั้ง scale หลาย instance อาจต้อง Redis pub/sub | Medium | Open (MVP: per-instance refresh+broadcast เพียงพอ เพราะทุก instance รับ event เดียวกัน; ยกระดับ Redis pub/sub ภายหลังถ้าจำเป็น) |
| 2 | "real-time ระหว่างนับ" (US-022.2 turnout) — counting เป็น batch หลังปิดหีบ; MVP แสดง turnout จากผลที่ประกาศแล้ว (D3-4) | Low | Documented scope decision (live turnout = Phase 2 ผ่าน election-admin metrics) |
| 3 | Cache staleness vs CDN — ตั้ง max-age สั้น + invalidate on publish; ผลเปลี่ยนไม่บ่อยหลัง publish | Low | Mitigated (short max-age + stale-while-revalidate) |

## Detailed Specifications
- [Components](design/components.md)
- [Data Model](design/data-model.md)
- [API Specification](design/api-spec.md)
- [Correctness Properties](design/correctness.md)

> NFR, testing architecture, repo structure, conventions: สืบทอดจาก foundation (`units/foundation/design/*`, `.kiro/steering/*`)

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md (FR-08, NFR Usability/Accessibility) | Requirements | US-022/US-023/US-024 |
| units/counting-results/design/* (ResultsQueryPort, counting.results.published, PublishedResultsView) | Upstream contract | projection source, consumer |
| units/election-admin/design/* (monitor SSE pattern) | Reference | SSE transport, live turnout (Phase 2) |
| units/foundation/design/* (EventBus/Outbox, CacheStore, integration counting.results.published → public-dashboard) | Shared conventions/contracts | ทุกส่วน |
