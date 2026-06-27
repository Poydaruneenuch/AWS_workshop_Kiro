# Design Decisions (D3) — Unit: counting-results

## Context Summary
- **Unit**: counting-results (FA-05) — นับคะแนนด้วย threshold decryption หลังปิดหีบ (US-013), แสดงผลแยกตำแหน่ง/เขต (US-014), individual + universal verifiability (US-015)
- **Stories**: US-013 (no-decrypt-before-close + threshold decrypt + นับ), US-014 (ผู้ว่าฯ รวม กทม. + สก. แยก 50 เขต + no-vote + turnout + universal verifiability), US-015 (ผู้ลงคะแนน verify vote ตนผ่าน tracking id + ไม่เปิดเผยเนื้อหา)
- **Depends on**: foundation (CryptoService/KMS, EventBus/Outbox, UnitOfWork/Prisma, AuditWriter, RBAC), vote-crypto (provide `EncryptedVoteReaderPort`: `listEncryptedVotes(electionId)` + `getMerkleRoot(electionId)`; exponential ElGamal ciphertexts), election-admin (`admin.poll.closed` event + `ElectionConfigQueryPort.getCandidates/getPollStatus`)
- **Upstream code review findings to resolve here (vote-crypto)**:
  - **MJ-3** — vote-crypto interim encoding เข้ารหัส "หมายเลขผู้สมัคร" (ไม่ใช่ 0/1 ต่อผู้สมัคร) ⇒ homomorphic tally ใช้ไม่ได้ทันที. D3-2 ต้องเลือก tally method โดยรู้ข้อจำกัดนี้
  - **MJ-4** — receipt `trackingId` (random) ≠ vote-crypto `voteToken` ⇒ US-015 ยังต่อไม่ถึง. D3-8 ต้องกำหนดวิธี bridge
- **Crypto gap**: `@election/crypto` มีเพียง single-key `decrypt` + `combineHomomorphic`; **ยังไม่มี threshold decryption / DKG / DLEQ proof** — unit นี้ต้องเพิ่ม
- **Settled by foundation (จะไม่ถามซ้ำ)**: monorepo, REST+OpenAPI, Postgres/Prisma, JWT/RBAC, response/error envelope, inter-unit comms (sync port + events/outbox), logging, base testing stack, encryption at rest (KMS)

---

## Decision Questions

### D3-1: Threshold Decryption Scheme (กลไกถอดรหัสแบบ threshold)
**Question**: US-013 ต้องการ "ไม่มีฝ่ายใดถอดรหัสได้ลำพัง". ใช้กลไกใด?
- 1) **Shamir secret sharing (k-of-n) + partial decryption + Lagrange combination** บน ElGamal sk — trustee แต่ละคนถือ share, ส่ง partial decryption + DLEQ proof, รวมเมื่อครบ threshold k **(Recommended)**
- 2) n-of-n (ต้องครบทุกคน — เปราะ ถ้าคนหายถอดไม่ได้)
- 3) Single key เก็บใน KMS (ไม่ใช่ threshold จริง — ขัด US-013.1)
- 4) Other: _______

**Answer**: 1

---

### D3-2: Tally Method (วิธีรวมคะแนน — ผูกกับ MJ-3)
**Question**: รวมคะแนนอย่างไร เมื่อรู้ว่า vote-crypto encoding ปัจจุบันเป็น "หมายเลขผู้สมัคร" (MJ-3)?
- 1) **Homomorphic tally** — ต้องประสานให้ vote-crypto เปลี่ยนเป็น per-candidate 0/1 indicator-vector (แก้ MJ-3); counting รวม ciphertext แบบ homomorphic แล้ว threshold-decrypt เฉพาะผลรวมต่อผู้สมัคร (ไม่เปิดเผยบัตรรายใบ — ballot secrecy แข็งแรงสุด) **(Recommended)**
- 2) Decrypt-per-ballot — threshold-decrypt บัตรรายใบแล้วนับ (ใช้กับ encoding ปัจจุบันได้เลย ไม่ต้องแก้ vote-crypto; แต่เปิดเผย plaintext รายใบ — พึ่ง unlinkability อย่างเดียวรักษาความลับ)
- 3) Hybrid — homomorphic เป็นหลัก + decrypt-per-ballot เป็น audit/recount path
- 4) Other: _______

**Answer**: 1

---

### D3-3: Threshold Key Generation & Public-Key Provisioning (สร้าง key + ส่ง public key ให้ vote-crypto)
**Question**: ใครสร้าง threshold key และเผยแพร่ public key ให้ vote-crypto `ElectionKeyProviderPort` (ตอนนี้เป็น StubElectionKeyProvider)?
- 1) **Trusted-dealer Shamir split (interim) + counting-results implement `ElectionKeyProviderPort`** — counting-results เป็นเจ้าของ key lifecycle, แตก shares ให้ trustees, เผยแพร่ public key; แทน StubElectionKeyProvider ของ vote-crypto **(Recommended; ยกระดับเป็น DKG ภายหลัง)**
- 2) Full DKG (distributed key generation, ไม่มี trusted dealer) — ปลอดภัยสุด แต่ซับซ้อนมากสำหรับตอนนี้
- 3) External HSM/KMS ถือ master + derive (ไม่ใช่ threshold หลายฝ่ายจริง)
- 4) Other: _______

**Answer**: 1

---

### D3-4: Counting Trigger & No-Decrypt-Before-Close (ทริกเกอร์ + กันถอดรหัสก่อนปิดหีบ)
**Question**: เริ่มนับเมื่อใด และบังคับ US-013.1 อย่างไร?
- 1) **Subscribe `admin.poll.closed` (idempotent) เปิดสถานะ TallySession=READY + guard ตรวจ poll state ผ่าน `ElectionConfigQueryPort.getPollStatus` ก่อนถอดรหัสทุกครั้ง** (fail-closed ถ้ายังไม่ปิด) **(Recommended)**
- 2) Manual trigger โดย EC_ADMIN เท่านั้น (ไม่ผูก event)
- 3) Event + manual ทั้งคู่ (event ตั้ง READY, admin กดเริ่มจริง)
- 4) Other: _______

**Answer**: 1

---

### D3-5: Key-Share Submission & Storage (รับ/เก็บ key share จาก trustee)
**Question**: trustee ส่ง decryption key share อย่างไร (command SubmitDecryptionKeyShare)?
- 1) **REST endpoint (RBAC EC_ADMIN/TRUSTEE) รับ partial decryption + DLEQ proof ต่อ trustee, เก็บใน Postgres (เข้ารหัส at rest ด้วย KMS), รวมเมื่อครบ threshold** — verify DLEQ ก่อนรับ **(Recommended)**
- 2) รับ raw key share (sk fragment) แล้ว server รวม (เสี่ยง — server เห็น share รวม)
- 3) Offline ceremony + import ไฟล์
- 4) Other: _______

**Answer**: 1

---

### D3-6: Results Model & Publication (โครงสร้างผล + เผยแพร่)
**Question**: เก็บ/เผยแพร่ผลอย่างไร (US-014)?
- 1) **TallyResult (ราก) + DistrictResult (50 เขต) + per-candidate VoteCount + NoVote count + turnout; publish `counting.results.published` (→ public-dashboard); persist Postgres (append-only หลัง publish)** **(Recommended)**
- 2) เก็บผลรวมก้อนเดียว (ไม่แยกเขต) — ขัด US-014.1
- 3) คำนวณ on-the-fly ทุกครั้ง (ไม่ persist)
- 4) Other: _______

**Answer**: 1

---

### D3-7: Universal Verifiability (ตรวจสอบผลรวมได้โดยสาธารณะ — US-014.3)
**Question**: ให้ใคร ๆ verify ความถูกต้องของผลรวมได้อย่างไร?
- 1) **เผยแพร่ decryption transcript: per-trustee DLEQ proofs + Merkle root ของ encrypted-vote log (จาก vote-crypto) + tally proof** เพื่อให้ตรวจสอบ independently ได้ **(Recommended)**
- 2) เผยแพร่เฉพาะผลรวม + hash (ตรวจได้จำกัด)
- 3) เลื่อนไปเฟสถัดไป
- 4) Other: _______

**Answer**: 1

---

### D3-8: Individual Verifiability — Bridge trackingId ↔ voteToken (US-015 / MJ-4)
**Question**: ผู้ลงคะแนนใช้ receipt `trackingId` verify ว่า vote ตนถูกบันทึก+นับ. ปัจจุบัน trackingId (random) ≠ vote-crypto `voteToken`. แก้อย่างไร?
- 1) **ประสานให้ receipt locator = vote-crypto `voteToken`** (vote-crypto คืน voteToken กลับผ่าน confirm hand-off, ballot-voting ใช้เป็น trackingId) แล้ว `VerifyVoteInclusion` เรียก vote-crypto inclusion proof (Merkle) + ยืนยันถูกนับ — แก้ MJ-4; รักษา unlinkability (token ยัง anonymous, ไม่เก็บ map ↔ voter) **(Recommended)**
- 2) สร้าง verification token แยกที่ผูก receipt↔bulletin (เพิ่ม mapping — เสี่ยง unlinkability)
- 3) เลื่อน US-015 (เปิดเฉพาะ universal verifiability)
- 4) Other: _______

**Answer**: 1

---

### D3-9: Encrypted-Vote Source (อ่าน encrypted votes มานับ)
**Question**: counting อ่าน encrypted votes จากไหน?
- 1) **vote-crypto `EncryptedVoteReaderPort` (sync in-process)** — `listEncryptedVotes(electionId)` + `getMerkleRoot(electionId)` ตามที่ vote-crypto provide ไว้แล้ว (foundation integration.md) **(Recommended)**
- 2) อ่าน DB ของ vote-crypto ตรง (ข้าม boundary — ห้าม)
- 3) รับผ่าน event stream
- 4) Other: _______

**Answer**: 1

---

### D3-10: Correctness & Property-Based Testing (MANDATORY)
**Question**: correctness properties (fast-check PBT) ใดสำหรับ unit นี้?
- 1) **4 properties** — P-CR1 threshold (k-1 shares ถอดไม่ได้, k shares ถอดได้), P-CR2 tally correctness (ผลรวมที่ถอด = ผลรวม plaintext จริง; homomorphic-sum ↔ decrypt สอดคล้อง), P-CR3 no-decrypt-before-close (ปฏิเสธก่อนปิดหีบเสมอ), P-CR4 verification soundness (DLEQ/inclusion proof valid→ผ่าน, tampered→ไม่ผ่าน) **(Recommended)**
- 2) 3 properties (ตัด P-CR4)
- 3) อื่น ๆ: _______
- 4) Other: _______

**Answer**: 1

---

### D3-11: Testing Scope & Approach
**Question**: ขอบเขต/แนวทางทดสอบ?
- 1) **Hybrid TDD** — TDD สำหรับ threshold crypto + tally domain (P-CR1..P-CR4 ใน packages/crypto + domain) + test-after adapters/controller; scope = Unit + PBT + Integration (Testcontainers Postgres) + contract test (EncryptedVoteReader/ElectionConfigQuery/PollClosed) + E2E smoke **(Recommended)**
- 2) Test-after ทั้งหมด
- 3) Unit + PBT เท่านั้น
- 4) Other: _______

**Answer**: 1

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
<!-- Auto-populated after user fills answers. One line per decision. -->
- D3-1 thresholdScheme: Shamir secret sharing (k-of-n) + partial decryption + Lagrange combination on ElGamal sk; per-trustee DLEQ proof
- D3-2 tallyMethod: Homomorphic tally — coordinate vote-crypto -> per-candidate 0/1 indicator-vector (fix MJ-3); combine ciphertext homomorphically then threshold-decrypt per-candidate totals only (ballot rายใบ ไม่ถูกเปิดเผย)
- D3-3 keyGeneration: Trusted-dealer Shamir split (interim) — counting-results owns key lifecycle, distributes shares, publishes public key; implements ElectionKeyProviderPort replacing vote-crypto StubElectionKeyProvider (upgrade to DKG later)
- D3-4 trigger: Subscribe admin.poll.closed (idempotent) -> TallySession READY + guard via ElectionConfigQueryPort.getPollStatus before every decrypt (fail-closed; no-decrypt-before-close US-013.1)
- D3-5 keyShareSubmission: REST endpoint (RBAC EC_ADMIN/TRUSTEE) receiving partial decryption + DLEQ proof per trustee; verify DLEQ before accept; store Postgres encrypted at rest (KMS); combine on threshold
- D3-6 resultsModel: TallyResult (root) + DistrictResult (50 districts) + per-candidate VoteCount + NoVote count + turnout; publish counting.results.published (-> public-dashboard); persist Postgres append-only after publish
- D3-7 universalVerifiability: Publish decryption transcript — per-trustee DLEQ proofs + encrypted-vote-log Merkle root (from vote-crypto) + tally proof for independent verification
- D3-8 individualVerifiability: Receipt locator = vote-crypto voteToken (coordinate hand-off so trackingId == voteToken; fix MJ-4); VerifyVoteInclusion uses vote-crypto Merkle inclusion proof + confirms counted; preserve unlinkability (anonymous token, no token<->voter map)
- D3-9 encryptedVoteSource: vote-crypto EncryptedVoteReaderPort (sync in-process) — listEncryptedVotes(electionId) + getMerkleRoot(electionId)
- D3-10 correctnessPbt: 4 properties — P-CR1 threshold (k-1 cannot decrypt, k can), P-CR2 tally correctness (decrypted total = true plaintext sum; homomorphic-sum <-> decrypt consistent), P-CR3 no-decrypt-before-close, P-CR4 verification soundness (DLEQ/inclusion valid->pass, tampered->fail)
- D3-11 testingScope: Hybrid TDD (threshold crypto + tally domain P-CR1..P-CR4) + test-after adapters/controller; Unit + PBT + Integration (Testcontainers Postgres) + contract test (EncryptedVoteReader/ElectionConfigQuery/PollClosed) + E2E smoke

---

## Validation Notes
- **[2026-06-26] D3 validation — ✅ ไม่พบ conflict (มี cross-unit coordination ต้องบันทึก).**
  - Foundation consistency: ✅ ใช้ KMS/CryptoService, EventBus/Outbox, UnitOfWork/Prisma, AuditWriter, RBAC ตาม foundation
  - Crypto compatibility: ✅ Shamir + DLEQ + homomorphic tally สร้างต่อยอดบน exponential ElGamal (`@election/crypto`) ที่มีอยู่ — threshold/DLEQ primitives เป็นส่วนเพิ่มใน unit นี้ (สอดคล้อง D3-1/D3-2)
  - **Cross-unit coordination (สำคัญ — เกิดจาก code review vote-crypto)**:
    - D3-2 + D3-3 ⇒ ต้องแก้ vote-crypto: (a) เปลี่ยน encoding เป็น per-candidate 0/1 indicator-vector (MJ-3), (b) ให้ counting-results เป็นเจ้าของ ElectionKeyProviderPort แทน StubElectionKeyProvider. ⚠️ การแก้นี้จะทำให้ artifacts ของ vote-crypto (encoding/ key provider) ถูกแก้ — บันทึกเป็น coordination task ในเฟส tasks
    - D3-8 ⇒ ต้องประสาน vote-crypto + ballot-voting ให้ receipt trackingId = voteToken (MJ-4)
  - Security: ✅ no-decrypt-before-close (D3-4 guard), threshold (D3-1), unlinkability คงไว้ (D3-8 token anonymous)
  - หมายเหตุ: trusted-dealer key (D3-3) เป็น interim — server เห็น key ตอน split; ยกระดับเป็น DKG ภายหลัง (documented risk)

---

**Instructions**: ✅ Recommendations applied. Validation clean (with cross-unit coordination noted) — proceeding to design generation.
