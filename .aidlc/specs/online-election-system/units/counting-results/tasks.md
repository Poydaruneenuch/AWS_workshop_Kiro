# Tasks — Unit: counting-results

## Summary
- **Total Tasks**: 18 tasks ใน 6 phases
- **Execution Waves**: 5 waves
- **Strategy**: แตกตาม Clean Architecture layer (packages/crypto → domain → application → infrastructure → interface)
- **Testing Approach**: Hybrid TDD (TDD threshold crypto + tally domain — P-CR1..P-CR4; test-after adapters/controller)
- **Derived from**: counting-results design (components, data-model, api-spec, correctness)

## Task Phases

- [ ] 1. packages/crypto — Threshold primitives (pure)
  - [x] 1.1 (TDD) Shamir secret sharing (k-of-n): split/publicKeyFromShares + Lagrange coefficients + PBT P-CR1 (k-1 ถอดไม่ได้, k ได้)
    - **Deps**: vote-crypto (ElGamal/curve) | **Ref**: components.md — packages/crypto; correctness.md — P-CR1
  - [x] 1.2 (TDD) Verifiable partial decryption + DLEQ (Chaum-Pedersen equality-of-dlog): partialDecrypt/combinePartials/Dleq.prove/verify + PBT P-CR4
    - **Deps**: 1.1 | **Ref**: components.md; correctness.md — P-CR4
  - [x] 1.3 Scaled discrete-log for tally totals (baby-step giant-step) รองรับ 4–5M (ปรับ DEFAULT_MAX_VOTES/อัลกอริทึม) + tests
    - **Deps**: vote-crypto (ElGamal) | **Ref**: design — Risk #4

- [ ] 2. Domain — Tally model (pure TS)
  - [x] 2.1 Value objects (Threshold, VoteCount, VerificationProof, TrusteeId) + Aggregate TallySession (READY→COLLECTING_SHARES→DECRYPTED→PUBLISHED) + entities TallyResult/DistrictResult/KeyShareSubmission
    - **Deps**: 1.1 | **Ref**: components.md — Domain; data-model.md
  - [x] 2.2 (TDD) Domain services: HomomorphicTally (รวม ciphertext ต่อผู้สมัคร/เขต), ThresholdCombiner (verify DLEQ + รวม partials ≥ k, ปฏิเสธ < k), canDecrypt guard (poll closed + threshold) + PBT P-CR2, P-CR3
    - **Deps**: 2.1, 1.2 | **Ref**: components.md; correctness.md — P-CR2/P-CR3
  - [x] 2.3 Domain events: counting.votes.tallied, counting.results.published (payload `{ electionId, ... }`, ไม่มี identity)
    - **Deps**: 2.1 | **Ref**: components.md — Domain events; data-model.md

- [x] 3. Application — Use cases + ports
  - [x] 3.1 Ports: consume EncryptedVoteReaderPort (vote-crypto), VoteInclusionProofPort, ElectionConfigQueryPort (admin), TallyResultRepository, KeyShareRepository, ElectionKeyLifecyclePort; provide ElectionKeyProviderPort + ResultsQueryPort
    - **Deps**: 2.1 | **Ref**: components.md — Application (Ports)
  - [x] 3.2 Use cases: SubmitDecryptionKeyShare (verify DLEQ→store, idempotent ต่อ trustee), TallyVotes (guard poll closed→read votes→HomomorphicTally→ThresholdCombiner→TallyResult/DistrictResult+turnout/no-vote) + tests (fakes)
    - **Deps**: 2.2, 3.1 | **Ref**: components.md; api-spec.md; correctness.md — P-CR2/P-CR3
  - [x] 3.3 Use cases: PublishResults (publish event + transcript — universal verifiability), VerifyVoteInclusion (US-015, ใช้ inclusion proof, no content), GetResults (public read) + tests (fakes)
    - **Deps**: 2.2, 3.1 | **Ref**: components.md; api-spec.md; correctness.md — P-CR4

- [x] 4. Infrastructure — persistence, key lifecycle & migration
  - [x] 4.1 Prisma schema: TallySession, KeyShareSubmission, TallyResult, DistrictResult, ElectionThresholdKey + enums + migration + DB trigger append-only (TallyResult/DistrictResult)
    - **Deps**: 2.1 | **Ref**: data-model.md — Entities, Migration
  - [x] 4.2 Prisma repos: PrismaTallyResultRepository, PrismaKeyShareRepository (DLEQ payload; idempotent unique(electionId,trusteeId)) — via UnitOfWork
    - **Deps**: 4.1, 3.1 | **Ref**: components.md — Infrastructure
  - [x] 4.3 TrustedDealerKeyLifecycle (implements ElectionKeyLifecyclePort + ElectionKeyProviderPort): Shamir split, public key publish, shares เข้ารหัส at rest (KMS/CryptoService) + contract test
    - **Deps**: 1.1, 3.1 | **Ref**: components.md — Infrastructure; design — Risk #3
  - [x] 4.4 (Integration) Testcontainers Postgres: idempotent key-share, tally persistence, **append-only TallyResult/DistrictResult บังคับ (UPDATE/DELETE ถูกปฏิเสธ)**
    - **Deps**: 4.2 | **Ref**: data-model.md — Migration

- [x] 5. Infrastructure — cross-unit bindings & poll trigger
  - [x] 5.1 EncryptedVoteReader binding (inject vote-crypto ENCRYPTED_VOTE_READER) + VoteInclusionProof binding (vote-crypto inclusion proof) + ElectionConfigQuery binding (election-admin) + contract tests
    - **Deps**: 3.1 | **Ref**: components.md — Infrastructure; api-spec.md — Provided/Consumed
  - [x] 5.2 PollClosedConsumer — subscribe admin.poll.closed (idempotent) → TallySession READY + behaviour test
    - **Deps**: 3.2 | **Ref**: components.md; api-spec.md — Events
  - [x] 5.3 (Coordination — vote-crypto MJ-3) เพิ่ม per-candidate 0/1 indicator-vector encoding ใน vote-crypto consumer (flag backward-compatible) + ปรับ verifier allowed-set + tests ข้าม unit
    - **Deps**: 1.1 | **Ref**: design — Risk #1; vote-crypto code-review MJ-3
  - [x] 5.4 (Coordination — vote-crypto MJ-4) vote-crypto คืน voteToken กลับ confirm hand-off → ballot-voting ใช้เป็น receipt trackingId (backward-compatible) + integration test US-015 path
    - **Deps**: 3.3 | **Ref**: design — Risk #2; vote-crypto code-review MJ-4

- [x] 6. Interface — HTTP + module + E2E
  - [x] 6.1 CountingController: POST key-shares (EC_ADMIN/TRUSTEE), POST tally (EC_ADMIN), POST publish (EC_ADMIN), GET results (public), GET verify (public) + zod DTOs + additive error mapping (POLL_OPEN/THRESHOLD_NOT_MET/INVALID_DLEQ_PROOF) + counting-results module (wire ports→adapters, provide ElectionKeyProvider แทน vote-crypto stub ที่ app root) + register ใน AppModule
    - **Deps**: 3.2, 3.3, 4.2, 4.3, 5.1, 5.2 | **Ref**: api-spec.md — Endpoints; components.md — Interface
  - [x] 6.2 (E2E) Playwright smoke: poll.closed→key-shares (k trustees)→tally→publish→GET results (per-position/per-district + turnout); GET verify by trackingId (included+counted, no content); decrypt-before-close ถูกปฏิเสธ
    - **Deps**: 6.1 | **Ref**: api-spec.md; correctness.md — P-CR3

## Requirements Coverage
| US | Tasks | Status |
|----|-------|--------|
| US-013 (threshold decrypt หลังปิดหีบ) | 1.1, 1.2, 2.1, 2.2, 3.2, 4.3, 5.2, 6.1 | ✅ |
| US-014 (ผลแยกตำแหน่ง/เขต + turnout + universal verify) | 1.3, 2.2, 3.2, 3.3, 4.1, 4.2, 6.1, 6.2 | ✅ |
| US-015 (individual verifiability, no content) | 3.3, 5.4, 6.1, 6.2 | ✅ |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| packages/crypto threshold (Shamir/partial/DLEQ/scaled-dlog) | 1.1, 1.2, 1.3 |
| TallySession + value objects + entities | 2.1 |
| HomomorphicTally / ThresholdCombiner / canDecrypt | 2.2 |
| Domain events | 2.3 |
| Ports (reader/inclusion/config/repos/key-lifecycle/provided) | 3.1 |
| Use cases SubmitKeyShare/TallyVotes | 3.2 |
| Use cases PublishResults/VerifyVoteInclusion/GetResults | 3.3 |
| Prisma schema + migration + append-only | 4.1 |
| Prisma repos | 4.2 |
| TrustedDealerKeyLifecycle (+ ElectionKeyProvider) | 4.3 |
| Cross-unit bindings + poll consumer | 5.1, 5.2 |
| vote-crypto MJ-3 / MJ-4 coordination | 5.3, 5.4 |
| CountingController + module | 6.1 |

## Testing Coverage
- **Unit**: 2.2, 3.2, 3.3
- **PBT**: 1.1 (P-CR1), 1.2 (P-CR4), 2.2 (P-CR2, P-CR3)
- **Integration**: 4.4 (Postgres — idempotency, append-only enforced)
- **Contract**: 4.3 (ElectionKeyProvider), 5.1 (EncryptedVoteReader/inclusion/config)
- **E2E**: 6.2 (full count→publish→verify + no-decrypt-before-close)
- **Coverage summary**: 5/5 components มี test; 5 endpoints มี controller/E2E coverage

## Definition of Done
- Clean Architecture boundaries ผ่าน ESLint (domain/application + packages/crypto pure)
- PBT P-CR1, P-CR2, P-CR3, P-CR4 ผ่าน
- typecheck + lint + build ผ่าน
- migration ใช้ได้ + append-only บังคับจริง (integration พิสูจน์)
- no-decrypt-before-close + threshold บังคับจริง (P-CR3 + E2E)
- universal verifiability transcript เผยแพร่ + individual verify (trackingId=voteToken) ทำงาน end-to-end
- cross-unit: vote-crypto MJ-3/MJ-4 resolved + integration tests ข้าม unit ผ่าน; existing vote-crypto/ballot-voting tests ยังเขียว (backward-compatible)

## Execution Waves
| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (threshold crypto primitives) | vote-crypto (ElGamal) |
| 2 | P2 (Domain) | P1 |
| 3 | P3 (Application) | P2 |
| 4 | P4 (Persistence/key-lifecycle), P5 (cross-unit bindings + poll consumer + MJ-3/MJ-4 coordination) | P3 |
| 5 | P6 (Interface + module + E2E) | P4, P5 |

### File Ownership
- P1 → `packages/crypto/**` (threshold/* + scaled-dlog)
- P2/P3 → `apps/api/src/modules/counting-results/{domain,application}/**`
- P4 → `apps/api/src/modules/counting-results/infrastructure/{persistence,key-lifecycle}/**`, `prisma/schema.prisma` (+ migration)
- P5 → `apps/api/src/modules/counting-results/infrastructure/{bindings,messaging}/**`; **coordination** (additive, backward-compatible): `apps/api/src/modules/vote-crypto/infrastructure/ballot-handoff/**` (indicator-vector encoding + return voteToken), `apps/api/src/modules/ballot-voting/**` (receipt trackingId)
- P6 → `apps/api/src/modules/counting-results/interface/**`, `.../counting-results.module.ts`, `apps/api/src/app.module.ts` (register + swap ElectionKeyProvider), `apps/api/src/core/interface/**` (additive filter codes), `apps/api/test/e2e/**`

## Notes
- threshold crypto (packages/crypto) เป็น pure — สร้าง + property-test ก่อน (D4-2/D4-3)
- counting-results เป็นเจ้าของ threshold key + เผยแพร่ public key แทน vote-crypto StubElectionKeyProvider (D3-3) — swap ที่ app root (6.1)
- การถอดรหัสทำเฉพาะผลรวม homomorphic ต่อผู้สมัคร — ไม่เปิดบัตรรายใบ (ballot secrecy)
- coordination tasks (5.3/5.4) แก้ vote-crypto MJ-3/MJ-4 แบบ backward-compatible — vote-crypto/ballot-voting tests เดิมต้องยังเขียว
- bounded discrete-log ต้องรองรับผลรวมระดับล้าน (1.3, baby-step giant-step)
