# Design Decisions — Unit: ballot-voting (D3)

## Context Summary
- **Unit**: ballot-voting (US-007 แสดงบัตรผู้ว่าฯ/สก. ตามเขต, US-008 review & confirm, US-009 voting receipt, US-010 ลงคะแนนสะดวก ≤ 5 นาที + accessibility)
- **Settled by foundation (ไม่ถามซ้ำ)**: TypeScript/NestJS, PostgreSQL/Prisma, Redis, REST+OpenAPI, RBAC, error envelope, EventBus + transactional outbox, ACL pattern, Clean Architecture, shared kernel (Voter, District), Next.js web shell (WCAG 2.1 AA base)
- **Upstream contracts ที่มีแล้ว**:
  - election-admin `ElectionConfigQueryPort` (sync, in-process): `getCandidates(districtCode)` → GOVERNOR citywide + COUNCIL ตามเขต; `getPollStatus(electionId, now)` → `{ state, isVotingOpen }`
  - identity-auth: session JWT (role VOTER) ผ่าน foundation `AuthGuard`; event `voter.otp.verified` (VoterAuthenticated)
  - District.seatCount (1–3) จาก shared kernel
- **Domain (จาก units.md)**: Aggregate BallotSession(root Ballot); Entities Ballot, BallotSelection, VotingReceipt; VO CandidateRef, NoVoteOption, TrackingIdentifier
- **Events**: publishes `voting.ballot.confirmed` (→ vote-crypto), `voting.receipt.issued`; subscribes VoterAuthenticated
- **Downstream ยังไม่ build**: vote-crypto (US-011/012) — รับ `voting.ballot.confirmed` ไปเข้ารหัส

---

## Decision Questions

### D3-1: การ gate การเข้าถึงบัตร (ต้องยืนยันตัวตนก่อนลงคะแนน — US-007)
**Question**: ใช้กลไกใดควบคุมว่าเฉพาะผู้ที่ยืนยันตัวตนแล้วเข้าหน้าลงคะแนนได้?
- 1) บังคับ session JWT (foundation `AuthGuard`, role VOTER) ที่ออกโดย identity-auth บนทุก ballot endpoint; subscribe `voter.otp.verified` ไว้เพื่อ audit/ผูก session เท่านั้น **(Recommended)**
- 2) พึ่ง event `voter.otp.verified` เป็นตัว gate (async — ไม่เหมาะกับ request-time)
- 3) ตรวจเองโดยไม่ใช้ foundation AuthGuard
- 4) Other: _______

**Answer**: 

### D3-2: ที่เก็บ draft selection ระหว่างเลือก (SelectChoices → ReviewBallot ก่อน confirm)
**Question**: เก็บตัวเลือกชั่วคราว (ก่อนยืนยัน) ไว้ที่ไหน?
- 1) Redis ephemeral keyed by ballotSessionId, TTL ~ เวลาลงคะแนน (เช่น 15 นาที) — draft เป็น transient, ลดภาระ DB **(Recommended)**
- 2) Postgres (draft table)
- 3) ฝั่ง client เท่านั้น (ส่งทั้งชุดตอน confirm)
- 4) Other: _______

**Answer**: 

### D3-3: แหล่งข้อมูลผู้สมัคร/เขต/สถานะหีบ (US-007)
**Question**: ดึงผู้สมัครและตรวจช่วงเปิดหีบจากไหน?
- 1) election-admin `ElectionConfigQueryPort` (sync in-process) — `getCandidates(districtCode)` + `getPollStatus(electionId, now)` (มีแล้ว) **(Recommended)**
- 2) อ่าน Prisma election tables ตรง (ข้าม boundary — ไม่ดี)
- 3) เก็บสำเนา candidate ใน ballot-voting เอง
- 4) Other: _______

**Answer**: 

### D3-4: การบังคับช่วงเวลาเปิดหีบตอนยืนยัน (US-008/US-020)
**Question**: ตรวจหีบเปิดเมื่อใด?
- 1) ตรวจ `getPollStatus(electionId, now).isVotingOpen` ทั้งตอน LoadBallot และ **ย้ำอีกครั้งตอน ConfirmBallot** (กันปิดหีบระหว่างกรอก) **(Recommended)**
- 2) ตรวจเฉพาะตอน LoadBallot
- 3) ไม่ตรวจใน unit นี้ (ให้ vote-crypto/อื่นตรวจ)
- 4) Other: _______

**Answer**: 

### D3-5: การส่งบัตรที่ยืนยันต่อ vote-crypto (ยังไม่ build) + ballot secrecy
**Question**: หลัง ConfirmBallot จะส่งเนื้อหาบัตรให้ vote-crypto เข้ารหัสอย่างไร (vote-crypto ยังไม่มี)?
- 1) นิยาม **provided port `BallotConfirmationConsumerPort`** (vote-crypto จะ implement ภายหลัง) + publish event `voting.ballot.confirmed` (payload ไม่มีเนื้อหาบัตรตาม integration.md = { ballotSessionId, districtCode, occurredAt }); เนื้อหาบัตรที่ยืนยันเก็บใน ballot-voting ชั่วคราว (sealed) รอ vote-crypto ดึงไปเข้ารหัสแล้วลบ — มี stub no-op consumer ตอนนี้ **(Recommended)**
- 2) ใส่เนื้อหาบัตรลง event payload (เสี่ยงละเมิด secrecy ถ้าถูก log)
- 3) เก็บ plaintext ถาวรใน ballot-voting (ละเมิด E2E/secrecy)
- 4) Other: _______

**Answer**: 

### D3-6: Voting receipt + tracking identifier (US-009)
**Question**: receipt มีอะไรบ้าง?
- 1) `TrackingIdentifier` แบบ opaque (สุ่ม, ไม่ผูกตัวเลือก) + confirmedAt เท่านั้น; **receipt ไม่มีเนื้อหาบัตร** (ballot secrecy); ใช้ verify ภายหลัง (เชื่อม US-015) **(Recommended)**
- 2) receipt แสดงสรุปตัวเลือกที่เลือก (ละเมิด secrecy)
- 3) ไม่มี tracking id
- 4) Other: _______

**Answer**: 

### D3-7: การบังคับจำนวนที่เลือกได้ต่อบัตร (US-007.4)
**Question**: บังคับกติกาการเลือกอย่างไร?
- 1) Pure domain rule: GOVERNOR เลือกได้ ≤ 1; COUNCIL เลือกได้ ≤ `District.seatCount` (1–3); แต่ละบัตรมีตัวเลือก "ไม่ประสงค์ลงคะแนน" (NoVoteOption) เป็น mutually-exclusive กับการเลือกผู้สมัคร **(Recommended)**
- 2) บังคับเฉพาะฝั่ง client
- 3) บังคับใน DB constraint เท่านั้น
- 4) Other: _______

**Answer**: 

### D3-8: ที่เก็บ BallotSession ที่ยืนยันแล้ว + receipt (persistence)
**Question**: เก็บ BallotSession/receipt อย่างไร?
- 1) Postgres (Prisma): BallotSession (สถานะ DRAFT→CONFIRMED), VotingReceipt (trackingId, confirmedAt); ส่วน sealed selections เก็บชั่วคราวรอ vote-crypto แล้วลบ (D3-5) **(Recommended)**
- 2) Redis ทั้งหมด (ไม่ durable พอสำหรับ receipt)
- 3) ไม่ persist (stateless)
- 4) Other: _______

**Answer**: 

### D3-9: Correctness & Property-Based Testing (บังคับ)
**Question**: ใช้ fast-check ตรวจ invariant ใด?
- 1) ครบ 3 properties: (a) **selection validity** — จำนวนที่เลือกต่อบัตรไม่เกินที่อนุญาต (GOVERNOR ≤1, COUNCIL ≤ seatCount) และ NoVote exclusive เสมอ; (b) **confirm immutability** — หลัง CONFIRMED แก้ไข/ส่งซ้ำไม่ได้ (idempotent, ไม่เปลี่ยนผล); (c) **receipt secrecy** — receipt/tracking ไม่เคยมีเนื้อหาตัวเลือก **(Recommended)**
- 2) เฉพาะ selection validity
- 3) ไม่ทำ PBT
- 4) Other: _______

**Answer**: 

---

## Decisions Summary
<!-- Auto-populated after answers. One line per decision. -->
- D3-1 AccessGating: Session JWT via foundation AuthGuard (role VOTER); subscribe voter.otp.verified for audit/binding only
- D3-2 DraftStorage: Redis ephemeral keyed by ballotSessionId, TTL ~15min (draft is transient)
- D3-3 ConfigDataSource: election-admin ElectionConfigQueryPort (getCandidates + getPollStatus), in-process sync
- D3-4 PollWindowEnforcement: Check isVotingOpen at LoadBallot AND re-check at ConfirmBallot
- D3-5 CryptoHandoff: Provided port BallotConfirmationConsumerPort (vote-crypto impl later, stub no-op now) + publish voting.ballot.confirmed (no choices in payload); confirmed selections sealed in-unit pending vote-crypto pickup
- D3-6 Receipt: Opaque TrackingIdentifier + confirmedAt only; receipt carries NO ballot choices (secrecy); supports later verify (US-015)
- D3-7 SelectionRules: Pure domain rule — GOVERNOR ≤1, COUNCIL ≤ District.seatCount; NoVoteOption mutually-exclusive per ballot
- D3-8 Persistence: Postgres (Prisma) BallotSession (DRAFT→CONFIRMED) + VotingReceipt; sealed selections temporary pending vote-crypto then deleted
- D3-9 CorrectnessPBT: 3 fast-check properties — P-BV1 selection validity, P-BV2 confirm immutability, P-BV3 receipt secrecy

---

**Instructions**: เติมคำตอบในช่อง **Answer** แล้วตอบ "done" หรือพิมพ์ "use recommendations" เพื่อใช้ตัวเลือกที่แนะนำทั้งหมด
