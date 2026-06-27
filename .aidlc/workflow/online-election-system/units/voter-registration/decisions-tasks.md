# Tasks Decisions (D4) — Unit: voter-registration

## Context Summary
- **Unit**: voter-registration — 4 stories, 4 components, 4 REST + 1 internal sync port, 3 Prisma entities ใหม่ + 1 event consumer + 1 scheduler
- **Inherited from foundation**: testing stack (Vitest/Testcontainers/Playwright/fast-check), Clean Architecture, ACL pattern, CI/CD เลื่อน
- **Design (D3)**: stub ACL + contract test; cache non-PII; timeout 2s → fallback pending; VoteCastStatus state machine; กันซ้ำด้วย DB unique constraint + idempotent; reconcile = scheduled + manual; idempotent consumer ของ crypto.vote.submitted; PBT P-VR1/P-VR2/P-VR3

---

## Decision Questions

### D4-1: แนวทางการพัฒนา/ทดสอบ
**Question**: ใช้แนวทาง TDD หรือ test-after?
- 1) Hybrid — TDD สำหรับ pure domain (VoteCastStatus state machine, ReconciliationPolicy, EligibilityRules, RegistrationWindow → P-VR1/P-VR2/P-VR3) + test-after สำหรับ repo/adapter/scheduler/controller **(Recommended)**
- 2) TDD ทั้งหมด
- 3) Test-after ทั้งหมด
- 4) Other: _______

**Answer**: 1) Hybrid

---

### D4-2: ขอบเขต testing
**Question**: รวม test ประเภทใดบ้าง?
- 1) Unit + PBT + Integration (Testcontainers Postgres+Redis: repo unique-constraint, cache, reconcile) + contract test (ACL stub) + E2E smoke (check eligibility → register) **(Recommended)**
- 2) Unit + PBT + Integration + contract test
- 3) Unit + PBT
- 4) Other: _______

**Answer**: 1) Unit + PBT + Integration + contract test + E2E smoke

---

### D4-3: การแตกงาน
**Question**: แตกงานตามแกนใด?
- 1) ตาม Clean Architecture layer: domain (eligibility/registration/vote-cast + pure rules) → application (5 use cases + ports) → infrastructure (stub ACL, Prisma repos, cache, scheduler, event handler) → interface (REST + admin) **(Recommended)**
- 2) ตาม story/endpoint
- 3) Other: _______

**Answer**: 1) ตาม Clean Architecture layer

---

### D4-4: งาน migration
**Question**: จัดงาน Prisma migration อย่างไร?
- 1) รวมงาน Prisma migration (OnlineRegistration/VoteCastStatus/RegistrationWindow + enums + unique constraints) ในเฟส infrastructure **(Recommended)**
- 2) แยกเป็น task migration ก่อนเริ่ม
- 3) Other: _______

**Answer**: 1) รวมงาน Prisma migration ในเฟส infrastructure

---

### D4-5: External integration ระหว่าง dev (US-003/004)
**Question**: จัดการ external dependency (ทะเบียนราษฎร์/คูหากลาง) ที่ยังไม่มี spec จริงอย่างไรในงาน?
- 1) สร้าง stub adapter ที่ implement port + contract test กำหนด shape ไว้ก่อน (ตาม D3-1); ทดสอบ fallback/timeout ด้วย stub ที่จำลอง delay/error **(Recommended)**
- 2) ใช้ WireMock/nock จำลอง HTTP จริง
- 3) เลื่องาน integration ออกไป
- 4) Other: _______

**Answer**: 1) Stub adapter + contract test + จำลอง delay/error

---

### D4-6: การทำงานคู่ขนาน
**Question**: รันงานแบบใด?
- 1) Waves ตาม layer; เปิดคู่ขนานเฉพาะ adapters อิสระ (stub ACL / Prisma repos / cache / scheduler / event handler) **(Recommended)**
- 2) Sequential ทั้งหมด
- 3) Other: _______

**Answer**: 1) Waves ตาม layer; adapters อิสระคู่ขนานได้

---

## Decisions Summary
<!-- Auto-populated after answers. One line per decision. -->
- D4-1 Approach: Hybrid (TDD สำหรับ pure domain P-VR1/P-VR2/P-VR3 + test-after repo/adapter/scheduler/controller)
- D4-2 TestingScope: Unit + PBT + Integration (Testcontainers Postgres+Redis) + contract test (ACL stub) + E2E smoke
- D4-3 Breakdown: ตาม Clean Architecture layer (domain → application → infrastructure → interface)
- D4-4 Migration: รวมงาน Prisma migration (3 entities + enums + unique constraints) ในเฟส infrastructure
- D4-5 ExternalIntegration: Stub adapter implement port + contract test; ทดสอบ fallback/timeout ด้วย stub จำลอง delay/error
- D4-6 Parallel: Waves ตาม layer; adapters อิสระ (stub ACL/repos/cache/scheduler/event handler) คู่ขนานได้

---

**Instructions**: กรอกคำตอบในช่อง **Answer** แล้วตอบ "done" หรือพิมพ์ "use recommendations"
