# Tasks Decisions (D4) — Unit: foundation

## Context Summary
- **Unit**: foundation (infrastructure, no business stories) — สร้าง scaffolding + cross-cutting ที่ทุก unit ใช้
- **Design**: 11 components, 6 shared/cross-cutting entities, 2 endpoints + conventions, 3 external ACL patterns
- **Stack**: TS/NestJS + Next.js, PostgreSQL/Prisma, Redis, AWS (KMS/Secrets); Clean Architecture บังคับ
- **Testing**: Vitest + Testcontainers + Playwright + fast-check (PBT)
- **Note**: CI/CD + IaC เลื่อน (D3-12) → ช่วงแรก setup แบบ manual/local (docker-compose)

---

## Decision Questions

### D4-1: กลยุทธ์การแตกงาน (Task Breakdown)
**Question**: แตกงานของ foundation อย่างไร?
- 1) ตาม component/layer ของ Clean Architecture (core domain → ports → adapters → interface) **(Recommended)**
- 2) ตาม technical concern (auth, db, events, ...) แบบ flat
- 3) งานใหญ่ก้อนเดียว setup ทั้งหมด
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-2: แนวทางการพัฒนา/ทดสอบ (Implementation Approach)
**Question**: ใช้แนวทางใดในการเขียนโค้ด+เทส?
- 1) Hybrid — TDD สำหรับส่วน logic สำคัญ (audit chain, outbox, RBAC) + test-after สำหรับ scaffolding **(Recommended)**
- 2) TDD ทั้งหมด
- 3) Test-after ทั้งหมด
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-3: ลำดับความสำคัญของ component
**Question**: สร้าง component ใดก่อน?
- 1) Monorepo scaffold → domain primitives + ports → persistence/UoW → auth/RBAC → errors/logging → events+outbox → audit → crypto/secrets → cache → web shell **(Recommended)**
- 2) สร้าง persistence + auth ก่อน แล้วที่เหลือคู่ขนาน
- 3) ลำดับอื่น (โปรดระบุ)
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-4: กลยุทธ์จัดการ external dependency ระหว่างพัฒนา
**Question**: จัดการ external systems (ทะเบียนราษฎร์, ThaiD/NDID, คูหากลาง) อย่างไรในช่วง dev?
- 1) สร้าง ACL port + mock/stub adapter ไว้ก่อน (จริงต่อทีหลังเมื่อได้ spec) **(Recommended)**
- 2) รอ spec จริงก่อนค่อยทำ
- 3) ข้ามไปก่อน
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-5: ขอบเขต testing ใน foundation
**Question**: รวม test ประเภทใดในงาน foundation?
- 1) Unit + Integration (Testcontainers) + PBT + E2E smoke (health/auth/a11y) **(Recommended)**
- 2) Unit + Integration เท่านั้น
- 3) Unit เท่านั้น
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-6: ขนาดงานต่อ task (Granularity)
**Question**: ขนาดของแต่ละ task?
- 1) Single-concern ขนาด ~1-2 วัน (เช่น "สร้าง Audit Writer + tests") **(Recommended)**
- 2) Atomic ย่อยมาก (หลาย task เล็ก)
- 3) Multi-concern ก้อนใหญ่
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-7: การทำงานคู่ขนาน (Parallel Execution)
**Question**: รันงานแบบใด (ทีม Medium 4-8)?
- 1) แบ่งเป็น waves — scaffold ก่อน (sequential), แล้ว adapters คู่ขนานได้ **(Recommended)**
- 2) Sequential ทั้งหมด
- 3) Parallel มากที่สุด
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-8: งาน Infrastructure/Deploy
**Question**: foundation จะรวมงาน infra/deploy แค่ไหน (CI/CD เลื่อนตาม D3-12)?
- 1) เฉพาะ local dev infra (docker-compose: Postgres+Redis) + DB migration setup; IaC/CI-CD เลื่อนไปเฟส deploy **(Recommended)**
- 2) รวม IaC (AWS CDK) baseline ตั้งแต่ตอนนี้
- 3) ไม่รวมงาน infra ใด ๆ
- 4) Other (please specify): _______

**Answer**: 1

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
- D4-1 Breakdown: ตาม component/layer ของ Clean Architecture
- D4-2 Approach: Hybrid (TDD ส่วน logic สำคัญ + test-after scaffolding)
- D4-3 Component Priority: scaffold → domain/ports → persistence → auth → errors/logging → events+outbox → audit → crypto/secrets → cache → web shell
- D4-4 External Dep Strategy: ACL port + mock/stub adapter ก่อน
- D4-5 Testing Scope: Unit + Integration (Testcontainers) + PBT + E2E smoke
- D4-6 Granularity: Single-concern ~1-2 วัน
- D4-7 Parallel Execution: Waves (scaffold sequential → adapters parallel)
- D4-8 Infra/Deploy: local dev infra (docker-compose) + DB migration; IaC/CI-CD เลื่อน

---

## Validation Notes
- ✅ Testing ครบ (unit/integration/PBT/E2E smoke) — ไม่มีปัญหา framework-without-tasks
- ✅ DB+Prisma → รวมงาน migration setup
- ✅ CI/CD เลื่อนสอดคล้องกับ D3-12 (ไม่คาดหวัง pipeline tasks ในเฟสนี้)
- ✅ Task count เหมาะกับทีม Medium + waves (parallel adapters)

---

**Instructions**: กรอกคำตอบด้านบนแล้วตอบว่า "done"
