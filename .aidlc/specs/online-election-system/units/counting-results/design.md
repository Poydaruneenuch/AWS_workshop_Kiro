# Design Document: counting-results

## Summary
- **Architecture**: NestJS module ตาม Clean Architecture (สืบทอด convention จาก foundation) — domain/application pure (รวม threshold crypto ใน `packages/crypto`), infrastructure/interface adapters
- **Stack**: TS/NestJS + PostgreSQL/Prisma (5 ตารางใหม่) + `@noble/curves`/`@noble/hashes` (threshold ElGamal + DLEQ) + foundation CryptoService/KMS/AuditWriter/EventBus/UnitOfWork/RBAC
- **Components**: 5 — packages/crypto (Shamir + partial decrypt + DLEQ), Domain (TallySession + HomomorphicTally + ThresholdCombiner), Application (5 use cases + ports), Infrastructure (Prisma repos + trusted-dealer key lifecycle + vote-crypto reader binding + poll-closed consumer), Interface (CountingController)
- **Entities**: 5 — TallySession, KeyShareSubmission, TallyResult, DistrictResult, ElectionThresholdKey
- **Endpoints**: 5 — POST key-shares, POST tally, POST publish, GET results (public), GET verify (public)
- **Integrations**: vote-crypto `EncryptedVoteReaderPort` + inclusion proof; election-admin `ElectionConfigQueryPort` + `admin.poll.closed`; provide `ElectionKeyProviderPort` (แทน vote-crypto stub) + `ResultsQueryPort` (public-dashboard); publish `counting.results.published`
- **Testing**: PBT Yes — P-CR1 threshold, P-CR2 tally correctness, P-CR3 no-decrypt-before-close, P-CR4 verification soundness (Hybrid TDD)
- **Key Decisions**: Shamir k-of-n + DLEQ verifiable decryption; homomorphic tally (per-candidate 0/1); trusted-dealer key (interim) owns ElectionKeyProviderPort; trigger via poll.closed + fail-closed guard; universal transcript + individual inclusion (trackingId = voteToken)

## Architecture

### Context (ภายใน modular monolith)
```
[election-admin] ──admin.poll.closed──▶ [PollClosedConsumer] ─▶ TallySession READY
[EC_ADMIN/TRUSTEE] ─POST /counting/{id}/key-shares─▶ SubmitDecryptionKeyShare (verify DLEQ)
[EC_ADMIN] ─POST /counting/{id}/tally─▶ TallyVotes
     │ guard getPollStatus(closed)  ◀── election-admin ElectionConfigQueryPort
     │ read encrypted votes         ◀── vote-crypto EncryptedVoteReaderPort
     ├─ HomomorphicTally (รวม ciphertext ต่อผู้สมัคร/เขต)
     └─ ThresholdCombiner (verify DLEQ + รวม partials ≥ k) ─▶ per-candidate totals
[EC_ADMIN] ─POST /publish─▶ counting.results.published ─▶ [public-dashboard]
[voter] ─GET /verify?trackingId─▶ vote-crypto inclusion proof (Merkle) + counted? (no content)

provide ElectionKeyProviderPort ─▶ vote-crypto (public key; แทน StubElectionKeyProvider)
provide ResultsQueryPort        ─▶ public-dashboard
```

### Technology Stack
- **Backend**: NestJS 10 (Node 20, TS 5.4) — module ใน modular monolith
- **Database**: PostgreSQL 15 + Prisma 5 (append-only ผลหลัง publish ด้วย DB trigger)
- **Crypto**: threshold ElGamal (Shamir k-of-n) + DLEQ (Chaum-Pedersen equality-of-dlog) ใน `packages/crypto` (pure, ต่อยอด exponential ElGamal เดิม)
- **Reuse จาก foundation**: CryptoService/SecretsProvider/KMS (key material at rest), EventBus + Outbox, UnitOfWork/Prisma, AuditWriter, RBAC

### Key Design Decisions
1. **Threshold = Shamir k-of-n + verifiable partial decryption (D3-1)** — ไม่มีฝ่ายใดถอดลำพัง (US-013.2); ทุก partial มี DLEQ proof (universal verifiability)
2. **Homomorphic tally (D3-2)** — รวม ciphertext ของผู้สมัครเดียวกันแบบ homomorphic แล้ว threshold-decrypt เฉพาะ "ผลรวม" → ไม่เปิดเผยบัตรรายใบ (ballot secrecy แข็งแรงสุด). ต้องประสานให้ vote-crypto เข้ารหัสแบบ per-candidate 0/1 indicator-vector (แก้ MJ-3)
3. **Trusted-dealer key lifecycle (interim, D3-3)** — counting-results เป็นเจ้าของ threshold key + เผยแพร่ public key ผ่าน `ElectionKeyProviderPort` **แทน** `StubElectionKeyProvider` ของ vote-crypto; ยกระดับเป็น DKG ภายหลัง
4. **No-decrypt-before-close (D3-4)** — subscribe `admin.poll.closed` ตั้ง READY + fail-closed `getPollStatus` guard ก่อนถอดรหัสทุกครั้ง (US-013.1)
5. **Individual verifiability (D3-8)** — receipt `trackingId = voteToken` (แก้ MJ-4); verify ใช้ vote-crypto Merkle inclusion proof + ยืนยันถูกนับ โดยไม่เปิดเผยเนื้อหา (US-015.3)

## Traceability

| Requirement | Component(s) | API/Mechanism | Data Entity | Design File | Status |
|---|---|---|---|---|---|
| US-013 (threshold decrypt หลังปิดหีบ, ครบ threshold) | packages/crypto (Shamir/DLEQ), ThresholdCombiner, SubmitDecryptionKeyShare, TallyVotes, PollClosedConsumer | POST key-shares, POST tally; subscribe admin.poll.closed | TallySession, KeyShareSubmission, ElectionThresholdKey | components.md, data-model.md, correctness.md (P-CR1/P-CR3) | ✅ Covered |
| US-014 (ผล ผู้ว่าฯ/สก. แยกเขต + turnout + universal verifiability) | HomomorphicTally, TallyResult/DistrictResult, PublishResults, GetResults | POST tally, POST publish, GET results | TallyResult, DistrictResult | components.md, data-model.md, api-spec.md, correctness.md (P-CR2/P-CR4) | ✅ Covered |
| US-015 (ผู้ลงคะแนน verify vote ตน, ไม่เปิดเผยเนื้อหา) | VerifyVoteInclusion + vote-crypto inclusion proof | GET verify?trackingId | (อ่าน vote-crypto log) | components.md, api-spec.md, correctness.md (P-CR4) | ✅ Covered (ต้องแก้ MJ-4 ใน tasks) |

### Coverage Summary
- **Requirements covered**: 3/3 (US-013, US-014, US-015)
- **Gaps**: ไม่มี — แต่ US-014 (homomorphic) และ US-015 ขึ้นกับ cross-unit coordination กับ vote-crypto (ดู Risks)
- **Enables**: public-dashboard (US-022..024) ผ่าน `counting.results.published` + `ResultsQueryPort`

## Open Questions & Risks
| # | Risk | Impact | Status |
|---|------|--------|--------|
| 1 | **Cross-unit: vote-crypto encoding ต้องเปลี่ยนเป็น per-candidate 0/1 indicator-vector** เพื่อ homomorphic tally (MJ-3) — กระทบ vote-crypto consumer/encoding + client E2E | High | Open (วางเป็น coordination task ในเฟส tasks; ถ้าไม่แก้ → fallback decrypt-per-ballot ที่อ่อน secrecy กว่า) |
| 2 | **Cross-unit: receipt trackingId ต้อง = voteToken** (MJ-4) เพื่อ US-015 — กระทบ vote-crypto hand-off + ballot-voting receipt | Medium | Open (coordination task) |
| 3 | **Trusted-dealer key (interim)** — server เห็น sk ชั่วขณะ split; counting-results เข้ามาเป็นเจ้าของ key แทน vote-crypto stub | High | Open (ยกระดับ DKG/HSM ภายหลัง; key shares เข้ารหัส at rest ด้วย KMS) |
| 4 | bounded discrete-log ของผลรวมต่อผู้สมัคร ต้องตั้ง maxVotes ให้พอ (4–5 ล้านสิทธิ์) — ต้องปรับ DEFAULT_MAX_VOTES/ใช้ baby-step giant-step | Medium | Open (ปรับใน packages/crypto ตอน implement) |

## Detailed Specifications
- [Components](design/components.md)
- [Data Model](design/data-model.md)
- [API Specification](design/api-spec.md)
- [Correctness Properties](design/correctness.md)

> NFR, testing architecture, repo structure, conventions: สืบทอดจาก foundation (`units/foundation/design/*`, `.kiro/steering/*`)

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md (FR-05, NFR Security) | Requirements | US-013, US-014, US-015 |
| units/vote-crypto/design/* (EncryptedVoteReaderPort, ElGamal, Merkle inclusion, ElectionKeyProviderPort, code-review MJ-3/MJ-4) | Upstream contract + coordination | tally, verify, key provisioning |
| units/election-admin/design/* (ElectionConfigQueryPort, admin.poll.closed) | Upstream contract | trigger, poll guard, candidates |
| units/foundation/design/* (KMS, EventBus/Outbox, integration `counting.results.published`) | Shared conventions/contracts | ทุกส่วน |
