# Tasks Decisions (D4) — Unit: counting-results

## Context Summary
- **Unit**: counting-results — US-013 (threshold decryption), US-014 (results + universal verifiability), US-015 (individual verifiability)
- **Design**: 5 components (packages/crypto threshold, Domain, Application, Infrastructure, Interface), 5 entities, 5 endpoints, 4 PBT (P-CR1..P-CR4)
- **New crypto**: Shamir k-of-n split, verifiable partial decryption + DLEQ, homomorphic per-candidate tally, bounded discrete-log scaled for 4–5M
- **Cross-unit coordination (จาก vote-crypto code review)**: MJ-3 (vote-crypto → per-candidate 0/1 indicator-vector encoding), MJ-4 (receipt trackingId = voteToken), D3-3 (counting-results เป็นเจ้าของ `ElectionKeyProviderPort` แทน `StubElectionKeyProvider`)
- **D3 tech**: Shamir+DLEQ, homomorphic tally, trusted-dealer key (interim), poll.closed trigger + fail-closed guard, REST key-share, Hybrid TDD

---

## Decision Questions

### D4-1: Task Breakdown Strategy
**Question**: แตก tasks อย่างไร?
- 1) **ตาม Clean Architecture layer** (packages/crypto → domain → application → infrastructure → interface) สอดคล้อง sibling units **(Recommended)**
- 2) ตาม use case (vertical slice)
- 3) ตาม component
- 4) Other: _______

**Answer**: 1

---

### D4-2: Implementation Approach
**Question**: TDD vs test-after?
- 1) **Hybrid TDD** — TDD สำหรับ threshold crypto + tally domain (P-CR1..P-CR4 เขียนก่อน) + test-after adapters/controller **(Recommended)**
- 2) Test-after ทั้งหมด
- 3) Full TDD
- 4) Other: _______

**Answer**: 1

---

### D4-3: Component Priority
**Question**: สร้างส่วนใดก่อน?
- 1) **Threshold crypto primitives (packages/crypto) ก่อน** (Shamir + partial decrypt + DLEQ + scaled discrete-log + PBT) → domain → application → infrastructure → interface **(Recommended)**
- 2) Schema/migration ก่อน
- 3) Interface ก่อน (outside-in)
- 4) Other: _______

**Answer**: 1

---

### D4-4: Cross-Unit Coordination — vote-crypto MJ-3/MJ-4 + key provider handover
**Question**: จัดการการแก้ vote-crypto (encoding MJ-3, trackingId=voteToken MJ-4, ยก ElectionKeyProviderPort ให้ counting-results) อย่างไรใน tasks?
- 1) **Coordination tasks แยกชัดเจน + backward-compatible**: (a) เพิ่ม indicator-vector encoding ใน vote-crypto consumer (รองรับทั้งแบบเดิม/ใหม่ผ่าน flag), (b) ให้ vote-crypto คืน voteToken กลับ confirm hand-off → ballot-voting ใช้เป็น trackingId, (c) wire counting-results `ElectionKeyProviderPort` แทน stub ที่ app root; ทุกข้อมี integration test ข้าม unit **(Recommended)**
- 2) แก้ vote-crypto เต็มรูปแบบทันที (breaking) ใน task เดียว
- 3) เลื่อน MJ-3/MJ-4 (counting ใช้ decrypt-per-ballot + universal-only ไปก่อน)
- 4) Other: _______

**Answer**: 1

---

### D4-5: Encrypted-Vote Source & Trigger Integration
**Question**: เชื่อม vote-crypto reader + election-admin poll.closed อย่างไร?
- 1) **Bind vote-crypto `ENCRYPTED_VOTE_READER` + inclusion-proof port (sync in-process) + subscribe `admin.poll.closed` (idempotent consumer) + consume `ElectionConfigQueryPort` for poll guard** — ผ่าน contract tests **(Recommended)**
- 2) อ่าน DB ตรง (ห้าม — ข้าม boundary)
- 3) รับ encrypted votes ผ่าน event stream
- 4) Other: _______

**Answer**: 1

---

### D4-6: Testing Scope
**Question**: รวม test ประเภทใด?
- 1) **Unit + PBT (P-CR1..P-CR4) + Integration (Testcontainers Postgres) + contract test (EncryptedVoteReader/ElectionConfigQuery/PollClosed/ElectionKeyProvider) + E2E smoke** **(Recommended)**
- 2) Unit + PBT + Integration (ตัด E2E)
- 3) Unit + PBT เท่านั้น
- 4) Other: _______

**Answer**: 1

---

### D4-7: Migration & Append-Only Enforcement
**Question**: migration + บังคับ append-only ของผลที่เผยแพร่?
- 1) **Prisma migration (5 entities + enums) + DB trigger บังคับ append-only ของ TallyResult/DistrictResult หลัง publish** + integration test ยืนยัน UPDATE/DELETE ถูกปฏิเสธ; key shares เข้ารหัส at rest (KMS) **(Recommended)**
- 2) Migration เท่านั้น (append-only ที่ app layer)
- 3) ใช้ schema ที่มีอยู่
- 4) Other: _______

**Answer**: 1

---

### D4-8: Parallel Execution (waves)
**Question**: จัดลำดับ waves อย่างไร?
- 1) **Waves by layer** — threshold crypto primitives + schema/migration ก่อน (sequential foundation), จากนั้น adapters อิสระ (Prisma repos / key-lifecycle / vote-crypto+admin bindings / poll-closed consumer) ขนานกัน, ปิดท้าย interface + cross-unit coordination + E2E **(Recommended)**
- 2) Sequential ทั้งหมด
- 3) ขนานสูงสุดตั้งแต่ต้น
- 4) Other: _______

**Answer**: 1

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
<!-- Auto-populated after user fills answers. One line per decision. -->
- D4-1 breakdown: ตาม Clean Architecture layer (packages/crypto → domain → application → infrastructure → interface)
- D4-2 approach: Hybrid TDD (TDD threshold crypto + tally domain P-CR1..P-CR4 + test-after adapters/controller)
- D4-3 priority: Threshold crypto primitives (packages/crypto: Shamir + partial decrypt + DLEQ + scaled discrete-log) ก่อน → domain → application → infrastructure → interface
- D4-4 crossUnitCoordination: Coordination tasks แยกชัดเจน + backward-compatible — (a) indicator-vector encoding ใน vote-crypto (flag รองรับทั้งเก่า/ใหม่, MJ-3), (b) vote-crypto คืน voteToken กลับ confirm → ballot-voting ใช้เป็น trackingId (MJ-4), (c) wire counting-results ElectionKeyProviderPort แทน stub ที่ app root; มี integration test ข้าม unit
- D4-5 sourceTriggerIntegration: Bind vote-crypto ENCRYPTED_VOTE_READER + inclusion-proof port (sync) + subscribe admin.poll.closed (idempotent) + consume ElectionConfigQueryPort (poll guard); contract tests
- D4-6 testingScope: Unit + PBT (P-CR1..P-CR4) + Integration (Testcontainers Postgres) + contract test (EncryptedVoteReader/ElectionConfigQuery/PollClosed/ElectionKeyProvider) + E2E smoke
- D4-7 migration: Prisma migration (5 entities + enums) + DB trigger append-only TallyResult/DistrictResult หลัง publish + integration test (UPDATE/DELETE rejected); key shares เข้ารหัส at rest (KMS)
- D4-8 parallelExecution: Waves by layer (threshold crypto + schema/migration ก่อน, adapters ขนาน, interface + cross-unit coordination + E2E ปิดท้าย)

---

## Validation Notes
- **[2026-06-26] D4 validation — ✅ ไม่พบ conflict.**
  - Testing: ✅ D3 frameworks (Vitest/fast-check/Testcontainers/Playwright) มี test tasks ครบ (D4-6) — PBT P-CR1..P-CR4, integration, contract, E2E
  - DB migration: ✅ มี migration task (D4-7) + append-only enforcement + KMS-at-rest สำหรับ key shares
  - Parallel coordination: ✅ waves by layer มี sync point (primitives/schema ก่อน)
  - **Cross-unit**: ✅ D4-4 จัดการ vote-crypto MJ-3/MJ-4 + key-provider handover แบบ backward-compatible + cross-unit integration tests; ⚠️ การแก้ vote-crypto จะ mark vote-crypto artifacts เป็น touched — บันทึกใน audit ตอน implement (vote-crypto ผ่าน review แล้ว, การแก้นี้คือ resolution ของ MJ-3/MJ-4)
  - Task count vs capacity: ✅ คาด ~18-20 tasks, parallel waves — เหมาะ Medium team
  - หมายเหตุ: trusted-dealer key + scaled discrete-log เป็น interim/ปรับค่า — documented เป็น design risk

---

**Instructions**: ✅ Recommendations applied. Validation clean — proceeding to task generation.
