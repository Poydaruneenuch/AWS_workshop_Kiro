# Components — Unit: counting-results

## Overview
counting-results เป็น NestJS module ตาม Clean Architecture (domain → application → infrastructure → interface) reuse cross-cutting จาก foundation (CryptoService/SecretsProvider/KMS, AuditWriter, EventBus+Outbox, UnitOfWork/Prisma, RBAC). รับผิดชอบการนับคะแนนหลังปิดหีบด้วย **threshold decryption** (US-013), แสดงผลแยกผู้ว่าฯ รวม กทม. + สก. 50 เขต พร้อม turnout/no-vote และ **universal verifiability** (US-014), และ **individual verifiability** ให้ผู้ลงคะแนน verify vote ตน (US-015).

**Threshold crypto primitives ใหม่** อยู่ใน `packages/crypto` (ต่อยอด exponential ElGamal เดิม) — pure, isomorphic: Shamir secret sharing, partial decryption + Lagrange combination, DLEQ proof (Chaum-Pedersen equality-of-dlog) สำหรับ verifiable decryption.

> **Cross-unit coordination (จาก code review vote-crypto)**: unit นี้ (a) เปลี่ยน vote-crypto encoding เป็น per-candidate 0/1 indicator-vector เพื่อ homomorphic tally (MJ-3), (b) เป็นเจ้าของ `ElectionKeyProviderPort` แทน `StubElectionKeyProvider` ของ vote-crypto (D3-3), (c) ทำให้ receipt `trackingId = voteToken` เพื่อ US-015 (MJ-4). รายละเอียดงานอยู่ในเฟส tasks.

## Components

### 1. packages/crypto — Threshold primitives (pure, เพิ่มเติม)
- **Purpose**: threshold ElGamal decryption + verifiable decryption (DLEQ) ต่อยอดจาก ElGamal/Chaum-Pedersen ที่มีอยู่
- **Technology**: `@noble/curves` (secp256k1), `@noble/hashes` — pure TS
- **Exposes**:
  - `Shamir.split(sk, threshold k, shares n) -> KeyShare[]` + `Shamir.publicKeyFromShares(...)` (trusted-dealer; เผยแพร่ `pk`)
  - `partialDecrypt(share, c1) -> { partial: ECPoint, proof: DleqProof }` — trustee คำนวณ `share·c1` + DLEQ proof ว่า `log_G(shareePub) = log_c1(partial)`
  - `combinePartials(partials[], lagrangeCoeffs) -> M = sk·c1` แล้วนับ `m·G` ด้วย bounded discrete log (reuse) → ได้ผลรวมต่อผู้สมัคร
  - `Dleq.prove/verify` (Chaum-Pedersen equality of discrete logs) — verifiable partial decryption
- **Consumes**: existing `elgamal`/`curve`/`proof` modules
- **Key decisions**: 1) ถอดรหัสเฉพาะ **ผลรวม homomorphic** ต่อผู้สมัคร (ไม่ถอดบัตรรายใบ — ballot secrecy, D3-2); 2) ทุก partial decryption มี DLEQ proof (universal verifiability)

### 2. Domain — Tally model (`modules/counting-results/domain`, pure)
- **Purpose**: business rules ของการนับ/threshold/ผลลัพธ์
- **Exposes**:
  - Aggregate `TallySession` (root: `TallyResult`) — state machine `READY` → `COLLECTING_SHARES` → `DECRYPTED` → `PUBLISHED`; invariant: ห้ามเข้าสู่ decrypt ก่อน poll ปิด (US-013.1) และก่อนครบ threshold (US-013.3)
  - Entities: `TallyResult`, `DistrictResult` (ผลรายเขต), `KeyShareSubmission` (partial + DLEQ ต่อ trustee)
  - Value objects: `Threshold` (k-of-n), `VoteCount`, `VerificationProof` (transcript), `TrusteeId`
  - Domain service (pure) `HomomorphicTally` — รวม ciphertext ของผู้สมัครเดียวกัน (`combineHomomorphic`) ต่อ position/เขต ก่อนถอดรหัส
  - Domain service (pure) `ThresholdCombiner` — ตรวจ DLEQ + รวม partials ครบ threshold → ผลรวม; ปฏิเสธถ้า < threshold (US-013.3)
  - Domain events: `counting.votes.tallied`, `counting.results.published`
- **Consumes**: foundation domain primitives, `packages/crypto`
- **Key decisions**: 1) threshold + poll-closed เป็น precondition (fail-closed); 2) per-candidate/per-district aggregation เป็น pure logic → property-test (P-CR2)

### 3. Application — Use cases + ports (`modules/counting-results/application`, pure)
- **Use cases**:
  - `SubmitDecryptionKeyShare` (US-013): verify DLEQ → เก็บ partial; เมื่อครบ threshold เปลี่ยนสถานะพร้อม tally
  - `TallyVotes` (US-013/US-014): guard poll ปิด (`ElectionConfigQueryPort.getPollStatus`) → อ่าน encrypted votes (`EncryptedVoteReaderPort`) → `HomomorphicTally` ต่อผู้สมัคร/เขต → `ThresholdCombiner` ถอดรหัสผลรวม → สร้าง `TallyResult` + `DistrictResult` + turnout/no-vote
  - `PublishResults` (US-014): publish `counting.results.published` + เผยแพร่ transcript (DLEQ proofs + Merkle root + tally proof) — universal verifiability
  - `VerifyVoteInclusion` (US-015): รับ tracking id (= voteToken) → ขอ inclusion proof จาก vote-crypto + ยืนยันอยู่ในชุดที่นับ; ไม่เปิดเผยเนื้อหา
  - `GetResults` (US-014): อ่านผลที่เผยแพร่แล้ว (public read)
- **Ports**:
  - consumed: `EncryptedVoteReaderPort` (vote-crypto), `ElectionConfigQueryPort` (election-admin — poll status/candidates), `TallyResultRepository`, `KeyShareRepository`, `ElectionKeyLifecyclePort` (สร้าง/เก็บ threshold key + shares), `VoteInclusionProofPort` (vote-crypto Merkle inclusion)
  - **provided**: `ElectionKeyProviderPort` impl (เผยแพร่ public key ให้ vote-crypto แทน stub — D3-3); `ResultsQueryPort` (public-dashboard อ่านผล)
  - subscribe `admin.poll.closed`
- **Consumes**: foundation `EventBus`/`AuditWriter`/`Clock`/`UnitOfWork`/`CryptoService`/`SecretsProvider`

### 4. Infrastructure — adapters (`modules/counting-results/infrastructure`)
- **PrismaTallyResultRepository** (TallyResult/DistrictResult — append-only หลัง publish)
- **PrismaKeyShareRepository** (KeyShareSubmission — partial+DLEQ; sk shares เข้ารหัส at rest ด้วย KMS/CryptoService)
- **TrustedDealerKeyLifecycle** (implements `ElectionKeyLifecyclePort` + `ElectionKeyProviderPort`) — สร้าง threshold key (Shamir split), เก็บ public key, แจก shares; **แทน vote-crypto `StubElectionKeyProvider`** ใน wiring (D3-3)
- **EncryptedVoteReader binding** — inject vote-crypto `ENCRYPTED_VOTE_READER` token (sync in-process)
- **VoteInclusionProof binding** — เรียก vote-crypto inclusion proof (GetInclusionProof)
- **PollClosedConsumer** — subscribe `admin.poll.closed` (idempotent) → ตั้ง TallySession READY
- **Key decisions**: key shares เข้ารหัส at rest; การนับเป็น batch หลังปิดหีบ (ไม่ใช่ hot path)

### 5. Interface — HTTP (`modules/counting-results/interface`)
- **CountingController**:
  - `POST /api/v1/counting/{electionId}/key-shares` (RBAC EC_ADMIN/TRUSTEE) — ส่ง partial decryption + DLEQ (US-013)
  - `POST /api/v1/counting/{electionId}/tally` (RBAC EC_ADMIN) — เริ่มนับเมื่อครบ threshold (guard poll ปิด)
  - `POST /api/v1/counting/{electionId}/publish` (RBAC EC_ADMIN) — เผยแพร่ผล
  - `GET  /api/v1/counting/{electionId}/results` (public read-only) — ผลแยกตำแหน่ง/เขต + turnout (US-014)
  - `GET  /api/v1/counting/{electionId}/verify?trackingId=` (public) — individual verifiability (US-015), ไม่เปิดเผยเนื้อหา
- ใช้ foundation ResponseEnvelopeInterceptor + GlobalExceptionFilter + ZodValidationPipe

## Interactions
```
[election-admin] --admin.poll.closed--> [PollClosedConsumer] -> TallySession READY
[EC_ADMIN/TRUSTEE] --POST key-shares--> SubmitDecryptionKeyShare (verify DLEQ) -> KeyShareRepository
[EC_ADMIN] --POST tally--> TallyVotes
     guard getPollStatus(closed)  [vote-crypto] EncryptedVoteReaderPort.listEncryptedVotes
     -> HomomorphicTally (รวม ciphertext ต่อผู้สมัคร/เขต)
     -> ThresholdCombiner (verify DLEQ + รวม partials >= k) -> per-candidate totals
     -> TallyResult + DistrictResult + turnout/no-vote -> publish counting.votes.tallied
[EC_ADMIN] --POST publish--> PublishResults -> counting.results.published (-> public-dashboard) + transcript
[voter] --GET verify?trackingId--> VerifyVoteInclusion -> vote-crypto inclusion proof (Merkle) + counted? (no content)
[public] --GET results--> GetResults (per-position/per-district + turnout + universal-verify transcript)

provide ElectionKeyProviderPort --> vote-crypto (public key, แทน StubElectionKeyProvider)
provide ResultsQueryPort --> public-dashboard
```
