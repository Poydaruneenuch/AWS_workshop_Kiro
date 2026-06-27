# Design Decisions (D3) — Unit: vote-crypto

## Context Summary
- **Unit**: vote-crypto (FA-04) — เข้ารหัสบัตรแบบ end-to-end (US-011), รับประกัน unlinkability (US-012), จัดเก็บลง immutable append-only log
- **Stories**: US-011 (E2E encryption ก่อนออกจากเครื่องผู้ใช้ + ห้าม plaintext ฝั่ง server + append-only log), US-012 (unlinkability: แยก identity ออกจากเนื้อหา vote + แยกสถานะ "ใช้สิทธิ์แล้ว" + ปฏิเสธ+audit เมื่อพยายามโยง)
- **Depends on**: foundation (CryptoService/SecretsProvider/KMS, append-only AuditWriter+hash chain, EventBus+Outbox, UnitOfWork/Prisma, Cache), ballot-voting (`BallotConfirmationConsumerPort` ที่ provided ไว้ + event `voting.ballot.confirmed`)
- **Downstream**: counting-results (อ่าน encrypted votes จาก immutable log + threshold decryption), voter-registration (consume `vote.submitted` เพื่อ mark "ใช้สิทธิ์แล้ว"), bulletin board / individual verifiability (US-015)
- **Settled by foundation (จะ "ไม่" ถามซ้ำใน D3 นี้)**: monorepo strategy, REST + OpenAPI, PostgreSQL/Prisma, JWT/RBAC auth, response envelope + error format, inter-unit comms (sync API + domain events ผ่าน outbox), logging (Pino), base testing stack (Vitest/Testcontainers/Playwright/fast-check), encryption at rest (KMS) + in transit (TLS)

> **ขอบเขต D3 นี้**: เฉพาะการตัดสินใจที่เป็น crypto-specific ของ vote-crypto เท่านั้น

---

## Decision Questions

### D3-1: Vote Encryption Scheme (รูปแบบการเข้ารหัสบัตร)
**Question**: ใช้ public-key scheme ใดเข้ารหัสเนื้อหาบัตร โดยต้อง **รองรับ threshold decryption** ที่ counting-results จะนับคะแนนหลังปิดหีบ (US-013)?
- 1) **Exponential ElGamal บน elliptic curve** (additively homomorphic — รวมคะแนนแบบ homomorphic ได้ + รองรับ threshold decryption ตรง ๆ ผ่าน distributed key) **(Recommended)**
- 2) Paillier cryptosystem (additively homomorphic; threshold variant ซับซ้อนและ lib บน TS น้อย)
- 3) Hybrid envelope (ECIES/RSA-OAEP หุ้ม symmetric key) — ไม่ homomorphic, ต้องถอดรหัสทีละใบแล้วนับ
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-2: End-to-End Encryption Boundary (จุดที่เข้ารหัส)
**Question**: US-011 กำหนดว่า "บัตรถูกเข้ารหัสก่อนออกจากเครื่องผู้ใช้". ballot-voting ปัจจุบัน seal selections ฝั่ง server ชั่วคราว (SealedBallotRepository) รอ unit นี้. จะ implement E2E จริงอย่างไร?
- 1) **True client-side E2E** — เบราว์เซอร์ (apps/web) เข้ารหัสด้วย election public key ก่อนส่ง ciphertext (+ proof) มาที่ vote-crypto โดยตรง; server ไม่เคยเห็น plaintext; เลิกใช้ server-side sealing **(Recommended)**
- 2) Interim server-side encryption ที่ vote-crypto ตอนนี้ (รับ sealed selections จาก ballot-voting) แล้วค่อย migrate ไป client-side ภายหลัง
- 3) Hybrid — client-side encrypt พร้อม server-side path เป็น fallback
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-3: Crypto Library (ไลบรารี cryptography)
**Question**: ใช้ไลบรารีใด implement ElGamal/EC primitives + ZK proofs (ใช้ได้ทั้ง client `apps/web` และ server, อยู่ใน `packages/crypto`)?
- 1) **@noble/curves + @noble/hashes** (audited, pure TS, ไม่มี native dep, รันได้ทั้ง browser/Node, สร้าง ElGamal/Chaum-Pedersen เองบน secp256k1/ed25519) **(Recommended)**
- 2) libsodium-wrappers (เร็ว, audited; แต่ไม่มี ElGamal/threshold สำเร็จรูป ต้องประกอบเอง)
- 3) node-forge / native crypto (เหมาะ RSA/AES; ไม่เหมาะ EC ElGamal homomorphic)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-4: Unlinkability Mechanism (กลไกแยก identity ออกจาก vote)
**Question**: US-012 ต้องการให้ encrypted vote ไม่ผูกกับ identity ผู้ลงคะแนน. ใช้กลไกใด?
- 1) **Anonymous VoteToken + แยก store เด็ดขาด** — EncryptedVote เก็บโดยอ้างเฉพาะ opaque VoteToken (ไม่มี FK/คอลัมน์ voterId); สถานะ "ใช้สิทธิ์แล้ว" เก็บคนละ aggregate/ตาราง (voter-registration) keyed by voterId; ไม่มีตารางใดเก็บ mapping token↔voter **(Recommended)**
- 2) Blind signature token — ballot-voting ออก blind-signed token, vote-crypto verify โดยไม่รู้ผู้ถือ (unlinkability เชิงคณิตศาสตร์แข็งแรงกว่า แต่ซับซ้อนกว่า)
- 3) Re-encryption mixnet — สับเปลี่ยน ciphertext ก่อนนับ (หนัก, เกินขอบเขต MVP)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-5: Immutable Log / Bulletin Board Structure (โครงสร้าง log ที่แก้ไขไม่ได้)
**Question**: จัดเก็บ encrypted votes แบบ append-only ที่ตรวจจับการแก้ไข/เพิ่ม/ลบได้ (US-011 ข้อ3, US-017 bulletin board, US-015 individual verifiability) อย่างไร?
- 1) **Append-only table + hash chain + Merkle root ต่อ batch** — hash chain ให้ลำดับ/tamper-evidence (reuse แนวทาง foundation AuditWriter), Merkle tree ให้ inclusion proof แก่ผู้ลงคะแนน (US-015) และ root เผยแพร่ได้ **(Recommended)**
- 2) Append-only table + hash chain เท่านั้น (ไม่มี Merkle inclusion proof — verify ต้องสแกนทั้ง log)
- 3) External ledger / QLDB (เกินขอบเขต, เพิ่ม dependency)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-6: Ballot Well-Formedness Proof (พิสูจน์ความถูกต้องของบัตรโดยไม่ถอดรหัส)
**Question**: เพื่อรับประกันว่า ciphertext เป็นบัตรที่ valid (เช่น เลือกในช่วงที่อนุญาต) โดยไม่ต้องถอดรหัส และรองรับ universal verifiability — ใช้ NIZK proof หรือไม่?
- 1) **มี NIZK proof (disjunctive Chaum-Pedersen)** สร้าง client-side ส่งมาพร้อม ciphertext; vote-crypto verify ก่อน append (ปฏิเสธบัตร malformed โดยไม่เห็นเนื้อหา) **(Recommended)**
- 2) ไม่มี proof ตอนนี้ — trust client + ตรวจความถูกต้องตอนนับ (counting); ใส่ proof ภายหลัง
- 3) เลื่อน proof ไปทำที่ counting-results ทั้งหมด
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-7: Submission Idempotency & VoteToken (กันส่งซ้ำ/idempotent)
**Question**: กันการบันทึก encrypted vote ซ้ำ (retry/double submit) อย่างไร?
- 1) **VoteToken opaque (random) + DB unique constraint + SubmitEncryptedVote idempotent (insert-or-ignore)** — สอดคล้องกับ pattern ของ ballot-voting/voter-registration **(Recommended)**
- 2) Idempotency key จาก ballotSessionId เท่านั้น
- 3) ไม่กันที่ระดับ store (พึ่ง business flow ด้านบน)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-8: Election Encryption Key Provisioning (ที่มาของ public key สำหรับเข้ารหัส)
**Question**: client/vote-crypto ต้องใช้ "election public key" (ซึ่ง private share ถือโดย trustees ใน counting-results ที่ยังไม่ build) — จะจัดหาอย่างไร?
- 1) **`ElectionKeyProviderPort` (provided port)** — counting-results/election-admin จะ implement ภายหลัง (เผยแพร่ public key ของ election); ตอนนี้ stub adapter สร้าง keypair สำหรับ dev + contract test; client ดึง public key ผ่าน endpoint **(Recommended)**
- 2) vote-crypto generate/manage election keypair เอง (ผิดหลัก separation — ผู้เข้ารหัสไม่ควรถือ key ถอดรหัส)
- 3) เก็บ public key ใน config/Secrets Manager คงที่
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-9: ballot-voting Handoff Integration (การรับบัตรที่ยืนยันแล้ว)
**Question**: vote-crypto รับ "บัตรที่ยืนยันแล้ว" จาก ballot-voting อย่างไร เมื่อใช้ true client-side E2E (D3-2 ตัวเลือก 1)?
- 1) **vote-crypto implement `BallotConfirmationConsumerPort`** (แทน Noop stub) — client ส่ง ciphertext+proof ผ่าน confirm flow; vote-crypto persist EncryptedVote แล้ว ballot-voting ลบ SealedBallot; publish `vote.submitted` **(Recommended)**
- 2) vote-crypto เปิด endpoint แยกของตัวเอง (`POST /api/v1/votes`) ให้ client ส่ง ciphertext ตรง; ballot-voting แค่บันทึก session/receipt
- 3) subscribe event `voting.ballot.confirmed` แล้วดึง sealed ballot มาเข้ารหัสฝั่ง server (= interim server-side, ขัดกับ E2E)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-10: Correctness & Property-Based Testing (MANDATORY)
**Question**: กำหนด correctness properties (fast-check PBT) ใดสำหรับ unit นี้?
- 1) **4 properties** — P-VC1 unlinkability (ไม่มี store ใดเก็บ mapping identity↔ciphertext), P-VC2 immutable-log integrity (append-only + hash-chain/Merkle ตรวจจับ tamper), P-VC3 encryption round-trip & no-plaintext-leak (decrypt∘encrypt = m; server ไม่เก็บ plaintext), P-VC4 ZK proof soundness/completeness (proof ถูกต้อง→ผ่าน, malformed→ถูกปฏิเสธ) **(Recommended)**
- 2) 3 properties (P-VC1, P-VC2, P-VC3 — ตัด proof property ถ้า D3-6 = ไม่มี proof)
- 3) อื่น ๆ (ระบุ): _______
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-11: Testing Scope & Approach (ขอบเขต/วิธีทดสอบ)
**Question**: ขอบเขตและแนวทางการทดสอบของ unit นี้?
- 1) **Hybrid TDD** — TDD สำหรับ pure crypto domain (P-VC1..P-VC4) + test-after สำหรับ adapters/controller; scope = Unit + PBT + Integration (Testcontainers Postgres) + contract test (ElectionKeyProvider/BallotConfirmation ports) + E2E smoke **(Recommended)**
- 2) Test-after ทั้งหมด (Unit + Integration)
- 3) เฉพาะ Unit + PBT (เลื่อน integration)
- 4) Other (please specify): _______

**Answer**: 1

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
<!-- Auto-populated after user fills answers. One line per decision. -->
- D3-1 encryptionScheme: Exponential ElGamal บน elliptic curve (additively homomorphic + รองรับ threshold decryption ตรง ๆ)
- D3-2 e2eBoundary: True client-side E2E — เบราว์เซอร์เข้ารหัสด้วย election public key ก่อนส่ง ciphertext+proof; server ไม่เห็น plaintext; เลิก server-side sealing
- D3-3 cryptoLibrary: @noble/curves + @noble/hashes (pure TS, audited, รันได้ทั้ง browser/Node) ใน packages/crypto
- D3-4 unlinkability: Anonymous VoteToken + แยก store เด็ดขาด (EncryptedVote อ้างเฉพาะ opaque VoteToken, ไม่มี voterId/FK; สถานะ "ใช้สิทธิ์แล้ว" อยู่ voter-registration; ไม่มี mapping token↔voter)
- D3-5 immutableLog: Append-only table + hash chain + Merkle root ต่อ batch (tamper-evidence + inclusion proof สำหรับ US-015)
- D3-6 wellFormednessProof: มี NIZK proof (disjunctive Chaum-Pedersen) สร้าง client-side; vote-crypto verify ก่อน append
- D3-7 submissionIdempotency: VoteToken opaque (random) + DB unique constraint + SubmitEncryptedVote idempotent (insert-or-ignore)
- D3-8 keyProvisioning: ElectionKeyProviderPort (provided port) — counting-results/admin implement ภายหลัง; stub adapter สร้าง keypair + contract test ตอนนี้; client ดึง public key ผ่าน endpoint
- D3-9 ballotHandoff: vote-crypto implement BallotConfirmationConsumerPort (แทน Noop stub); persist EncryptedVote → ballot-voting ลบ SealedBallot → publish vote.submitted
- D3-10 correctnessPbt: 4 properties — P-VC1 unlinkability, P-VC2 immutable-log integrity, P-VC3 encryption round-trip & no-plaintext-leak, P-VC4 ZK proof soundness/completeness
- D3-11 testingScope: Hybrid TDD (TDD pure crypto domain P-VC1..P-VC4 + test-after adapters/controller); Unit + PBT + Integration (Testcontainers Postgres) + contract test (ports) + E2E smoke

---

## Validation Notes
- **[2026-06-26] D3 validation — ✅ ไม่พบ conflict.**
  - Foundation consistency: ✅ ใช้ CryptoService/SecretsProvider/KMS, EventBus+Outbox, UnitOfWork/Prisma, AuditWriter (hash chain), CacheStore ตาม foundation; ไม่มีการกำหนด stack ขัดกัน
  - Technology compatibility: ✅ @noble/curves เป็น pure TS เข้ากับ Node 20/TS 5.4 และรันบน Next.js client ได้ (สอดคล้อง D3-2 client-side)
  - Security/unlinkability: ✅ D3-2 (client-side E2E) + D3-4 (anonymous token, แยก store) + D3-6 (NIZK) + D3-5 (immutable log) สอดคล้องและเสริมกัน รองรับ US-011/US-012 และ universal/individual verifiability
  - Cross-unit: ✅ D3-8 (ElectionKeyProviderPort stub) และ D3-9 (implement BallotConfirmationConsumerPort) สอดคล้องกับ ballot-voting (provided port + SealedBallot) และเตรียม contract ให้ counting-results (threshold decryption ของ ElGamal)
  - หมายเหตุ: counting-results ยัง pending — election key provisioning ใช้ stub keypair (dev) จนกว่าจะมี trustee/threshold key generation จริง (documented เป็น risk)

---

**Instructions**: ✅ Recommendations applied. Validation clean — proceeding to design generation.
