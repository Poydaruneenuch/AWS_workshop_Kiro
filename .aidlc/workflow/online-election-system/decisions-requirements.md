# Requirements Decisions (D1)

## Context Summary
- **Product**: ระบบเลือกตั้งออนไลน์ (e-Voting) สำหรับผู้ว่าฯ กทม. และ สก. — Greenfield, scope: new
- **User types (5)**: ประชาชนผู้มีสิทธิ์, ผู้สูงอายุ/ผู้พิการ, เจ้าหน้าที่ กกต., ผู้สังเกตการณ์, สื่อมวลชน
- **8 พื้นที่ฟังก์ชัน**: Registration/Eligibility, Identity Verification, Ballot & Voting, Vote Encryption, Counting & Results, Audit & Transparency, Administration, Public Dashboard
- **Integrations**: ทะเบียนราษฎร์, Digital ID (ThaiD / NDID)
- **NFR หลัก**: security, ballot secrecy/unlinkability, 500k+ concurrent, 99.99% uptime, WCAG 2.1 AA, PDPA, การรับรอง กกต.

---

## Decision Questions

### D1-1: ขอบเขต MVP รุ่นแรก
**Question**: รุ่นแรก (MVP) ควรครอบคลุมแค่ไหน เนื่องจากระบบมี 8 พื้นที่ฟังก์ชันและ NFR ที่หนัก?
- 1) Full product — ครบทั้ง 8 พื้นที่ตั้งแต่รุ่นแรก
- 2) Core voting flow ก่อน — registration + identity + ballot + voting + counting + audit พื้นฐาน แล้วค่อยเสริม dashboard/admin ขั้นสูง **(Recommended)**
- 3) Pilot จำกัด — เฉพาะ flow ลงคะแนน + นับคะแนน เพื่อพิสูจน์แนวคิด crypto ก่อน
- 4) Other (please specify): _______

**Answer**: 1

---

### D1-2: กลุ่มผู้ใช้และ personas
**Question**: ต้องการให้สร้าง personas แยกตามกลุ่มผู้ใช้หรือไม่ (มีกลุ่ม accessibility ที่ความต้องการต่างชัดเจน)?
- 1) สร้าง personas ครบทุกกลุ่ม (5 กลุ่ม) **(Recommended)**
- 2) สร้างเฉพาะกลุ่มหลัก (ผู้ลงคะแนน + เจ้าหน้าที่)
- 3) ไม่ต้องสร้าง personas
- 4) Other (please specify): _______

**Answer**: 1

---

### D1-3: รูปแบบการยืนยันตัวตน (Identity Verification)
**Question**: ระดับการยืนยันตัวตนก่อนลงคะแนนควรเป็นอย่างไร?
- 1) Digital ID (ThaiD/NDID) + OTP เท่านั้น
- 2) Digital ID + OTP + biometric/liveness detection (ตาม requirements เดิม) **(Recommended)**
- 3) Digital ID เท่านั้น (พึ่ง assurance level ของ provider)
- 4) Other (please specify): _______

**Answer**: 1

---

### D1-4: รูปแบบการป้องกันลงคะแนนซ้ำ (Online vs คูหา)
**Question**: ระบบ hybrid ต้องกันลงคะแนนซ้ำระหว่าง online กับคูหา ใช้แนวทางใด?
- 1) ลงทะเบียน online ล่วงหน้า → ตัดชื่อออกจากบัญชีคูหาอัตโนมัติ (ตาม requirements เดิม) **(Recommended)**
- 2) ตรวจสอบ real-time กับระบบคูหากลางในวันเลือกตั้ง
- 3) ทั้งสองอย่างรวมกัน (ลงทะเบียนล่วงหน้า + ตรวจ real-time)
- 4) Other (please specify): _______

**Answer**: 2

---

### D1-5: การตรวจสอบผลโดยผู้ลงคะแนน (Verifiability)
**Question**: ระดับความสามารถในการตรวจสอบของผู้ลงคะแนน (voter verifiability)?
- 1) Individual verifiability — ผู้ลงคะแนน verify ได้ว่า vote ตนถูกนับ + Universal verifiability ของผลรวม **(Recommended)**
- 2) เฉพาะ receipt ยืนยันว่าส่งสำเร็จ (ไม่ verify เนื้อหา)
- 3) Public bulletin board ของ encrypted votes อย่างเดียว
- 4) Other (please specify): _______

**Answer**: 1

---

### D1-6: ลำดับความสำคัญของ Public Dashboard
**Question**: Public Results Dashboard (real-time, แผนที่, เปรียบเทียบครั้งก่อน, export) จำเป็นใน MVP หรือไม่?
- 1) จำเป็นเต็มรูปแบบใน MVP
- 2) MVP แสดงผลรวม real-time พื้นฐาน → แผนที่/เปรียบเทียบ/export เป็นเฟสถัดไป **(Recommended)**
- 3) เลื่อนทั้งหมดไปหลัง core voting เสร็จ
- 4) Other (please specify): _______

**Answer**: 2

---

### D1-7: ขอบเขต compliance ที่ต้องมี story รองรับ
**Question**: requirements ระบุ พ.ร.บ.เลือกตั้ง, การรับรอง กกต., PDPA — ต้องการให้มี user story เฉพาะด้าน compliance/security ชัดเจนหรือไม่?
- 1) สร้าง story เฉพาะด้าน security/privacy/compliance ครบ (audit, PDPA, ballot secrecy) **(Recommended)**
- 2) ผนวก criteria compliance เข้าไปในแต่ละ story ที่เกี่ยวข้อง
- 3) แยกเป็นเฟส compliance ต่างหากภายหลัง
- 4) Other (please specify): _______

**Answer**: 1

---

### D1-8: เป้าหมายด้าน performance/scalability
**Question**: ยืนยันเป้าหมาย NFR ด้านสมรรถนะสำหรับ requirements?
- 1) ตามเอกสารเดิม — 500k+ concurrent, transaction < 5s, 99.99% uptime **(Recommended)**
- 2) ลดเป้าหมายสำหรับ MVP/pilot (เช่น 50k concurrent) แล้วค่อยขยาย
- 3) ยังไม่กำหนดตัวเลข รอเฟส design
- 4) Other (please specify): _______

**Answer**: 1

---

### D1-9: ขนาดทีมพัฒนา
**Question**: มีนักพัฒนากี่คนที่จะทำงานในโปรเจกต์นี้? (ใช้สำหรับ validation ใน D2/D3/DF)
- 1) Solo (1 developer)
- 2) Small team (2–3)
- 3) Medium team (4–8) **(Recommended)**
- 4) Large team (9+)

**Answer**: 3

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
<!-- Auto-populated after user fills answers. One line per decision. -->
- D1-1 MVP Scope: Full product (ครบ 8 พื้นที่) แบบ **phased delivery** — core voting + audit ก่อน แล้วเสริม admin/dashboard ขั้นสูง
- D1-2 Personas: สร้าง personas ครบทุกกลุ่ม (5 กลุ่ม)
- D1-3 Identity Verification: Digital ID (ThaiD/NDID) + OTP เท่านั้น (ยืนยันตัด biometric/liveness)
- D1-4 Double-Vote Prevention: ตรวจสอบ real-time กับระบบคูหากลางในวันเลือกตั้ง (คงไว้)
- D1-5 Verifiability: Individual + Universal verifiability
- D1-6 Public Dashboard Priority: MVP แสดงผลรวม real-time พื้นฐาน → แผนที่/เปรียบเทียบ/export เฟสถัดไป
- D1-7 Compliance Stories: สร้าง story เฉพาะด้าน security/privacy/compliance ครบ
- D1-8 Performance Targets: ตามเอกสารเดิม — 500k+ concurrent, < 5s, 99.99% uptime
- D1-9 Team Size: Medium team (4–8)

---

## Validation Notes
- 🔴 Full product + integration load → **resolved: phased delivery**. ส่งมอบเป็นเฟส (Phase 1: core voting + audit; Phase 2: admin ขั้นสูง + dashboard เต็มรูปแบบ)
- 🟡 Real-time double-vote check → **resolved: คงไว้ (option 3)**. ต้องมี story/criteria เรื่อง fallback & resilience เมื่อระบบคูหากลางไม่พร้อมใช้งาน
- 🟢 ตัด biometric/liveness → **resolved: ยืนยันตัด**. FR-02 ปรับเป็น Digital ID + OTP (multi-factor) เท่านั้น

---

**Instructions**: กรอกคำตอบด้านบนแล้วตอบว่า "done"
