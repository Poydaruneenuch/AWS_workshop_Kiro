# Tasks Decisions (D4) — Unit: election-admin

## Context Summary
- **Unit**: election-admin — 3 stories, 4 components, 7 REST + 1 SSE, 3 Prisma entities ใหม่
- **Inherited from foundation**: testing stack, Clean Architecture, CI/CD เลื่อน
- **Design**: on-request time check + scheduler; SSE monitor; Redis metrics; emergency = state+event; PBT P-EA1/P-EA2

---

## Decision Questions

### D4-1: แนวทางการพัฒนา/ทดสอบ
- 1) Hybrid — TDD สำหรับ PollWindowPolicy/PollSchedule (P-EA1/P-EA2) + test-after สำหรับ repo/scheduler/controller **(Recommended)**
- 2) TDD ทั้งหมด
- 3) Test-after ทั้งหมด
- 4) Other: _______

**Answer**: 

---

### D4-2: ขอบเขต testing
- 1) Unit + PBT + Integration (Testcontainers Postgres + Redis: repo, schedule, metrics) + E2E smoke (configure→open→close; emergency extend) **(Recommended)**
- 2) Unit + PBT + Integration
- 3) Unit + PBT
- 4) Other: _______

**Answer**: 

---

### D4-3: การแตกงาน
- 1) ตาม Clean Architecture layer: domain (Election/PollSchedule/PollWindowPolicy) → application (use cases + ElectionConfigQueryPort) → infrastructure (Prisma repo, scheduler, Redis metrics) → interface (REST + SSE) **(Recommended)**
- 2) ตาม endpoint/story
- 3) Other: _______

**Answer**: 

---

### D4-4: งาน migration
- 1) รวมงาน Prisma migration (Election/Candidate/PollSchedule + enums) ในเฟส infrastructure **(Recommended)**
- 2) แยกเป็น task migration ก่อนเริ่ม
- 3) Other: _______

**Answer**: 

---

### D4-5: การทำงานคู่ขนาน
- 1) Waves ตาม layer; เปิดคู่ขนานเฉพาะ adapters อิสระ (scheduler / metrics / repo) **(Recommended)**
- 2) Sequential ทั้งหมด
- 3) Other: _______

**Answer**: 

---

## Decisions Summary
- D4-1 Approach: Hybrid (TDD สำหรับ PollWindowPolicy/PollSchedule + test-after adapters/controller)
- D4-2 Testing Scope: Unit + PBT + Integration (Testcontainers Postgres+Redis) + E2E smoke
- D4-3 Breakdown: ตาม Clean Architecture layer (domain → application → infrastructure → interface)
- D4-4 Migration: รวมงาน Prisma migration ในเฟส infrastructure
- D4-5 Parallel: Waves ตาม layer; adapters อิสระคู่ขนานได้

---

**Instructions**: กรอกคำตอบแล้วตอบ "done" หรือ "use recommendations"
