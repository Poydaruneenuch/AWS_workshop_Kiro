# Tasks Decisions (D4) — Unit: identity-auth

## Context Summary
- **Unit**: identity-auth — 2 stories (US-005, US-006), 4 components, 4 endpoints
- **Inherited from foundation** (ไม่ถามซ้ำ): testing stack (Vitest/Testcontainers/Playwright/fast-check), Clean Architecture, CI/CD เลื่อน, mode dispatch
- **Design**: OIDC+PKCE, OTP ใน Redis, lockout pure policy, session JWT 15min, PBT P-IA1/P-IA2

---

## Decision Questions

### D4-1: แนวทางการพัฒนา/ทดสอบ
**Question**: ใช้แนวทางใด?
- 1) Hybrid — TDD สำหรับ logic สำคัญ (LockoutPolicy, OTP single-use) + test-after สำหรับ adapters/controller **(Recommended)**
- 2) TDD ทั้งหมด
- 3) Test-after ทั้งหมด
- 4) Other: _______

**Answer**: 1 (use recommendation)

---

### D4-2: ขอบเขต testing ของ unit
**Question**: รวม test ประเภทใด?
- 1) Unit + PBT (P-IA1/P-IA2) + Integration (Redis Testcontainers + OIDC/OTP mock) + E2E smoke (login flow) **(Recommended)**
- 2) Unit + PBT + Integration
- 3) Unit + PBT เท่านั้น
- 4) Other: _______

**Answer**: 

---

### D4-3: การจัดการ external (NDID) ระหว่างพัฒนา
**Question**: ทำ adapter NDID จริงเลย หรือใช้ mock ก่อน?
- 1) Implement ตาม DigitalIdPort + ใช้ InMemoryDigitalId (foundation) สำหรับ dev/test; NdidDigitalIdAdapter เป็น stub พร้อมต่อ spec จริงภายหลัง **(Recommended)**
- 2) Implement NdidDigitalIdAdapter เต็มทันที (ต้องมี spec จริง)
- 3) Other: _______

**Answer**: 

---

### D4-4: ลำดับ/การแตกงาน
**Question**: แตกงานอย่างไร?
- 1) ตาม Clean Architecture layer: domain (LockoutPolicy/AuthSession) → application use cases → infrastructure adapters → interface controller **(Recommended)**
- 2) ตาม endpoint
- 3) Other: _______

**Answer**: 

---

### D4-5: การทำงานคู่ขนาน
**Question**: unit เล็ก (2 stories) — รันแบบใด?
- 1) ส่วนใหญ่ sequential ตาม dependency layer; เปิดคู่ขนานเฉพาะ adapters ที่อิสระ **(Recommended)**
- 2) Sequential ทั้งหมด
- 3) Other: _______

**Answer**: 

---

## Decisions Summary
- D4-1 Approach: Hybrid (TDD logic สำคัญ + test-after adapters/controller)
- D4-2 Testing Scope: Unit + PBT (P-IA1/P-IA2) + Integration (Redis Testcontainers + mock) + E2E smoke
- D4-3 NDID Strategy: ตาม DigitalIdPort + InMemoryDigitalId สำหรับ dev/test; NdidDigitalIdAdapter เป็น stub
- D4-4 Breakdown: ตาม Clean Architecture layer (domain → application → infrastructure → interface)
- D4-5 Parallel: ส่วนใหญ่ sequential ตาม layer; adapters อิสระคู่ขนานได้

---

**Instructions**: กรอกคำตอบแล้วตอบ "done" หรือ "use recommendations"
