# Components — Unit: public-dashboard

## Overview
public-dashboard เป็น NestJS module ตาม Clean Architecture (domain → application → infrastructure → interface) reuse cross-cutting จาก foundation (EventBus, CacheStore/Redis, UnitOfWork/Prisma, Logger, ResponseEnvelope/GlobalExceptionFilter) + หน้าเว็บ public บน Next.js (`apps/web`). รับผิดชอบ **แสดงผลคะแนนสาธารณะแบบ real-time โดยไม่ต้อง login** (US-022): ผู้ว่าฯ รวม กทม. + สก. 50 เขต + turnout/no-vote + verification refs.

unit นี้เป็น **read-side / consumer เท่านั้น** — ไม่เป็นเจ้าของผลคะแนนจริง (counting-results เป็นเจ้าของ). มันสร้าง **read model (projection)** จาก event `counting.results.published` + ดึงผ่าน provided `ResultsQueryPort` ของ counting-results แล้ว serve แบบ cache-aside (D3-3/D3-6).

> ขอบเขต (D3-1): implement **US-022 เท่านั้น**. US-023 (แผนที่/เปรียบเทียบ) + US-024 (export) เลื่อน Phase 2 — ออกแบบ projection/endpoint ให้ขยายได้ แต่ยังไม่ implement.

## Components

### 1. Domain — Public results read model (`modules/public-dashboard/domain`, pure)
- **Purpose**: business rule ของการ "เผยแพร่สาธารณะ" — สร้าง public view ที่ **identity-free** จาก source results และบังคับ secrecy whitelist
- **Exposes**:
  - Value object `PublicResultsView` (snapshot สาธารณะ: governor + districts[] + turnout + noVote + verification.merkleRoot + publishedAt + lastUpdatedAt) — โครงสร้างเดียวกับที่ serve ออก API
  - Domain service (pure) `PublicResultsProjector` — map source `PublishedResultsSource` → `PublicResultsView` โดย **whitelist เฉพาะ field สาธารณะ** (ตัด PII/เนื้อหาบัตร/voteToken/identity ออกถ้ามี) — รับประกัน P-PD2
  - (ไม่มี domain event — unit นี้เป็น consumer เท่านั้น)
- **Consumes**: foundation domain primitives (Result/AppError)
- **Key decisions**: 1) projection เป็น pure mapping → property-test ได้ (P-PD1/P-PD2); 2) ผลที่ยังไม่ publish = ไม่มี view (fail-closed, D3-8)

### 2. Application — Use cases + ports (`modules/public-dashboard/application`, pure)
- **Use cases**:
  - `GetDashboardResults` (US-022.1): อ่าน projection (cache → durable → ถ้าไม่มีคืน NotFound/`ResultsNotAvailableError`); fail-closed เมื่อยังไม่ publish
  - `RefreshResultsProjection` (US-022.3): triggered โดย consumer เมื่อ `counting.results.published` — ดึง source ผ่าน `ResultsQuerySourcePort` → `PublicResultsProjector` → persist projection (durable) → invalidate/warm cache → notify stream
  - `SubscribeResultsStream` (US-022.1/US-022.3): คืน snapshot ปัจจุบัน + stream การอัปเดต (สำหรับ SSE)
- **Ports**:
  - consumed: `ResultsQuerySourcePort` (counting-results `ResultsQueryPort` — `getPublishedResults`), `ResultsProjectionRepository` (durable projection store), `ResultsProjectionCache` (Redis cache-aside), `ResultsStreamPublisher` (broadcast snapshot ใหม่ให้ SSE subscribers)
  - **provided**: (ไม่มี downstream — เป็นปลายทาง)
  - subscribe `counting.results.published`
- **Consumes**: foundation `EventBus`/`Clock`/`Logger`/`UnitOfWork`

### 3. Infrastructure — adapters (`modules/public-dashboard/infrastructure`)
- **CountingResultsQueryBinding** — implement `ResultsQuerySourcePort` โดย wrap counting-results `RESULTS_QUERY_PORT` (sync in-process); map `PublishedResultsView` → domain `PublishedResultsSource`
- **PrismaDashboardProjectionRepository** — implement `ResultsProjectionRepository` (durable read model `DashboardResults`, upsert ต่อ electionId, identity-free)
- **RedisDashboardProjectionCache** — implement `ResultsProjectionCache` (cache-aside ผ่าน foundation CacheStore; TTL + invalidate on publish)
- **ResultsPublishedConsumer** — subscribe `counting.results.published` (idempotent ด้วย ProcessedEventRegistry) → `RefreshResultsProjection`; EventBus lifecycle (onModuleInit/Destroy) — mirror counting-results `PollClosedConsumer`
- **SseResultsStreamPublisher** — implement `ResultsStreamPublisher` (in-process Subject ต่อ instance) + supply SSE stream ให้ controller
- **Key decisions**: cache-aside + invalidate-on-event (D3-6); consumer idempotent (P-PD3); eventually consistent (D3-8)

### 4. Interface — HTTP + Web (`modules/public-dashboard/interface` + `apps/web`)
- **DashboardController** (public, ไม่มี guard):
  - `GET /api/v1/dashboard/{electionId}/results` — public read; `GetDashboardResults`; ตั้ง `Cache-Control` ให้ CDN/edge cache (D3-6); 404 เมื่อยังไม่ publish
  - `GET /api/v1/dashboard/{electionId}/stream` — SSE (`text/event-stream`); ส่ง snapshot ปัจจุบัน + push อัปเดต + heartbeat
- ใช้ foundation ResponseEnvelopeInterceptor (สำหรับ `results`) + GlobalExceptionFilter + ZodValidationPipe
- **Web (apps/web)**: หน้า public Next.js SSR `/elections/[electionId]/results` — แสดงผู้ว่าฯ + 50 เขต + turnout, อัปเดตผ่าน SSE, **WCAG 2.1 AA** (semantic HTML, keyboard, high-contrast, ปรับขนาดฟอนต์, screen-reader labels)

## Interactions
```
[counting-results] --counting.results.published--> [ResultsPublishedConsumer] (idempotent)
     -> RefreshResultsProjection
          -> ResultsQuerySourcePort.getPublishedResults (counting-results RESULTS_QUERY_PORT)
          -> PublicResultsProjector (whitelist identity-free)
          -> ResultsProjectionRepository.save (durable) + ResultsProjectionCache.invalidate/warm
          -> ResultsStreamPublisher.publish(snapshot)

[public/สื่อ] --GET /dashboard/{id}/results--> GetDashboardResults (cache -> durable; 404 ถ้ายังไม่ publish)
[public/สื่อ] --GET /dashboard/{id}/stream--> SubscribeResultsStream -> SSE (snapshot + updates + heartbeat)
[web apps/web] --SSR + SSE--> DashboardController
```

## Out of scope (Phase 2 — ออกแบบเผื่อ ขยายได้)
- US-023 แผนที่ กทม./เปรียบเทียบครั้งก่อน (ต้องมีชุดข้อมูลครั้งก่อน + geo layer)
- US-024 export CSV/JSON (PDPA-safe whitelist เดียวกับ public view)
- live mid-day turnout จาก election-admin metrics (D3-4: MVP ใช้ turnout จากผลที่ประกาศแล้ว)
