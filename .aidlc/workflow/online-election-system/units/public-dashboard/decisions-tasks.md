# D4 Tasks Decisions — Unit: public-dashboard

## Context Summary
- **Design**: 4 components (Domain projector, Application use cases+ports, Infrastructure adapters, Interface HTTP+Web), 1 entity (`DashboardResults` read model), 2 endpoints (GET results, GET stream SSE), 1 inbound integration (consume `counting.results.published` + counting-results `ResultsQueryPort`)
- **Scope**: US-022 only (US-023/024 deferred Phase 2)
- **Deliverable**: backend API (`apps/api`) + Next.js public SSR page (`apps/web`, WCAG 2.1 AA)
- **PBT**: P-PD1 projection fidelity, P-PD2 public-payload secrecy, P-PD3 refresh/consumer idempotency
- **Testing tools (foundation)**: Vitest, Testcontainers, Playwright, fast-check

> ⚠️ คำถาม D4 เฉพาะ unit นี้

---

## Decision Questions

### D4-1: กลยุทธ์การแตกงาน (task breakdown)
- 1) ตาม Clean Architecture layer (domain → application → infrastructure → interface/web) — สอดคล้อง sibling units **(Recommended)**
- 2) ตาม story/feature (vertical slice)
- 3) ตาม component
- 4) Other: _______

**Answer**: 

---

### D4-2: แนวทาง implement / testing
- 1) Hybrid — TDD สำหรับ pure domain (P-PD1/P-PD2) + idempotency (P-PD3); test-after สำหรับ adapters/controller/web **(Recommended)**
- 2) TDD ทั้งหมด
- 3) Test-after ทั้งหมด
- 4) Other: _______

**Answer**: 

---

### D4-3: ขอบเขตการทดสอบ (test types)
- 1) Unit + PBT (P-PD1/P-PD2/P-PD3) + Integration (Testcontainers Postgres+Redis) + E2E smoke (Playwright) + web a11y smoke (axe) **(Recommended)**
- 2) Unit + PBT + Integration (ไม่มี E2E/a11y)
- 3) Unit + PBT เท่านั้น
- 4) Other: _______

**Answer**: 

---

### D4-4: กลยุทธ์ cross-unit integration (counting-results)
- 1) Binding wrap counting-results `RESULTS_QUERY_PORT` + contract test; subscribe `counting.results.published` แบบ idempotent (ProcessedEventRegistry) + behaviour test **(Recommended)**
- 2) เรียก ResultsQueryPort ตรง ๆ ไม่มี binding/contract test
- 3) Mock counting-results ทั้งหมด (ไม่มี integration จริง)
- 4) Other: _______

**Answer**: 

---

### D4-5: แนวทางส่วน Frontend (apps/web)
- 1) Next.js SSR page + SSE client + a11y (WCAG 2.1 AA) — สร้างหลัง API พร้อม (consume public endpoint) **(Recommended)**
- 2) Frontend ขนานกับ API โดยใช้ mock endpoint
- 3) เลื่อน frontend (API-only ในรอบนี้) — ขัดกับ D3-2
- 4) Other: _______

**Answer**: 

---

### D4-6: ขนาดงานต่อ task (granularity)
- 1) Single-concern ~1–2 วัน (เช่น projector, repo, cache, consumer, controller, web page แยกชิ้น) **(Recommended)**
- 2) Atomic (ย่อยมาก, หลาย task เล็ก)
- 3) Multi-concern (รวมหลายเรื่องต่อ task)
- 4) Other: _______

**Answer**: 

---

### D4-7: การรันแบบขนาน (parallel execution / waves)
- 1) Waves ตาม layer — schema/scaffold ก่อน, adapters (repo/cache/binding/consumer/SSE) ขนานกัน, interface+web+E2E ท้ายสุด **(Recommended)**
- 2) Sequential ล้วน
- 3) Other: _______

**Answer**: 

---

### D4-8: การ migrate ฐานข้อมูล
- 1) Prisma migration (1 ตาราง `DashboardResults` + unique(electionId)) ภายใน phase infrastructure + integration test (Testcontainers) **(Recommended)**
- 2) แยก phase migration ต่างหาก
- 3) Other: _______

**Answer**: 

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
- D4-1 Breakdown: By Clean Architecture layer (domain → application → infrastructure → interface/web)
- D4-2 Approach: Hybrid TDD (TDD pure domain P-PD1/P-PD2 + idempotency P-PD3; test-after adapters/controller/web)
- D4-3 Testing Scope: Unit + PBT (P-PD1/P-PD2/P-PD3) + Integration (Testcontainers Postgres+Redis) + E2E smoke (Playwright) + web a11y smoke (axe)
- D4-4 Cross-unit Integration: Binding over counting-results RESULTS_QUERY_PORT + contract test; subscribe counting.results.published idempotent (ProcessedEventRegistry) + behaviour test
- D4-5 Frontend: Next.js SSR public page + SSE client + a11y (WCAG 2.1 AA), built after API
- D4-6 Granularity: Single-concern ~1–2 days
- D4-7 Parallel Execution: Waves by layer (schema/scaffold first, adapters parallel, interface+web+E2E last)
- D4-8 Migration: Prisma migration (1 table DashboardResults + unique(electionId)) within infrastructure phase + integration test

---

## Validation Notes
- ✅ ไม่พบ conflict — testing frameworks (Vitest/Testcontainers/Playwright/fast-check) มี test tasks รองรับครบ; DB มี migration task; ไม่มี cloud/CI-CD ใน scope (deferred ตาม foundation); task count เล็ก (~13) เหมาะกับ team medium
- (filled with recommendations)
