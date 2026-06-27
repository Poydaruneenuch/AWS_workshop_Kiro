# Requirements — online-election-system

## Summary
- **Total Stories**: 24 stories ใน 8 functional areas
- **Priority**: 16 High, 6 Medium, 2 Low
- **User Types**: ประชาชนผู้มีสิทธิ์, ผู้สูงอายุ/ผู้พิการ, เจ้าหน้าที่ กกต., ผู้สังเกตการณ์, สื่อมวลชน
- **Key Entities**: Voter, EligibilityRecord, OnlineRegistration, Election, District(เขต), Candidate, Ballot, EncryptedVote, VotingReceipt, TallyResult, AuditEntry, BulletinBoardEntry
- **Integrations**: ทะเบียนราษฎร์, Digital ID (ThaiD/NDID), ระบบคูหากลาง (real-time double-vote check)
- **Core flows**: (1) ลงทะเบียนใช้สิทธิ์ online ล่วงหน้า (2) ยืนยันตัวตน + ลงคะแนน + receipt (3) นับคะแนนด้วย threshold decryption (4) ตรวจสอบผ่าน bulletin board + verifiability (5) บริหาร/monitor + public dashboard
- **Delivery**: Phased — Phase 1 = core voting + audit (FA-01..06), Phase 2 = admin ขั้นสูง + dashboard เต็มรูปแบบ (FA-07..08 ส่วนขยาย)

---

## FA-01: Voter Registration & Eligibility

### US-001: ตรวจสอบสิทธิเลือกตั้ง
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ให้ระบบตรวจสอบสิทธิเลือกตั้งของฉันจากทะเบียนราษฎร์
- **So that** ฉันรู้ว่ามีสิทธิ์ลงคะแนนใน กทม. หรือไม่
- **Priority**: High
- **Source**: FR-01, D1-1

**Acceptance Criteria (EARS)**:
1. WHEN ผู้ใช้ร้องขอตรวจสอบสิทธิ์ THE system SHALL ตรวจสอบจากทะเบียนราษฎร์ว่าอายุ ≥ 18 ปี มีชื่อในทะเบียนบ้าน กทม. และไม่ถูกเพิกถอนสิทธิ์
2. IF ผู้ใช้ไม่ผ่านเงื่อนไขข้อใดข้อหนึ่ง THEN THE system SHALL ปฏิเสธและแสดงเหตุผลที่ไม่ผ่าน โดยไม่เปิดเผยข้อมูลส่วนบุคคลเกินจำเป็น
3. WHEN การตรวจสอบสำเร็จ THE system SHALL แสดงเขตเลือกตั้ง (เขต) ที่ผู้ใช้สังกัด

### US-002: ลงทะเบียนใช้สิทธิ์ออนไลน์ล่วงหน้า
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ลงทะเบียนเลือกที่จะลงคะแนนแบบ online ล่วงหน้า
- **So that** ฉันสามารถใช้สิทธิ์ผ่านระบบ online ในวันเลือกตั้งได้
- **Priority**: High
- **Source**: FR-01, Key Assumption 2

**Acceptance Criteria (EARS)**:
1. WHILE อยู่ในช่วงเปิดลงทะเบียน, WHEN ผู้ใช้ที่ผ่านการตรวจสอบสิทธิ์ยืนยันการลงทะเบียน online THE system SHALL บันทึก OnlineRegistration และยืนยันตัวตนด้วย Digital ID
2. IF พ้นกำหนดเวลาลงทะเบียนล่วงหน้า THEN THE system SHALL ปฏิเสธการลงทะเบียนใหม่และแจ้งกำหนดเวลา
3. WHEN ลงทะเบียน online สำเร็จ THE system SHALL ออกหลักฐานยืนยันการลงทะเบียนให้ผู้ใช้

### US-003: ป้องกันการลงคะแนนซ้ำข้ามช่องทาง (real-time)
- **As a** เจ้าหน้าที่ กกต.
- **I want** ให้ระบบป้องกันไม่ให้ผู้ลงทะเบียน online ลงคะแนนซ้ำที่คูหา
- **So that** หลักการหนึ่งคนหนึ่งเสียงถูกรักษาไว้
- **Priority**: High
- **Source**: FR-01, D1-4 (real-time check)

**Acceptance Criteria (EARS)**:
1. WHEN ผู้ใช้เริ่มกระบวนการลงคะแนน online THE system SHALL ตรวจสอบ real-time กับระบบคูหากลางว่าผู้ใช้ยังไม่ได้ลงคะแนนที่คูหา
2. IF ระบบคูหากลางยืนยันว่าผู้ใช้ลงคะแนนที่คูหาไปแล้ว THEN THE system SHALL ปฏิเสธการลงคะแนน online
3. WHEN ผู้ใช้ลงคะแนน online สำเร็จ THE system SHALL แจ้งสถานะ "ใช้สิทธิ์แล้ว" กลับไปยังระบบคูหากลางแบบ real-time
4. IF ระบบคูหากลางไม่ตอบสนองภายใน timeout ที่กำหนด THEN THE system SHALL เข้าสู่ resilience mode ตาม US-004 แทนการปฏิเสธผู้ใช้ทันที

### US-004: Fallback เมื่อระบบคูหากลางไม่พร้อมใช้งาน
- **As a** เจ้าหน้าที่ กกต.
- **I want** ให้ระบบมีกลไกสำรองเมื่อการตรวจสอบ real-time กับคูหากลางล้มเหลว
- **So that** ผู้ลงคะแนน online ไม่ถูกบล็อกและไม่เกิดการลงคะแนนซ้ำ
- **Priority**: High
- **Source**: D1-4 validation resolution

**Acceptance Criteria (EARS)**:
1. IF การตรวจสอบ real-time ล้มเหลวหรือ timeout THEN THE system SHALL บันทึกการลงคะแนนพร้อม flag "pending reconciliation" และไม่ปฏิเสธผู้ใช้
2. WHEN ระบบคูหากลางกลับมาพร้อมใช้งาน THE system SHALL กระทบยอด (reconcile) รายการ pending และตรวจหาการลงคะแนนซ้ำ
3. IF พบการลงคะแนนซ้ำระหว่าง reconciliation THEN THE system SHALL บันทึกเหตุการณ์ลง audit trail และแจ้งเตือนเจ้าหน้าที่ กกต.

---

## FA-02: Identity Verification

### US-005: ยืนยันตัวตนด้วย Digital ID + OTP ก่อนลงคะแนน
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ยืนยันตัวตนด้วย Digital ID และ OTP ก่อนเข้าสู่การลงคะแนน
- **So that** มั่นใจว่าเฉพาะเจ้าของสิทธิ์เท่านั้นที่ลงคะแนนได้
- **Priority**: High
- **Source**: FR-02, D1-3 (Digital ID + OTP only)

**Acceptance Criteria (EARS)**:
1. WHEN ผู้ใช้เริ่มเข้าสู่ระบบเพื่อลงคะแนน THE system SHALL ยืนยันตัวตนแบบ multi-factor ด้วย Digital ID (ThaiD/NDID) ร่วมกับ OTP
2. IF การยืนยัน OTP ไม่สำเร็จ THEN THE system SHALL ปฏิเสธการเข้าถึงและให้ลองใหม่ภายในจำนวนครั้งที่กำหนด
3. THE system SHALL NOT ใช้ biometric หรือ liveness detection ในการยืนยันตัวตน (ตามขอบเขตที่ตกลง D1-3)

### US-006: ล็อกบัญชีเมื่อยืนยันตัวตนผิดหลายครั้ง
- **As a** เจ้าหน้าที่ กกต.
- **I want** ให้ระบบล็อกบัญชีที่ยืนยันตัวตนผิดเกินจำนวนครั้งที่กำหนด
- **So that** ป้องกันการเดาตัวตน/brute force
- **Priority**: High
- **Source**: FR-02

**Acceptance Criteria (EARS)**:
1. IF ผู้ใช้ยืนยันตัวตนผิดเกินจำนวนครั้งที่กำหนด THEN THE system SHALL ล็อกบัญชีชั่วคราวและแจ้งช่องทางปลดล็อก
2. WHILE บัญชีถูกล็อก, WHEN ผู้ใช้พยายามเข้าสู่ระบบ THE system SHALL ปฏิเสธและแสดงเวลาที่สามารถลองใหม่ได้
3. WHEN เกิดการล็อกบัญชี THE system SHALL บันทึกเหตุการณ์ลง audit trail

---

## FA-03: Ballot & Voting Interface

### US-007: แสดงบัตรเลือกผู้ว่าฯ และ สก. ตามเขต
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** เห็นบัตรเลือกผู้ว่าฯ และบัตรเลือก สก. ของเขตฉัน พร้อมข้อมูลผู้สมัคร
- **So that** ฉันเลือกผู้สมัครได้อย่างถูกต้อง
- **Priority**: High
- **Source**: FR-03

**Acceptance Criteria (EARS)**:
1. WHEN ผู้ใช้ที่ยืนยันตัวตนแล้วเข้าสู่หน้าลงคะแนน THE system SHALL แสดงบัตรผู้ว่าฯ (เลือกได้ 1 คน) และบัตร สก. ตามเขตของผู้ใช้
2. THE system SHALL แสดงข้อมูลผู้สมัครแต่ละราย ได้แก่ หมายเลข ชื่อ รูป และสังกัดพรรค
3. THE system SHALL แสดงตัวเลือก "ไม่ประสงค์ลงคะแนน" ในแต่ละบัตร
4. WHERE เขตมี สก. ได้มากกว่า 1 คน, THE system SHALL ระบุจำนวนที่เลือกได้และบังคับไม่ให้เลือกเกินจำนวน

### US-008: Review และยืนยันก่อนส่งบัตร
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ตรวจทานตัวเลือกของฉันก่อนส่ง และยืนยันขั้นสุดท้าย
- **So that** ฉันมั่นใจว่าลงคะแนนถูกต้องก่อนส่ง
- **Priority**: High
- **Source**: FR-03

**Acceptance Criteria (EARS)**:
1. WHEN ผู้ใช้เลือกครบแล้วกด "ตรวจทาน" THE system SHALL แสดงสรุปตัวเลือกทั้งหมดให้ยืนยัน
2. WHILE อยู่ในหน้าตรวจทาน, WHEN ผู้ใช้เลือก "แก้ไข" THE system SHALL ให้กลับไปแก้ไขตัวเลือกได้
3. WHEN ผู้ใช้กด "ยืนยันส่งบัตร" THE system SHALL ส่งบัตรและ THE system SHALL NOT อนุญาตให้แก้ไขหลังยืนยัน
4. IF ผู้ใช้ไม่เลือกในบัตรใด THEN THE system SHALL ขอให้ยืนยันว่าต้องการ "ไม่ประสงค์ลงคะแนน" สำหรับบัตรนั้น

### US-009: ออก voting receipt
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ได้รับ receipt หลังลงคะแนน
- **So that** ฉันมีหลักฐานว่าได้ลงคะแนนและใช้ตรวจสอบภายหลังได้
- **Priority**: High
- **Source**: FR-03, FR-05

**Acceptance Criteria (EARS)**:
1. WHEN การส่งบัตรสำเร็จ THE system SHALL ออก voting receipt ที่มี tracking identifier
2. THE system SHALL NOT เปิดเผยเนื้อหาตัวเลือกในบัตรบน receipt (รักษา ballot secrecy)
3. THE voting receipt SHALL สามารถใช้เพื่อ verify ภายหลังว่า vote ถูกบันทึกและถูกนับ (เชื่อมโยง US-014)

### US-010: ลงคะแนนได้สะดวกภายในเวลาที่กำหนด
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ขั้นตอนลงคะแนนกระชับและทำเสร็จได้ในเวลาไม่นาน
- **So that** ลงคะแนนได้ง่ายโดยไม่สับสน
- **Priority**: Medium
- **Source**: NFR Usability

**Acceptance Criteria (EARS)**:
1. THE system SHALL ออกแบบ flow การลงคะแนนให้ผู้ใช้ทั่วไปทำเสร็จได้ภายใน 5 นาที
2. THE system SHALL แสดงความคืบหน้าของขั้นตอน (เช่น ขั้นที่ 1/4) ตลอด flow
3. WHERE ผู้ใช้ขอความช่วยเหลือ, THE system SHALL ให้เข้าถึงคู่มือหรือวิดีโอแนะนำได้

---

## FA-04: Vote Encryption & Submission

### US-011: เข้ารหัสบัตรแบบ end-to-end ก่อนส่ง
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ให้บัตรของฉันถูกเข้ารหัสก่อนออกจากเครื่องของฉัน
- **So that** เนื้อหาบัตรเป็นความลับตลอดเส้นทาง
- **Priority**: High
- **Source**: FR-04, NFR Security

**Acceptance Criteria (EARS)**:
1. WHEN ผู้ใช้ยืนยันส่งบัตร THE system SHALL เข้ารหัสเนื้อหาบัตร (end-to-end) ก่อนส่งออกจากเครื่องผู้ใช้
2. THE system SHALL NOT จัดเก็บหรือส่งเนื้อหาบัตรในรูปแบบ plaintext ที่ฝั่ง server
3. WHEN รับ encrypted vote THE system SHALL บันทึกลง immutable log แบบ append-only

### US-012: แยก identity ออกจากเนื้อหา vote (unlinkability)
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ให้ระบบแยกตัวตนของฉันออกจากเนื้อหาบัตร
- **So that** ไม่มีใครโยงได้ว่าฉันเลือกใคร
- **Priority**: High
- **Source**: FR-04, NFR ballot secrecy

**Acceptance Criteria (EARS)**:
1. THE system SHALL จัดเก็บ encrypted vote โดยไม่ผูกกับ identity ของผู้ลงคะแนน (unlinkability)
2. WHEN บันทึกว่าผู้ใช้ "ใช้สิทธิ์แล้ว" THE system SHALL แยกการบันทึกสถานะการใช้สิทธิ์ออกจากการจัดเก็บเนื้อหา vote
3. IF มีการพยายามเข้าถึงเพื่อโยง identity กับ vote THEN THE system SHALL ปฏิเสธและบันทึกลง audit trail

---

## FA-05: Vote Counting & Results

### US-013: นับคะแนนด้วย threshold decryption หลังปิดหีบ
- **As a** เจ้าหน้าที่ กกต.
- **I want** ให้ระบบนับคะแนนอัตโนมัติด้วย threshold decryption หลังปิดหีบ
- **So that** ไม่มีฝ่ายใดถอดรหัสผลได้โดยลำพัง
- **Priority**: High
- **Source**: FR-05, NFR Security

**Acceptance Criteria (EARS)**:
1. THE system SHALL NOT เริ่มถอดรหัสและนับคะแนนก่อนถึงเวลาปิดหีบ
2. WHEN ถึงเวลาปิดหีบ AND มีการรวม key จากผู้ถือ key ครบตาม threshold THE system SHALL ถอดรหัสและนับคะแนน
3. IF จำนวน key ที่รวมได้ไม่ถึง threshold THEN THE system SHALL ปฏิเสธการถอดรหัสและแจ้งเจ้าหน้าที่

### US-014: แสดงผลคะแนนแยกตำแหน่งและเขต
- **As a** เจ้าหน้าที่ กกต.
- **I want** เห็นผลคะแนนผู้ว่าฯ รวม กทม. และ สก. แยกตาม 50 เขต
- **So that** ประกาศผลได้ถูกต้องครบถ้วน
- **Priority**: High
- **Source**: FR-05

**Acceptance Criteria (EARS)**:
1. WHEN การนับคะแนนเสร็จ THE system SHALL แสดงผลผู้ว่าฯ รวมทั้ง กทม. และผล สก. แยกตาม 50 เขต
2. THE system SHALL แสดงจำนวนบัตร "ไม่ประสงค์ลงคะแนน" และ voter turnout
3. THE results SHALL สามารถ verify ความถูกต้องของผลรวมได้ (universal verifiability)

### US-015: ผู้ลงคะแนน verify ว่า vote ของตนถูกนับ
- **As a** ประชาชนผู้มีสิทธิ์
- **I want** ตรวจสอบว่า vote ของฉันถูกบันทึกและถูกนับ
- **So that** ฉันมั่นใจในความถูกต้องของระบบ
- **Priority**: High
- **Source**: FR-05, D1-5 (individual verifiability)

**Acceptance Criteria (EARS)**:
1. WHEN ผู้ใช้ใช้ tracking identifier จาก receipt THE system SHALL แสดงว่า encrypted vote ของตนปรากฏใน bulletin board
2. AFTER การนับคะแนนเสร็จ, WHEN ผู้ใช้ตรวจสอบ THE system SHALL ยืนยันว่า vote ของตนถูกรวมในการนับ
3. THE system SHALL NOT เปิดเผยเนื้อหาตัวเลือกของ vote ระหว่างการ verify

---

## FA-06: Audit & Transparency

> ⚠️ **Status: DEFERRED — ยังไม่ assign unit** (2026-06-26)
> unit `audit-transparency` ถูกตัดออกจาก decomposition แล้ว stories ในกลุ่มนี้ (US-016/017/018) ยังคงเป็นความต้องการที่ถูกต้อง (Universal verifiability ตาม D1 decision + ข้อกำหนดความโปร่งใสสำหรับการรับรอง กกต.) แต่ **ยังไม่มี unit รับผิดชอบ** — รอ assign/redesign ในภายหลัง
> หมายเหตุ: รากฐาน audit trail (append-only + hash chain ของ US-016) ถูก implement ไว้แล้วใน foundation (AuditWriter); ส่วน public bulletin board (US-017) และ observer access (US-018) ยังไม่ได้สร้าง

### US-016: บันทึก audit trail ทุกขั้นตอน
- **As a** ผู้สังเกตการณ์
- **I want** ให้ระบบบันทึก audit trail ของทุกขั้นตอนสำคัญ
- **So that** สามารถตรวจสอบความถูกต้องของกระบวนการได้
- **Priority**: High
- **Source**: FR-06

**Acceptance Criteria (EARS)**:
1. THE system SHALL บันทึก audit entry สำหรับทุกขั้นตอนสำคัญ (registration, authentication, submission, counting)
2. THE audit trail SHALL เป็น append-only และตรวจจับการแก้ไขย้อนหลังได้
3. THE audit entries SHALL NOT เปิดเผยข้อมูลที่ทำให้โยง identity กับเนื้อหา vote ได้

### US-017: Public bulletin board ของ encrypted votes
- **As a** ผู้สังเกตการณ์
- **I want** เห็น bulletin board ที่แสดง encrypted votes ทั้งหมด
- **So that** ตรวจสอบได้ว่าไม่มีการเพิ่มหรือลบบัตร
- **Priority**: High
- **Source**: FR-06

**Acceptance Criteria (EARS)**:
1. WHEN มีการบันทึก encrypted vote THE system SHALL เผยแพร่รายการลง public bulletin board
2. THE bulletin board SHALL ให้ตรวจสอบความครบถ้วน/ไม่ถูกแก้ไขของรายการได้ (integrity verifiable)
3. THE bulletin board SHALL NOT เปิดเผยเนื้อหาบัตรหรือ identity ของผู้ลงคะแนน

### US-018: สิทธิ์เข้าถึงสำหรับผู้สังเกตการณ์
- **As a** ผู้สังเกตการณ์ (พรรค/NGO/สื่อ)
- **I want** ได้รับสิทธิ์เข้าถึงข้อมูลเพื่อ verify กระบวนการ
- **So that** ตรวจสอบความโปร่งใสได้อย่างอิสระ
- **Priority**: Medium
- **Source**: FR-06

**Acceptance Criteria (EARS)**:
1. WHEN ผู้สังเกตการณ์ที่ได้รับอนุมัติ login THE system SHALL ให้สิทธิ์ read-only เข้าถึง bulletin board และ audit trail
2. THE system SHALL บันทึกการเข้าถึงของผู้สังเกตการณ์ลง audit trail
3. THE system SHALL จัดเครื่องมือให้ผู้สังเกตการณ์ verify ผลรวม (universal verifiability)

---

## FA-07: Election Administration

### US-019: สร้างและจัดการ election event
- **As a** เจ้าหน้าที่ กกต.
- **I want** สร้าง/จัดการ election event เขตเลือกตั้ง และข้อมูลผู้สมัคร
- **So that** ตั้งค่าการเลือกตั้งได้ครบถ้วน
- **Priority**: High
- **Source**: FR-07

**Acceptance Criteria (EARS)**:
1. WHEN เจ้าหน้าที่ที่มีสิทธิ์สร้าง election event THE system SHALL บันทึกข้อมูลเขต 50 เขต จำนวน สก. ต่อเขต และผู้สมัครแต่ละราย
2. WHEN เจ้าหน้าที่กำหนดวัน-เวลาเปิด-ปิดหีบ THE system SHALL บังคับใช้ช่วงเวลาดังกล่าวกับการลงคะแนน
3. THE system SHALL บันทึกทุกการเปลี่ยนแปลงค่าตั้งค่าลง audit trail

### US-020: เปิด-ปิดหีบตามเวลาที่กำหนด
- **As a** เจ้าหน้าที่ กกต.
- **I want** ให้ระบบเปิด-ปิดการลงคะแนนตามเวลาที่ตั้งไว้
- **So that** การลงคะแนนเกิดขึ้นในกรอบเวลาที่ถูกต้อง
- **Priority**: High
- **Source**: FR-07, FR-03

**Acceptance Criteria (EARS)**:
1. WHILE อยู่นอกช่วงเวลาเปิดหีบ, WHEN ผู้ใช้พยายามลงคะแนน THE system SHALL ปฏิเสธและแจ้งกำหนดเวลา
2. WHEN ถึงเวลาปิดหีบ THE system SHALL หยุดรับบัตรใหม่ทันที
3. THE system SHALL บันทึกเวลาเปิด-ปิดหีบจริงลง audit trail

### US-021: Monitor real-time และ emergency controls
- **As a** เจ้าหน้าที่ กกต.
- **I want** monitor สถานะระบบและจัดการเหตุฉุกเฉินได้
- **So that** รับมือปัญหาระหว่างวันเลือกตั้งได้ทันท่วงที
- **Priority**: Medium
- **Source**: FR-07

**Acceptance Criteria (EARS)**:
1. THE system SHALL แสดง dashboard real-time ของ turnout, system health และ security events ให้เจ้าหน้าที่
2. WHERE เกิดเหตุฉุกเฉิน, WHEN เจ้าหน้าที่ที่มีสิทธิ์สั่งหยุดชั่วคราวหรือขยายเวลา THE system SHALL ดำเนินการและบันทึกลง audit trail
3. WHEN เกิด security event ที่กำหนด THE system SHALL แจ้งเตือนเจ้าหน้าที่ทันที

---

## FA-08: Public Results Dashboard

### US-022: ดูผลคะแนน real-time (สาธารณะ)
- **As a** สื่อมวลชน
- **I want** ดูผลคะแนน real-time ขณะนับคะแนนโดยไม่ต้อง login
- **So that** รายงานผลได้รวดเร็ว
- **Priority**: Medium
- **Source**: FR-08, D1-6 (MVP basic real-time)

**Acceptance Criteria (EARS)**:
1. WHILE อยู่ในช่วงนับคะแนน, THE system SHALL แสดงผลรวม real-time แบบ public read-only โดยไม่ต้อง login
2. THE dashboard SHALL แสดง voter turnout statistics
3. WHEN มีผลคะแนนอัปเดต THE system SHALL ปรับข้อมูลบน dashboard ภายในเวลาที่กำหนด

### US-023: แผนที่ กทม. และเปรียบเทียบครั้งก่อน (เฟสถัดไป)
- **As a** สื่อมวลชน
- **I want** ดูผลในรูปแบบแผนที่ กทม. แยกเขต และเปรียบเทียบกับครั้งก่อน
- **So that** วิเคราะห์และนำเสนอข่าวได้ลึกขึ้น
- **Priority**: Low
- **Source**: FR-08, D1-6 (deferred to Phase 2)

**Acceptance Criteria (EARS)**:
1. WHERE ฟีเจอร์ Phase 2 เปิดใช้งาน, THE system SHALL แสดงผลแบบแผนที่ กทม. แยกตาม 50 เขต
2. THE dashboard SHALL แสดงการเปรียบเทียบผลกับการเลือกตั้งครั้งก่อน
3. THE dashboard SHALL ระบุชัดเจนว่าฟีเจอร์ใดยังไม่พร้อมใช้งานใน Phase 1

### US-024: Export ข้อมูลผลคะแนน (เฟสถัดไป)
- **As a** สื่อมวลชน
- **I want** export ข้อมูลผลคะแนนและสถิติ
- **So that** นำไปวิเคราะห์/รายงานต่อได้
- **Priority**: Low
- **Source**: FR-08, D1-6 (deferred to Phase 2)

**Acceptance Criteria (EARS)**:
1. WHERE ฟีเจอร์ export เปิดใช้งาน, WHEN ผู้ใช้ขอ export THE system SHALL จัดเตรียมข้อมูลผลคะแนนในรูปแบบที่นำไปใช้ได้ (เช่น CSV/JSON)
2. THE exported data SHALL NOT มีข้อมูลส่วนบุคคลที่ละเมิด PDPA หรือ ballot secrecy

---

## Story Summary

| ID | Title | Area | Priority | Dependencies |
|----|-------|------|----------|--------------|
| US-001 | ตรวจสอบสิทธิเลือกตั้ง | FA-01 | High | — |
| US-002 | ลงทะเบียนใช้สิทธิ์ออนไลน์ล่วงหน้า | FA-01 | High | US-001 |
| US-003 | ป้องกันลงคะแนนซ้ำ real-time | FA-01 | High | US-002 |
| US-004 | Fallback เมื่อคูหากลางไม่พร้อม | FA-01 | High | US-003 |
| US-005 | ยืนยันตัวตน Digital ID + OTP | FA-02 | High | US-002 |
| US-006 | ล็อกบัญชีเมื่อยืนยันผิดหลายครั้ง | FA-02 | High | US-005 |
| US-007 | แสดงบัตรผู้ว่าฯ/สก. ตามเขต | FA-03 | High | US-005 |
| US-008 | Review & confirm ก่อนส่ง | FA-03 | High | US-007 |
| US-009 | ออก voting receipt | FA-03 | High | US-008 |
| US-010 | ลงคะแนนสะดวกในเวลาที่กำหนด | FA-03 | Medium | US-007 |
| US-011 | เข้ารหัส E2E ก่อนส่ง | FA-04 | High | US-008 |
| US-012 | Unlinkability identity/vote | FA-04 | High | US-011 |
| US-013 | นับคะแนน threshold decryption | FA-05 | High | US-011, US-020 |
| US-014 | แสดงผลแยกตำแหน่ง/เขต | FA-05 | High | US-013 |
| US-015 | ผู้ลงคะแนน verify vote ตน | FA-05 | High | US-009, US-017 (deferred ⚠️) |
| US-016 | Audit trail ทุกขั้นตอน | FA-06 *(deferred)* | High | — |
| US-017 | Public bulletin board | FA-06 *(deferred)* | High | US-011 |
| US-018 | สิทธิ์เข้าถึงผู้สังเกตการณ์ | FA-06 *(deferred)* | Medium | US-016, US-017 |
| US-019 | สร้าง/จัดการ election event | FA-07 | High | — |
| US-020 | เปิด-ปิดหีบตามเวลา | FA-07 | High | US-019 |
| US-021 | Monitor + emergency controls | FA-07 | Medium | US-019 |
| US-022 | ผล real-time สาธารณะ | FA-08 | Medium | US-014 |
| US-023 | แผนที่/เปรียบเทียบ (Phase 2) | FA-08 | Low | US-022 |
| US-024 | Export ข้อมูล (Phase 2) | FA-08 | Low | US-014 |

## Story × Persona Matrix

| ID | สมชาย (ทั่วไป) | ป้าสมศรี (accessibility) | กกต. | ผู้สังเกตการณ์ | สื่อมวลชน |
|----|----|----|----|----|----|
| US-001 | Primary | Primary | — | — | — |
| US-002 | Primary | Primary | — | — | — |
| US-003 | Secondary | Secondary | Primary | — | — |
| US-004 | — | — | Primary | — | — |
| US-005 | Primary | Primary | — | — | — |
| US-006 | Secondary | Secondary | Primary | — | — |
| US-007 | Primary | Primary | — | — | — |
| US-008 | Primary | Primary | — | — | — |
| US-009 | Primary | Primary | — | — | — |
| US-010 | Primary | Primary | — | — | — |
| US-011 | Primary | Primary | — | — | — |
| US-012 | Primary | Primary | — | Secondary | — |
| US-013 | — | — | Primary | Secondary | — |
| US-014 | — | — | Primary | Secondary | Secondary |
| US-015 | Primary | Primary | — | Secondary | — |
| US-016 | — | — | Secondary | Primary | — |
| US-017 | Secondary | — | — | Primary | — |
| US-018 | — | — | — | Primary | Secondary |
| US-019 | — | — | Primary | — | — |
| US-020 | Secondary | Secondary | Primary | — | — |
| US-021 | — | — | Primary | — | — |
| US-022 | — | — | Secondary | Secondary | Primary |
| US-023 | — | — | — | — | Primary |
| US-024 | — | — | — | Secondary | Primary |

## Non-Functional Notes
- **Security**: end-to-end encryption, ballot secrecy/unlinkability, coercion resistance, threshold decryption, DDoS protection, security audit โดยหน่วยงานอิสระ
- **Performance & Scalability**: 500,000+ concurrent users, voting transaction < 5s, 99.99% uptime วันเลือกตั้ง
- **Reliability**: zero vote loss, failover < 30s, geographic redundancy, resume capability
- **Accessibility**: WCAG 2.1 AA, screen reader, keyboard navigation, high contrast, ปรับขนาดฟอนต์
- **Legal & Compliance**: พ.ร.บ. เลือกตั้ง, การรับรอง กกต., PDPA compliant
- **Usability**: ขั้นตอนลงคะแนน ≤ 5 นาที, คู่มือ/วิดีโอ

## External References
| Source | Type | What was used |
|--------|------|---------------|
| requirements-th-election.md | Requirements doc | FR-01..08, NFR, scope, personas, success metrics |
