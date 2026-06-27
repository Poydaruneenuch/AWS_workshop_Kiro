# Components — Unit: vote-crypto

## Overview
vote-crypto เป็น NestJS module ตาม Clean Architecture (domain → application → infrastructure → interface) reuse cross-cutting จาก foundation (CryptoService/SecretsProvider/KMS, AuditWriter+hash chain, EventBus+Outbox, UnitOfWork/Prisma, CacheStore, Clock). รับผิดชอบหัวใจด้านความลับ/ความถูกต้องของบัตร: เข้ารหัสบัตรแบบ end-to-end ก่อนออกจากเครื่องผู้ใช้ (US-011), แยก identity ออกจากเนื้อหา vote — unlinkability (US-012), และจัดเก็บลง immutable append-only log (hash chain + Merkle).

**E2E ที่แท้จริง (D3-2)**: การเข้ารหัสเกิดที่เบราว์เซอร์ (apps/web) ด้วย election public key — server ไม่เคยเห็น plaintext. unit นี้จึงมี 2 ฝั่ง: (1) crypto primitives ใน `packages/crypto` (pure, ใช้ได้ทั้ง client/server) และ (2) backend module ที่ verify + persist + log ciphertext.

> Crypto primitives เป็น **pure computation** (ไม่มี IO) จึงวางใน `packages/crypto` และถูกใช้โดย domain layer ได้โดยไม่ละเมิด Dependency Rule (ไม่มี framework/ORM/network)

## Components

### 1. packages/crypto — Crypto Primitives (pure, shared client+server)
- **Purpose**: ElGamal encryption/decryption + NIZK proof + Merkle/hash utilities ที่ใช้ร่วมกันระหว่างเบราว์เซอร์และ backend
- **Technology**: `@noble/curves` (secp256k1/ed25519) + `@noble/hashes` (pure TS, audited, ไม่มี native dep) (D3-3)
- **Exposes**:
  - `ElGamal.encrypt(pk, message, randomness) -> Ciphertext` / `ElGamal.combineHomomorphic(cts) -> Ciphertext` (additively homomorphic — exponential ElGamal, D3-1)
  - `ElGamal.thresholdDecrypt(...)` helper signatures (decrypt ใช้จริงที่ counting-results เมื่อรวม key share ครบ threshold)
  - `ChaumPedersen.prove(...) / verify(proof, ciphertext, pk) -> boolean` — disjunctive NIZK พิสูจน์ว่า plaintext อยู่ในเซตที่อนุญาต (D3-6)
  - `Merkle.buildRoot(leaves) / Merkle.inclusionProof(leaf, leaves)`; `HashChain.entryHash(prevHash, payload)`
- **Consumes**: —
- **Key decisions**: 1) exponential ElGamal เพื่อรองรับ homomorphic tally + threshold decryption ที่ counting (D3-1); 2) pure & isomorphic — โค้ดเดียวกัน encrypt ที่ client และ verify ที่ server

### 2. Domain — Encrypted vote model (`modules/vote-crypto/domain`)
- **Purpose**: business rules + invariants ของ encrypted vote / immutable log (pure TS, ไม่มี IO)
- **Exposes**:
  - Aggregate `EncryptedVoteLog` (root: `EncryptedVote`) — encrypted vote หนึ่งใบ: `VoteToken` (anonymous, opaque), `Ciphertext`, `CryptoProof`, `electionId`, `districtCode` — **ไม่มี field ใดอ้างถึง voter/identity** (US-012.1)
  - Entity `ImmutableLogEntry` — `sequence`, `prevHash`, `entryHash`, `leafHash` (hash ของ token+ciphertext+proof) — tamper-evident chain
  - Value objects: `Ciphertext`, `VoteToken` (anonymous), `CryptoProof`, `MerkleRoot`
  - Domain service (pure) `BallotEncryptionVerifier` — verify `ChaumPedersen` proof + ciphertext well-formedness ก่อน append (P-VC4); ปฏิเสธบัตร malformed โดยไม่เห็นเนื้อหา
  - Domain service (pure) `ImmutableLogChain` — คำนวณ `entryHash = hash(prevHash + leafHash)` + ตรวจ integrity ของทั้ง chain (P-VC2)
  - Domain service (pure) `IdentityLinkageGuard` — ปฏิเสธ + ส่งสัญญาณ audit เมื่อมีการพยายามผูก identity↔ciphertext (US-012.3)
- **Consumes**: foundation domain primitives (Result, AppError), `packages/crypto`
- **Key decisions**: 1) EncryptedVote ไม่เก็บ voterId เด็ดขาด (D3-4); 2) verify proof เป็น precondition ของ append (fail-closed)

### 3. Application — Use cases + ports (`modules/vote-crypto/application`)
- **Purpose**: orchestrate การรับ ciphertext, verify, append log, publish event ผ่าน ports (ไม่รู้จัก framework/IO)
- **Use cases**:
  - `SubmitEncryptedVote` (US-011/US-012): รับ `{ ballotSessionId, districtCode, ciphertext, proof }` (จาก ballot confirm handoff) → `BallotEncryptionVerifier.verify` → สร้าง anonymous `VoteToken` (random opaque) → append `EncryptedVote` + `ImmutableLogEntry` (hash chain) แบบ atomic (UnitOfWork) → publish `crypto.vote.submitted` `{ voteToken, occurredAt }` (ไม่มี identity) → คืน `VoteToken` กลับเป็น verification locator. **Idempotent** ต่อ ballotSessionId/voteToken (insert-or-ignore, D3-7)
  - `GetElectionEncryptionKey` (US-011): คืน election public key + group params ให้ client ไปเข้ารหัส (ดึงผ่าน `ElectionKeyProviderPort`, cache สั้น)
  - `AppendBulletinCheckpoint` (US-011.3): สร้าง/เผยแพร่ Merkle root ของ batch ล่าสุด (รากฐาน bulletin board / inclusion proof — US-017/US-015 ที่ unit อื่น/deferred)
  - `GetInclusionProof` (enable US-015): สร้าง Merkle inclusion proof ของ voteToken (ใช้โดย counting/individual verifiability ภายหลัง)
- **Ports**:
  - consumed: `ElectionKeyProviderPort` (counting-results/election-admin จะ implement; stub now — D3-8), `EncryptedVoteRepository`, `ImmutableLogRepository`, foundation `EventBus`/`AuditWriter`/`Clock`/`UnitOfWork`/`CacheStore`/`CryptoService`
  - **provided-for-downstream**: `EncryptedVoteReaderPort` (counting-results อ่าน encrypted votes จาก immutable log — ตาม foundation integration.md); implement ballot-voting `BallotConfirmationConsumerPort`
- **Consumes**: `packages/crypto`, foundation ports
- **Key decisions**: 1) verify-before-append (fail-closed); 2) publish event payload ไม่มี identity (unlinkability boundary, D3-4); 3) idempotent submission (D3-7)

### 4. Infrastructure — adapters (`modules/vote-crypto/infrastructure`)
- **PrismaEncryptedVoteRepository** (implements `EncryptedVoteRepository` + `EncryptedVoteReaderPort`) — ตาราง `EncryptedVote` **ไม่มีคอลัมน์ voterId**; unique(voteToken) สำหรับ idempotency (D3-7); reader ให้ counting-results อ่าน batch
- **PrismaImmutableLogRepository** (implements `ImmutableLogRepository`) — ตาราง `ImmutableLogEntry` append-only (DB trigger ห้าม UPDATE/DELETE เช่นเดียวกับ foundation AuditEntry) + `LogCheckpoint` (published Merkle root)
- **VoteCryptoBallotConfirmationConsumer** (implements ballot-voting `BallotConfirmationConsumerPort`) — แทน `NoopBallotConfirmationConsumer` เดิม; เรียก `SubmitEncryptedVote` (D3-9)
- **StubElectionKeyProvider** (implements `ElectionKeyProviderPort`) — สร้าง dev ElGamal keypair (เก็บ public key, private key สำหรับ test เท่านั้น) + **contract test**; แทนที่ด้วย threshold key จาก counting-results/trustees เมื่อพร้อม (D3-8)
- **EncryptedVoteReader binding** — export token `ENCRYPTED_VOTE_READER` ให้ counting-results inject (sync in-process)
- **Key decisions**: 1) append-only บังคับที่ DB; 2) crypto verify ใช้ pure `packages/crypto` (ไม่มี secret ฝั่ง verify path)

### 5. Interface — HTTP (`modules/vote-crypto/interface`)
- **VoteCryptoController** (RBAC: VOTER ผ่าน foundation `AuthGuard`):
  - `GET /api/v1/votes/encryption-key?electionId={id}` — คืน election public key + group params สำหรับ client-side E2E (US-011)
- ใช้ foundation `ResponseEnvelopeInterceptor` + `GlobalExceptionFilter` + `ZodValidationPipe`
- **หมายเหตุ flow**: การ "ส่ง encrypted vote" ไม่เปิดเป็น public endpoint แยก แต่ไหลผ่าน ballot-voting `POST /ballot/confirm` (client แนบ `encryptedVote { ciphertext, proof }`) → ballot-voting เรียก `BallotConfirmationConsumerPort` → `SubmitEncryptedVote` (D3-9 option 1) — รักษา single voter-facing flow และกันการส่ง ciphertext นอกบริบท session

## Interactions
```
[apps/web client]
  1) GET /api/v1/votes/encryption-key ─▶ [VoteCryptoController] ─▶ GetElectionEncryptionKey ─▶ ElectionKeyProviderPort(stub)
  2) เข้ารหัส selections ฝั่ง client (packages/crypto: ElGamal.encrypt + ChaumPedersen.prove)
  3) POST /api/v1/ballot/confirm { electionId, encryptedVote }  ─▶ [ballot-voting ConfirmBallot]
         └─▶ BallotConfirmationConsumerPort (vote-crypto impl)
                 └─▶ [SubmitEncryptedVote]
                       → BallotEncryptionVerifier.verify (ChaumPedersen)         (P-VC4)
                       → VoteToken (random)                                       (D3-4/D3-7)
                       → UnitOfWork { EncryptedVoteRepository.append + ImmutableLogRepository.append(hashChain) }  (P-VC2)
                       → EventBus.publish "crypto.vote.submitted" { voteToken }    (unlinkability — P-VC1)
                       → AuditWriter.record (no vote content)
                       ◀ return VoteToken (→ ballot-voting ใช้เป็น trackingId ใน receipt)

[counting-results (later)] ──EncryptedVoteReaderPort──▶ อ่าน encrypted votes + Merkle proof → threshold decrypt + tally
[voter-registration] ◀── "crypto.vote.submitted" ── mark "ใช้สิทธิ์แล้ว" (keyed by voterId, แยก store — US-012.2)
```
Data flow: ciphertext + proof เท่านั้นที่ออกจาก client → verify → append (atomic) → event ไม่มี identity. ไม่มีจุดใดเก็บ mapping voterId↔voteToken ในฝั่ง vote-crypto (US-012.1).
