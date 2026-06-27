# Decomposition Decisions (D2)

## Context Summary
- **Product**: ระบบเลือกตั้งออนไลน์ (e-Voting) ผู้ว่าฯ กทม. + สก. — Greenfield, scope: new
- **Requirements**: 24 stories ใน 8 functional areas (FA-01..08), 5 user types, 3 integrations
- **Team size**: Medium (4–8)
- **Delivery**: phased (Phase 1 = core voting + audit, Phase 2 = admin ขั้นสูง + dashboard เต็มรูปแบบ)
- **NFR หลัก**: security/ballot secrecy, 500k+ concurrent, 99.99% uptime, WCAG 2.1 AA, PDPA

---

## Decision Questions

### D2-1: ความจำเป็นในการแตก units
**Question**: ควรแตกระบบเป็นหลาย units of work หรือไม่?
- 1) แตกเป็นหลาย units ตาม domain (ระบบใหญ่ มี boundary ชัดเจน) **(Recommended)**
- 2) ทำเป็น single unit เดียวทั้งระบบ
- 3) Other (please specify): _______

**Answer**: 1

---

### D2-2: รูปแบบสถาปัตยกรรม (Architecture Pattern)
**Question**: ภาพรวมสถาปัตยกรรมของระบบควรเป็นแบบใด? (ยังไม่ตัดสิน tech stack — นั่นเป็นงานเฟส design)
- 1) Modular Monolith — แยก module ชัดในโค้ดเดียว deploy ง่าย เหมาะกับทีมขนาดกลาง **(Recommended)**
- 2) Microservices — แยก service อิสระ scale แยกได้ แต่ซับซ้อนในการดำเนินงาน
- 3) Hybrid — core เป็น monolith, แยกเฉพาะส่วน critical (เช่น crypto/counting) เป็น service
- 4) Other (please specify): _______

**Answer**: 1

---

### D2-3: กลยุทธ์การแตก (Decomposition Strategy)
**Question**: ใช้กลยุทธ์ใดในการแบ่ง units?
- 1) Domain-Driven — แบ่งตาม business domain/bounded context **(Recommended)**
- 2) Layer-Based — แบ่งตาม technical layer
- 3) User Journey-Based — แบ่งตาม workflow ผู้ใช้
- 4) Hybrid
- 5) Other (please specify): _______

**Answer**: 1

---

### D2-4: Foundation / Shared Infrastructure Unit
**Question**: ต้องการ foundation unit สำหรับโครงสร้างพื้นฐานร่วม (repo structure, RBAC/auth scaffolding, error handling, audit logging infra, communication, DB setup) หรือไม่?
- 1) มี foundation unit แยกชัดเจน ทำก่อน unit อื่น **(Recommended)**
- 2) ไม่แยก ให้แต่ละ unit จัดการเอง
- 3) Other (please specify): _______

**Answer**: 1

---

### D2-5: โครงสร้าง units ที่เสนอ
**Question**: เห็นด้วยกับการแบ่ง units ตามที่เสนอด้านล่างหรือไม่? (ดู "Proposed Units")
- 1) เห็นด้วยตามที่เสนอ (9 units) **(Recommended)**
- 2) รวมบาง units เข้าด้วยกัน (โปรดระบุ)
- 3) แยก units เพิ่ม (โปรดระบุ)
- 4) Other (please specify): _______

**Answer**: 1

---

### D2-6: การสื่อสารระหว่าง units (Dependencies)
**Question**: units ควรโต้ตอบกันด้วยรูปแบบใดเป็นหลัก?
- 1) ผสม — synchronous API สำหรับ query/command + domain events สำหรับ side-effect (เช่น audit, bulletin board) **(Recommended)**
- 2) Synchronous API calls เป็นหลัก
- 3) Event-driven เป็นหลัก
- 4) Other (please specify): _______

**Answer**: 1

---

### D2-7: ลำดับการพัฒนา (Development Sequence)
**Question**: ลำดับการพัฒนา units ควรเป็นอย่างไร?
- 1) Foundation → Registration/Identity → Voting/Crypto → Counting/Audit → Admin → Dashboard (ตาม dependency + phased) **(Recommended)**
- 2) ทำทุก unit คู่ขนานหลัง foundation
- 3) Other (please specify): _______

**Answer**: 1

---

### D2-8: โหมดการส่งมอบ (Delivery Mode)
**Question**: ต้องการพัฒนาแบบใด?
- 1) Incremental — ทำทีละ unit (design → tasks → implement) วนจนครบ เหมาะกับ phased delivery **(Recommended)**
- 2) Comprehensive — ออกแบบทั้งระบบรวดเดียว แล้วค่อย implement
- 3) Other (please specify): _______

**Answer**: 1

---

## Proposed Units

> ข้อเสนอเบื้องต้น (Domain-Driven) — ปรับได้ผ่าน D2-5

| # | Unit | Stories | คำอธิบาย | ขึ้นกับ (depends on) |
|---|------|---------|----------|----------------------|
| 0 | **foundation** | — | repo structure, RBAC/auth scaffolding, error handling, audit logging infra, DB/crypto setup, communication patterns | — |
| 1 | **voter-registration** | US-001..004 | ตรวจสอบสิทธิ์ + ลงทะเบียน online + กันลงคะแนนซ้ำ (real-time + fallback). Integration: ทะเบียนราษฎร์, คูหากลาง | foundation |
| 2 | **identity-auth** | US-005, US-006 | ยืนยันตัวตน Digital ID + OTP, account lockout. Integration: ThaiD/NDID | foundation |
| 3 | **ballot-voting** | US-007..010 | แสดงบัตร, review & confirm, receipt, usability/accessibility flow | foundation, identity-auth |
| 4 | **vote-crypto** | US-011, US-012 | E2E encryption, unlinkability, immutable append-only log | foundation, ballot-voting |
| 5 | **counting-results** | US-013..015 | threshold decryption, ผลแยกเขต, individual/universal verifiability | foundation, vote-crypto |
| 6 | **election-admin** | US-019..021 | election event, เปิด-ปิดหีบ, monitor + emergency controls | foundation |
| 7 | **public-dashboard** | US-022..024 | ผล real-time (Phase 1), แผนที่/เปรียบเทียบ/export (Phase 2) | foundation, counting-results |

**Phase 1** (core voting): foundation, voter-registration, identity-auth, ballot-voting, vote-crypto, counting-results, election-admin (พื้นฐาน), public-dashboard (ผล real-time)
**Phase 2** (ส่วนขยาย): election-admin (ขั้นสูง), public-dashboard (แผนที่/เปรียบเทียบ/export)

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
<!-- Auto-populated after user fills answers. One line per decision. -->
- D2-1 Decompose: แตกเป็นหลาย units ตาม domain
- D2-2 Architecture: Modular Monolith
- D2-3 Strategy: Domain-Driven
- D2-4 Foundation Unit: มี foundation unit แยก ทำก่อน
- D2-5 Unit Structure: เห็นด้วยตามที่เสนอ (9 units)
- D2-6 Inter-Unit Comm: ผสม — sync API + domain events
- D2-7 Dev Sequence: Foundation → Registration/Identity → Voting/Crypto → Counting/Audit → Admin → Dashboard
- D2-8 Delivery Mode: Incremental

---

## Validation Notes
- ✅ ไม่พบ circular dependency
- ✅ Modular Monolith เหมาะกับทีม Medium (ไม่เข้าเงื่อนไข Microservices-for-small-team)
- ✅ ไม่มี unit เล็กเกิน (<2 stories) หรือใหญ่เกิน (>15 stories)
- ℹ️ Shared entities (Voter, EncryptedVote, Ballot) จะถูกเป็นเจ้าของ/นิยามใน foundation unit เป็น shared kernel

---

**Instructions**: กรอกคำตอบด้านบนแล้วตอบว่า "done"
