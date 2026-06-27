# Tasks — Unit: public-dashboard

## Summary
- **Total Tasks**: 11 tasks ใน 6 phases
- **Execution Waves**: 5 waves
- **Strategy**: แตกตาม Clean Architecture layer (domain → application → infrastructure → interface → web)
- **Testing Approach**: Hybrid TDD (TDD pure domain P-PD1/P-PD2 + idempotency P-PD3; test-after adapters/controller/web)
- **Scope**: US-022 เท่านั้น (US-023/US-024 deferred Phase 2)
- **Derived from**: public-dashboard design (components, data-model, api-spec, correctness)

## Task Phases

- [x] 1. Domain — Public results read model (pure TS)
  - [x] 1.1 (TDD) Value object `PublicResultsView` + domain service `PublicResultsProjector` (map source → public view, whitelist identity-free) + PBT P-PD1 (projection fidelity) + P-PD2 (public-payload secrecy)
    - **Deps**: counting-results PublishedResultsView shape | **Ref**: components.md — Domain; correctness.md — P-PD1/P-PD2

- [x] 2. Application — Use cases + ports (pure TS)
  - [x] 2.1 Ports: consumed `ResultsQuerySourcePort` (counting-results), `ResultsProjectionRepository` (durable), `ResultsProjectionCache` (Redis), `ResultsStreamPublisher` (SSE broadcast)
    - **Deps**: 1.1 | **Ref**: components.md — Application (Ports)
  - [x] 2.2 Use cases: `GetDashboardResults` (cache→durable, fail-closed 404), `RefreshResultsProjection` (project→persist→invalidate/warm cache→publish stream; idempotent), `SubscribeResultsStream` + tests (fakes) + PBT P-PD3 (refresh/consumer idempotency)
    - **Deps**: 2.1 | **Ref**: components.md; api-spec.md; correctness.md — P-PD3

- [x] 3. Infrastructure — persistence, cache & migration
  - [x] 3.1 Prisma schema `DashboardResults` (unique(electionId)) + migration + `PrismaDashboardProjectionRepository` (upsert via UnitOfWork, identity-free)
    - **Deps**: 2.1 | **Ref**: data-model.md — Entities, Migration
  - [x] 3.2 `RedisDashboardProjectionCache` (cache-aside ผ่าน foundation CacheStore; TTL + invalidate-on-publish)
    - **Deps**: 2.1 | **Ref**: data-model.md — Redis; components.md — Infrastructure
  - [x] 3.3 (Integration) Testcontainers Postgres+Redis: projection upsert idempotent + cache invalidate/warm round-trip
    - **Deps**: 3.1, 3.2 | **Ref**: data-model.md; correctness.md — P-PD3

- [x] 4. Infrastructure — cross-unit binding, event consumer & SSE
  - [x] 4.1 `CountingResultsQueryBinding` (implement `ResultsQuerySourcePort` โดย wrap counting-results `RESULTS_QUERY_PORT`) + contract test
    - **Deps**: 2.1 | **Ref**: components.md — Infrastructure; api-spec.md — Consumed Ports
  - [x] 4.2 `ResultsPublishedConsumer` (subscribe `counting.results.published` idempotent ผ่าน ProcessedEventRegistry → `RefreshResultsProjection`) + `SseResultsStreamPublisher` (implement `ResultsStreamPublisher`) + behaviour tests
    - **Deps**: 2.2 | **Ref**: components.md; api-spec.md — Events

- [x] 5. Interface — HTTP + module
  - [x] 5.1 `DashboardController`: GET `/dashboard/{electionId}/results` (public + `Cache-Control`, 404 ก่อน publish), GET `/dashboard/{electionId}/stream` (SSE: snapshot+updates+heartbeat) + zod DTO + `PublicDashboardModule` (wire ports→adapters, import counting-results module instance สำหรับ RESULTS_QUERY_PORT, consumer lifecycle, durable ProcessedEventRegistry) + register ใน AppModule
    - **Deps**: 2.2, 3.1, 3.2, 4.1, 4.2 | **Ref**: api-spec.md — Endpoints; components.md — Interface

- [x] 6. Web (apps/web) + E2E
  - [x] 6.1 Next.js public SSR page `/elections/[electionId]/results` — แสดงผู้ว่าฯ + 50 เขต + turnout/no-vote, อัปเดตผ่าน SSE client; **WCAG 2.1 AA** (semantic HTML, keyboard, high-contrast, ปรับขนาดฟอนต์, screen-reader labels, ระบุ publishedAt/lastUpdatedAt)
    - **Deps**: 5.1 | **Ref**: components.md — Interface (Web); design.md — Frontend
  - [x] 6.2 (E2E) Playwright smoke + a11y: ก่อน publish → results 404 (fail-closed); หลัง publish → GET results (per-position/per-district + turnout), SSE push อัปเดต; axe a11y smoke บนหน้า results
    - **Deps**: 6.1 | **Ref**: api-spec.md; correctness.md

## Requirements Coverage
| US | Tasks | Status |
|----|-------|--------|
| US-022 (ผล real-time สาธารณะ + turnout) | 1.1, 2.1, 2.2, 3.1, 3.2, 4.1, 4.2, 5.1, 6.1, 6.2 | ✅ |
| US-023 (แผนที่/เปรียบเทียบ) | — (deferred Phase 2) | ⏸️ |
| US-024 (export) | — (deferred Phase 2) | ⏸️ |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| PublicResultsProjector + PublicResultsView | 1.1 |
| Ports (source/projection-repo/cache/stream) | 2.1 |
| Use cases GetDashboardResults/RefreshResultsProjection/SubscribeResultsStream | 2.2 |
| DashboardResults schema + migration + repo | 3.1 |
| Redis cache (cache-aside) | 3.2 |
| CountingResultsQueryBinding | 4.1 |
| ResultsPublishedConsumer + SSE publisher | 4.2 |
| DashboardController + module | 5.1 |
| Next.js public page (WCAG 2.1 AA) | 6.1 |

## Testing Coverage
- **Unit**: 2.2
- **PBT**: 1.1 (P-PD1, P-PD2), 2.2 (P-PD3)
- **Integration**: 3.3 (Postgres+Redis — projection idempotency + cache)
- **Contract**: 4.1 (ResultsQuerySourcePort over counting-results RESULTS_QUERY_PORT)
- **Behaviour**: 4.2 (event consumer idempotent)
- **E2E + a11y**: 6.2 (full publish→results→SSE + fail-closed + axe)

## Definition of Done
- Clean Architecture boundaries ผ่าน ESLint (domain/application pure)
- PBT P-PD1, P-PD2, P-PD3 ผ่าน
- typecheck + lint + build ผ่าน
- migration ใช้ได้ (1 ตาราง) + integration (Postgres+Redis) ผ่าน
- consume `counting.results.published` idempotent + projection ตรงกับ counting-results source
- public payload identity-free (ไม่มี PII/เนื้อหาบัตร/voteToken) — P-PD2 + E2E ยืนยัน
- fail-closed ก่อน publish (results 404) ทำงานจริง
- หน้าเว็บ public ใช้งานได้ + a11y smoke (axe) ผ่าน; existing API/tests อื่นยังเขียว (backward-compatible — register module เพิ่มเท่านั้น)

## Execution Waves
| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (domain) | counting-results PublishedResultsView (contract) |
| 2 | P2 (application) | P1 |
| 3 | P3 (persistence/cache/migration), P4 (binding/consumer/SSE) | P2 |
| 4 | P5 (interface + module) | P3, P4 |
| 5 | P6 (web + E2E) | P5 |

### File Ownership
- P1 → `apps/api/src/modules/public-dashboard/domain/**`
- P2 → `apps/api/src/modules/public-dashboard/application/**`
- P3 → `apps/api/src/modules/public-dashboard/infrastructure/{persistence,cache}/**`, `prisma/schema.prisma` (+ migration)
- P4 → `apps/api/src/modules/public-dashboard/infrastructure/{bindings,messaging}/**`
- P5 → `apps/api/src/modules/public-dashboard/interface/**`, `.../public-dashboard.module.ts`, `apps/api/src/app.module.ts` (register)
- P6 → `apps/web/**` (public results page + SSE client), `apps/api/test/e2e/**`

## Notes
- unit นี้เป็น read-side/consumer — projection เป็น pure mapping (property-test ก่อน, D4-2)
- consume counting-results ผ่าน provided `RESULTS_QUERY_PORT` + subscribe `counting.results.published` (at-least-once → idempotent, P-PD3)
- public endpoint cacheable (Cache-Control) + Redis cache-aside; invalidate เมื่อ publish (D3-6)
- ผลที่ยังไม่ publish = ไม่แสดง (fail-closed, D3-8); ทุก payload identity-free (D3-9)
- US-023/US-024 (Phase 2) — projection/endpoint ออกแบบเผื่อขยาย แต่ไม่อยู่ใน task รอบนี้
