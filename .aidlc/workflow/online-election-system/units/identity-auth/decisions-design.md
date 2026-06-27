# Design Decisions (D3) — Unit: identity-auth

## Context Summary
- **Unit**: identity-auth — ยืนยันตัวตนผู้ลงคะแนนด้วย Digital ID (ThaiD/NDID) + OTP, account lockout (US-005, US-006)
- **Inherited from foundation** (ไม่ถามซ้ำ): TS/NestJS, Clean Architecture (domain/application/infrastructure/interface), PostgreSQL/Prisma, REST+OpenAPI envelope, RBAC, OAuth2/OIDC + internal JWT, Redis cache, KMS/Secrets, testing stack (Vitest/Testcontainers/Playwright/fast-check), DigitalIdPort ACL (มีใน shared-types แล้ว)
- **คำถามด้านล่างเฉพาะการตัดสินใจของ unit นี้** ที่ยังไม่ถูก settle โดย foundation

---

## Decision Questions

### D3-1: OIDC flow
**Question**: ใช้ OIDC flow แบบใดกับ ThaiD/NDID?
- 1) Authorization Code + PKCE (ปลอดภัยสุดสำหรับ web, กัน code interception) **(Recommended)**
- 2) Authorization Code (ไม่มี PKCE)
- 3) Implicit flow
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-2: ที่จัดเก็บสถานะ OTP + อายุ OTP
**Question**: เก็บ OTP challenge/attempt state ที่ไหน และอายุเท่าไร?
- 1) Redis (TTL-based, เร็ว, เหมาะกับ peak) — OTP อายุ ~5 นาที **(Recommended)**
- 2) PostgreSQL (durable แต่ช้ากว่า)
- 3) In-memory (ไม่เหมาะ production)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-3: นโยบาย account lockout (US-006)
**Question**: เกณฑ์ล็อกบัญชีเมื่อยืนยัน OTP ผิด?
- 1) ผิดเกิน 5 ครั้ง → ล็อก 15 นาที (sliding) **(Recommended)**
- 2) ผิดเกิน 3 ครั้ง → ล็อก 30 นาที
- 3) ผิดเกิน 5 ครั้ง → ล็อกถาวรจนเจ้าหน้าที่ปลด
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-4: ที่จัดเก็บสถานะ lockout
**Question**: เก็บ lockout counter/state ที่ไหน?
- 1) Redis (TTL = ระยะเวลาล็อก, atomic incr) **(Recommended)**
- 2) PostgreSQL (audit ได้ง่าย)
- 3) ทั้งสอง (Redis runtime + บันทึกเหตุการณ์ลง audit)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-5: อายุ session JWT ภายใน + การต่ออายุ
**Question**: อายุ internal session JWT หลังยืนยันตัวตนสำเร็จ?
- 1) สั้น (~15 นาที) ไม่มี refresh — บังคับยืนยันใหม่ถ้าหมดอายุ (เหมาะ flow ลงคะแนนสั้น ปลอดภัยสูง) **(Recommended)**
- 2) ปานกลาง (~60 นาที) + refresh token
- 3) ยาว (หลายชั่วโมง)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-6: ขอบเขตการยืนยันตัวตนต่อการลงคะแนน (step-up)
**Question**: ต้องยืนยัน OTP ตอนไหน?
- 1) ยืนยัน Digital ID + OTP หนึ่งครั้งต่อ session ก่อนเข้าสู่การลงคะแนน **(Recommended)**
- 2) ยืนยันซ้ำ (step-up) อีกครั้งก่อนกดส่งบัตร
- 3) Other (please specify): _______

**Answer**: 1

---

### D3-7: Correctness & Property-Based Testing (MANDATORY)
**Question**: invariant ใดของ identity-auth ที่ควรพิสูจน์ด้วย property-based test?
- 1) Lockout monotonicity (ยืนยันผิดสะสมถึงเกณฑ์ต้องล็อกเสมอ) + OTP single-use (OTP ที่ใช้แล้ว/หมดอายุต้องใช้ซ้ำไม่ได้) **(Recommended)**
- 2) เฉพาะ lockout monotonicity
- 3) ไม่ทำ PBT สำหรับ unit นี้ (พึ่ง unit/integration tests)
- 4) Other (please specify): _______

**Answer**: 1

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
- D3-1 OIDC Flow: Authorization Code + PKCE
- D3-2 OTP Storage/TTL: Redis, TTL ~5 นาที
- D3-3 Lockout Policy: ผิดเกิน 5 ครั้ง → ล็อก 15 นาที (sliding)
- D3-4 Lockout State Storage: Redis (atomic incr + TTL) + บันทึกเหตุการณ์ลง audit
- D3-5 Session JWT Lifetime: สั้น ~15 นาที ไม่มี refresh
- D3-6 Auth Step-up Scope: ยืนยัน Digital ID + OTP หนึ่งครั้งต่อ session
- D3-7 PBT Properties: Lockout monotonicity + OTP single-use

---

## Validation Notes
- ✅ สอดคล้องกับ foundation (Redis/JWT/OIDC/audit ทั้งหมด reuse จาก foundation adapters)
- ✅ AccountLocked event จะถูก route เข้า audit (foundation AuditEventSubscriber)
- ℹ️ D3-4 บันทึกเหตุการณ์ล็อกลง audit เพิ่มเติมจาก Redis runtime state
- D3-7 PBT Properties: 

---

**Instructions**: กรอกคำตอบด้านบนแล้วตอบว่า "done" หรือพิมพ์ "use recommendations"
