# Tasks Decisions (D4) — Unit: vote-crypto

## Context Summary
- **Unit**: vote-crypto — US-011 (E2E encryption), US-012 (unlinkability)
- **Design**: 5 components (packages/crypto, Domain, Application, Infrastructure, Interface), 3 entities (EncryptedVote, ImmutableLogEntry, LogCheckpoint), 1 HTTP endpoint (GET encryption-key) + submission ผ่าน ballot confirm handoff, 4 PBT properties (P-VC1..P-VC4)
- **Cross-unit/integrations**: implement ballot-voting `BallotConfirmationConsumerPort`; provide `EncryptedVoteReaderPort` (counting-results); `ElectionKeyProviderPort` (stub now); publish `crypto.vote.submitted` (→ voter-registration)
- **D3 tech**: exponential ElGamal (`@noble/curves`/`@noble/hashes` ใน packages/crypto), client-side E2E, immutable log (hash chain + Merkle), NIZK Chaum-Pedersen, idempotent VoteToken, Hybrid TDD; testing = Unit + PBT + Integration (Testcontainers Postgres) + contract test + E2E smoke

---

## Decision Questions

### D4-1: Task Breakdown Strategy (วิธีแตกงาน)
**Question**: แตก tasks อย่างไร?
- 1) **ตาม Clean Architecture layer** (packages/crypto → domain → application → infrastructure → interface) — สอดคล้องกับ sibling units (ballot-voting/voter-registration) **(Recommended)**
- 2) ตาม use case (SubmitEncryptedVote, GetEncryptionKey, ...) แบบ vertical slice
- 3) ตาม component
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-2: Implementation Approach (TDD vs test-after)
**Question**: แนวทางการเขียน test เทียบกับ code?
- 1) **Hybrid TDD** — TDD สำหรับ crypto primitives + pure domain (P-VC1..P-VC4 เขียน property/test ก่อน) + test-after สำหรับ adapters/controller (ตาม D3-11) **(Recommended)**
- 2) Test-after ทั้งหมด
- 3) Full TDD ทุกชั้น
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-3: Component Priority (ลำดับความสำคัญ/สิ่งที่สร้างก่อน)
**Question**: สร้างส่วนใดก่อน?
- 1) **crypto primitives (packages/crypto) ก่อน** (ElGamal + Chaum-Pedersen + Merkle/HashChain พร้อม PBT) → domain → application → infrastructure → interface — primitives เป็นรากฐานที่ส่วนอื่นพึ่งพา **(Recommended)**
- 2) Schema/migration + repositories ก่อน แล้วค่อย crypto
- 3) Interface/endpoint ก่อน (outside-in)
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-4: Cross-Unit / External Dependency Strategy (จัดการ dependency ระหว่าง dev)
**Question**: จัดการ dependency ข้าม unit/ภายนอกระหว่างพัฒนาอย่างไร?
- 1) **Stub/mock adapter + contract test** — `StubElectionKeyProvider` (dev keypair) implement `ElectionKeyProviderPort` + contract test; provide `EncryptedVoteReaderPort` + implement ballot-voting `BallotConfirmationConsumerPort` ตาม contract; สลับเป็นของจริงเมื่อ counting-results พร้อม **(Recommended)**
- 2) รอ counting-results สร้าง key provider จริงก่อน (block)
- 3) Hardcode key ใน config ชั่วคราว
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-5: ballot-voting Handoff Coordination (ประสานการแก้ ballot-voting)
**Question**: D3-9/Risk #3 ระบุว่า `POST /ballot/confirm` ต้องขยาย body รับ `encryptedVote` และแทน `NoopBallotConfirmationConsumer`. จัดการอย่างไรใน tasks?
- 1) **Task ประสาน ballot-voting แยกชัดเจน** — เพิ่ม adapter `VoteCryptoBallotConfirmationConsumer` + แก้ ballot-voting confirm DTO/flow แบบ backward-compatible (ยอมรับทั้งมี/ไม่มี encryptedVote ระหว่าง transition) + integration test ปลายทาง **(Recommended)**
- 2) แก้ ballot-voting เต็มรูปแบบทันที (breaking) ใน task เดียว
- 3) เลื่อนการเชื่อม ballot-voting ไปเฟs implement ของ unit อื่น
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-6: Testing Scope (ขอบเขตการทดสอบใน tasks)
**Question**: รวม test ประเภทใดเป็น tasks?
- 1) **Unit + PBT (P-VC1..P-VC4) + Integration (Testcontainers Postgres) + contract test (ports) + E2E smoke** (ตาม D3-11) **(Recommended)**
- 2) Unit + PBT + Integration (ตัด E2E)
- 3) Unit + PBT เท่านั้น
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-7: Migration & Append-Only Enforcement (migration + บังคับ append-only)
**Question**: จัดการ Prisma migration + การบังคับ append-only ของ immutable log อย่างไร?
- 1) **Prisma migration (3 entities + enums) + DB trigger/permission บังคับ append-only (ImmutableLogEntry/LogCheckpoint) อยู่ใน infrastructure phase** + integration test ยืนยันว่า UPDATE/DELETE ถูกปฏิเสธ **(Recommended)**
- 2) Migration เท่านั้น (append-only บังคับที่ app layer)
- 3) ใช้ schema ที่มีอยู่ (pre-existing)
- 4) Other (please specify): _______

**Answer**: 1

---

### D4-8: Parallel Execution (การทำงานขนาน/waves)
**Question**: จัดลำดับ waves อย่างไร?
- 1) **Waves by layer** — crypto primitives + schema/migration ก่อน (sequential foundation), จากนั้น adapters อิสระ (Prisma repos / key-provider stub / ballot-confirmation consumer) ขนานกันได้, ปิดท้าย interface + E2E **(Recommended)**
- 2) Sequential ทั้งหมด
- 3) ขนานสูงสุดตั้งแต่ต้น
- 4) Other (please specify): _______

**Answer**: 1

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
<!-- Auto-populated after user fills answers. One line per decision. -->
- D4-1 breakdown: ตาม Clean Architecture layer (packages/crypto → domain → application → infrastructure → interface)
- D4-2 approach: Hybrid TDD (TDD crypto primitives + pure domain P-VC1..P-VC4 + test-after adapters/controller)
- D4-3 priority: crypto primitives (packages/crypto) ก่อน → domain → application → infrastructure → interface
- D4-4 externalDepStrategy: Stub/mock adapter + contract test (StubElectionKeyProvider + provide EncryptedVoteReaderPort + implement BallotConfirmationConsumerPort); สลับเป็นของจริงเมื่อ counting-results พร้อม
- D4-5 ballotHandoff: Task ประสาน ballot-voting แยกชัดเจน — VoteCryptoBallotConfirmationConsumer + ขยาย confirm DTO/flow แบบ backward-compatible + integration test ปลายทาง
- D4-6 testingScope: Unit + PBT (P-VC1..P-VC4) + Integration (Testcontainers Postgres) + contract test (ports) + E2E smoke
- D4-7 migration: Prisma migration (3 entities + enums) + DB trigger/permission บังคับ append-only (ImmutableLogEntry/LogCheckpoint) ใน infrastructure phase + integration test ยืนยัน UPDATE/DELETE ถูกปฏิเสธ
- D4-8 parallelExecution: Waves by layer (crypto primitives + schema/migration ก่อน, adapters ขนาน, interface + E2E ปิดท้าย)

---

## Validation Notes
- **[2026-06-26] D4 validation — ✅ ไม่พบ conflict.**
  - Testing strategy: ✅ D3 testing frameworks (Vitest/fast-check/Testcontainers/Playwright) มี test tasks รองรับครบ (D4-6) — PBT, integration, contract, E2E smoke
  - DB migration: ✅ D3 Postgres/Prisma มี migration task (D4-7) + append-only enforcement
  - Parallel coordination: ✅ D4-8 waves by layer มี sync point (primitives/schema ก่อน) — ไม่มี parallel แบบไร้การประสาน
  - Cross-unit: ✅ D4-4/D4-5 มี contract test + adapter ชัดเจน; ballot-voting handoff แบบ backward-compatible ลดความเสี่ยง breaking
  - Task count vs capacity: ✅ คาดประมาณ ~16-18 tasks, มี parallel execution (waves) — เหมาะกับ Medium team
  - หมายเหตุ: ElectionKeyProvider จริงรอ counting-results (documented เป็น risk ใน design); ใช้ stub + contract test ในระหว่างนี้

---

**Instructions**: ✅ Recommendations applied. Validation clean — proceeding to task generation.
