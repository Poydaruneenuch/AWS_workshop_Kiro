# Design Decisions — Unit: voter-registration (D3)

## Context Summary
- **Unit**: voter-registration (US-001 ตรวจสอบสิทธิ์, US-002 ลงทะเบียน online, US-003 กันลงคะแนนซ้ำ real-time, US-004 fallback เมื่อคูหากลางล่ม)
- **Settled by foundation (ไม่ถามซ้ำ)**: TypeScript/NestJS, PostgreSQL/Prisma, Redis, REST+OpenAPI, RBAC, error envelope, EventBus + transactional outbox, ACL pattern, Clean Architecture (domain/application pure TS), shared kernel (`Voter`, `District`)
- **External integrations (port มีแล้วใน foundation)**: ทะเบียนราษฎร์ (Civil Registry ACL), ระบบคูหากลาง (Central Polling ACL) — ยังไม่มี credentials/spec จริง
- **Domain (จาก units.md)**: Aggregates `VoterEligibility`(EligibilityRecord), `OnlineRegistration`(Registration); Entities EligibilityRecord, Registration, VoteCastStatus; VO NationalID, DistrictCode, RegistrationWindow
- **Events**: publishes `VoterRegisteredOnline`, `VoteCastRecorded`; subscribes `crypto.vote.submitted` (จาก vote-crypto — ยังไม่ build)

---

## Decision Questions

### D3-1: Civil Registry / Central Polling adapter ในเฟสนี้
**Question**: ยังไม่มี spec/credentials จริงของทะเบียนราษฎร์และระบบคูหากลาง จะ implement ACL adapter อย่างไรตอนนี้?
- 1) Stub/mock adapter ที่ implement domain port เดียวกัน + contract test (กำหนด request/response shape ไว้ล่วงหน้า) สลับเป็น real adapter ภายหลังได้โดยไม่แตะ domain/application **(Recommended)**
- 2) สร้าง real REST adapter ทันที (mTLS/API key) — เสี่ยงเพราะยังไม่มี spec
- 3) เลื่อน integration ออกไป (hardcode ผ่านทุกกรณี)
- 4) Other: _______

**Answer**: 1) Stub/mock adapter + contract test

---

### D3-2: การ cache ผลตรวจสอบสิทธิ์ (US-001, PDPA)
**Question**: จะ cache ผล eligibility check อย่างไรให้รับโหลดวันเลือกตั้งโดยไม่ละเมิด PDPA?
- 1) ไม่ cache เลย — query ทะเบียนราษฎร์/DB ทุกครั้ง (ปลอดภัยสุดด้าน privacy แต่โหลดสูง)
- 2) Cache เฉพาะผลลัพธ์ non-PII (eligible boolean + districtCode) ใน Redis TTL สั้น (~5-15 นาที) คีย์ด้วย nationalIdHash ไม่เก็บข้อมูลส่วนบุคคล **(Recommended)**
- 3) Cache ทั้ง record รวม PII ระยะยาว (เร็วสุด แต่เสี่ยง PDPA)
- 4) Other: _______

**Answer**: 2) Cache non-PII (eligible + districtCode) Redis TTL สั้น

---

### D3-3: Timeout ของการตรวจ double-vote real-time กับคูหากลาง (US-003)
**Question**: กำหนด timeout ของ sync call ไปคูหากลางก่อนเข้าสู่ fallback (US-004) เท่าไร? (เป้าหมาย voting transaction < 5s)
- 1) 1 วินาที (ไว แต่ false-timeout บ่อยถ้าเครือข่ายช้า)
- 2) 2 วินาที — สมดุลระหว่างความไวกับความทนทาน เหลือ budget ให้ขั้นตอนอื่น **(Recommended)**
- 3) 3 วินาที (ทนทานกว่า แต่กิน budget 5s มาก)
- 4) Other: _______

**Answer**: 2) 2 วินาที

---

### D3-4: สถานะการใช้สิทธิ์ (VoteCastStatus state machine)
**Question**: จะ model สถานะการใช้สิทธิ์/การกระทบยอดอย่างไร?
- 1) Boolean `hasVoted` อย่างเดียว (ง่ายแต่ไม่รองรับ pending reconciliation)
- 2) State machine ชัดเจน: `PENDING_RECONCILIATION` → `CONFIRMED` / `RECONCILED` / `DUPLICATE_DETECTED` พร้อม timestamp + channel (online/booth) **(Recommended)**
- 3) เก็บเป็น event log อย่างเดียว แล้ว derive สถานะ runtime
- 4) Other: _______

**Answer**: 2) State machine (PENDING_RECONCILIATION → CONFIRMED/RECONCILED/DUPLICATE_DETECTED)

---

### D3-5: กลไก trigger การ reconcile รายการ pending (US-004)
**Question**: เมื่อคูหากลาง timeout แล้วบันทึก pending จะ reconcile เมื่อใด?
- 1) Scheduled background job (poll เป็นช่วง ๆ) ตรวจ pending กับคูหากลาง + ปุ่ม manual ให้ กกต. สั่ง reconcile **(Recommended)**
- 2) Trigger เฉพาะตอน health check คูหากลางกลับมา online
- 3) Manual โดย กกต. เท่านั้น
- 4) Other: _______

**Answer**: 1) Scheduled background job + manual override โดย กกต.

---

### D3-6: การรับประกันกันลงคะแนนซ้ำ (concurrency, one-person-one-vote)
**Question**: ใช้กลไกใดเป็น source of truth กันบันทึกใช้สิทธิ์ซ้ำภายในระบบ online?
- 1) DB unique constraint บน (voterId, electionId) เป็น source of truth + MarkVoteCast แบบ idempotent (insert-or-ignore) **(Recommended)**
- 2) Redis distributed lock ต่อ voter (เร็วแต่ไม่ durable เท่า)
- 3) Optimistic version บน aggregate
- 4) Other: _______

**Answer**: 1) DB unique constraint (voterId, electionId) + MarkVoteCast idempotent

---

### D3-7: การ provision `Voter` (shared kernel)
**Question**: voter-registration จะจัดการ record `Voter` (foundation shared kernel) อย่างไร?
- 1) Upsert `Voter` โดยใช้ `nationalIdHash` (salted hash) เมื่อตรวจสอบสิทธิ์สำเร็จครั้งแรก แล้วผูก EligibilityRecord/Registration กับ voterId **(Recommended)**
- 2) สร้าง entity ผู้ลงคะแนนแยกใน unit นี้เอง (ซ้ำซ้อนกับ shared kernel)
- 3) สมมติว่า `Voter` ถูก seed ไว้ล่วงหน้าทั้งหมด
- 4) Other: _______

**Answer**: 1) Upsert `Voter` ด้วย nationalIdHash เมื่อตรวจสอบสิทธิ์สำเร็จ

---

### D3-8: แหล่งของ Registration Window (US-002)
**Question**: ช่วงเวลาเปิดลงทะเบียน online ล่วงหน้า (RegistrationWindow) เก็บที่ไหน?
- 1) เก็บใน config/ตารางของ voter-registration เอง (อิสระจาก election-admin ตอนนี้) ตรวจแบบ on-request time check **(Recommended)**
- 2) ดึงจาก election-admin ผ่าน sync port (เพิ่ม coupling, election-admin ยังไม่มี registration window)
- 3) Hardcode/env เท่านั้น
- 4) Other: _______

**Answer**: 1) เก็บใน config/ตารางของ voter-registration เอง + on-request time check

---

### D3-9: การ subscribe `crypto.vote.submitted` (vote-crypto ยังไม่ build)
**Question**: US ระบุว่า MarkVoteCast ทำงานเมื่อได้รับ event จาก vote-crypto — จะเตรียม consumer อย่างไรในเมื่อ vote-crypto ยังไม่มี?
- 1) Implement idempotent event handler ตอนนี้ (idempotency key = `voteToken`) ผ่าน EventBus port ของ foundation; ปลอดภัยเมื่อ event ยังไม่มา (no-op) และทดสอบด้วย event จำลอง **(Recommended)**
- 2) เลื่อน consumer ไปทำตอน build vote-crypto
- 3) ใช้ direct sync call แทน event
- 4) Other: _______

**Answer**: 1) Idempotent event handler ตอนนี้ (idempotency key = voteToken)

---

### D3-10: Correctness & Property-Based Testing (บังคับ)
**Question**: จะใช้ property-based testing (fast-check) ตรวจ invariant ใดของ unit นี้?
- 1) ครบ 3 properties: (a) **double-vote prevention** — ไม่ว่าจะ retry/หลายช่องทาง/concurrent เพียงใด ต้องมี recorded cast ≤ 1 ต่อ (voter, election); (b) **reconciliation idempotency** — รัน reconcile ซ้ำให้ผลเดิมและตรวจจับ duplicate แบบ deterministic; (c) **registration/window enforcement** — ปฏิเสธเมื่ออยู่นอกช่วงเวลาเสมอ **(Recommended)**
- 2) เฉพาะ double-vote prevention อย่างเดียว
- 3) ไม่ทำ PBT (unit test ปกติพอ)
- 4) Other: _______

**Answer**: 1) ครบ 3 properties (double-vote prevention + reconciliation idempotency + window enforcement)

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
<!-- Auto-populated after user fills answers. One line per decision. -->
- D3-1 ExternalAdapter: Stub/mock adapter implementing domain port + contract test (swap to real later)
- D3-2 EligibilityCache: Cache non-PII result (eligible + districtCode) in Redis, short TTL (~5-15 min), keyed by nationalIdHash
- D3-3 DoubleVoteTimeout: 2s timeout on Central Polling sync call before fallback
- D3-4 VoteCastStateModel: Explicit state machine PENDING_RECONCILIATION → CONFIRMED/RECONCILED/DUPLICATE_DETECTED (+ timestamp, channel)
- D3-5 ReconcileTrigger: Scheduled background job (poll) + manual override by EC_ADMIN
- D3-6 DoubleVoteGuarantee: DB unique constraint (voterId, electionId) as source of truth + idempotent MarkVoteCast (insert-or-ignore)
- D3-7 VoterProvisioning: Upsert shared-kernel Voter by nationalIdHash on first successful eligibility check
- D3-8 RegistrationWindowSource: Stored in voter-registration's own config/table; on-request time check (decoupled from election-admin for now)
- D3-9 VoteSubmittedConsumer: Implement idempotent event handler now (idempotency key = voteToken) via foundation EventBus; no-op safe until vote-crypto exists
- D3-10 CorrectnessPBT: 3 fast-check properties — double-vote prevention invariant, reconciliation idempotency, registration-window enforcement

---

**Instructions**: เติมคำตอบในช่อง **Answer** แล้วตอบ "done" หรือพิมพ์ "use recommendations" เพื่อใช้ตัวเลือกที่แนะนำทั้งหมด
```
