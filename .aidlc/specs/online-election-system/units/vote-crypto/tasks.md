# Tasks — Unit: vote-crypto

## Summary
- **Total Tasks**: 16 tasks ใน 6 phases
- **Execution Waves**: 5 waves
- **Strategy**: แตกตาม Clean Architecture layer (packages/crypto → domain → application → infrastructure → interface)
- **Testing Approach**: Hybrid TDD (TDD สำหรับ crypto primitives + pure domain — P-VC1..P-VC4; test-after adapters/controller)
- **Derived from**: vote-crypto design (components, data-model, api-spec, correctness)

## Task Phases

- [ ] 1. packages/crypto — Crypto primitives (pure, isomorphic)
  - [x] 1.1 (TDD) Exponential ElGamal บน secp256k1 (`@noble/curves`): keygen/encrypt/decrypt + combineHomomorphic + PBT P-VC3 (round-trip + homomorphic + no-plaintext-leak)
    - **Deps**: foundation | **Ref**: components.md — packages/crypto; correctness.md — P-VC3
  - [x] 1.2 (TDD) Chaum-Pedersen disjunctive NIZK: prove/verify (well-formedness ของบัตร) + PBT P-VC4 (soundness/completeness)
    - **Deps**: 1.1 | **Ref**: components.md — packages/crypto; correctness.md — P-VC4
  - [x] 1.3 (TDD) Merkle (buildRoot/inclusionProof/verifyInclusion) + HashChain.entryHash (`@noble/hashes`) + PBT P-VC2 (Merkle/chain util)
    - **Deps**: foundation | **Ref**: components.md — packages/crypto; correctness.md — P-VC2

- [ ] 2. Domain — Encrypted vote model (pure TS)
  - [x] 2.1 Value objects (Ciphertext, VoteToken, CryptoProof, MerkleRoot) + Aggregate EncryptedVoteLog (root EncryptedVote — **no voterId**) + Entity ImmutableLogEntry
    - **Deps**: 1.1, 1.3 | **Ref**: components.md — Domain; data-model.md — Entities
  - [x] 2.2 (TDD) Domain services: BallotEncryptionVerifier (verify proof+ciphertext, P-VC4), ImmutableLogChain (entryHash chain + integrity verify, P-VC2 domain), IdentityLinkageGuard (P-VC1) + PBT P-VC1
    - **Deps**: 2.1, 1.2 | **Ref**: components.md — Domain; correctness.md — P-VC1/P-VC2/P-VC4

- [ ] 3. Application — Use cases + ports
  - [x] 3.1 Ports: consume ElectionKeyProviderPort; provide EncryptedVoteReaderPort + implement-target BallotConfirmationConsumerPort; EncryptedVoteRepository, ImmutableLogRepository
    - **Deps**: 2.1 | **Ref**: components.md — Application (Ports)
  - [x] 3.2 Use cases: SubmitEncryptedVote (verify→VoteToken→atomic append EncryptedVote+ImmutableLogEntry→publish crypto.vote.submitted→audit, idempotent) + GetElectionEncryptionKey (cache) + tests (fakes)
    - **Deps**: 2.2, 3.1 | **Ref**: components.md — Application; api-spec.md; correctness.md — P-VC1
  - [x] 3.3 Use cases: AppendBulletinCheckpoint (Merkle root) + GetInclusionProof (enable US-015) + tests (fakes)
    - **Deps**: 2.2, 3.1, 1.3 | **Ref**: components.md — Application; data-model.md — LogCheckpoint

- [ ] 4. Infrastructure — persistence & migration
  - [x] 4.1 Prisma schema: EncryptedVote (unique voteToken, **no voterId**), ImmutableLogEntry (append-only), LogCheckpoint + migration + DB trigger/permission ห้าม UPDATE/DELETE
    - **Deps**: 2.1 | **Ref**: data-model.md — Entities, Migration
  - [x] 4.2 Prisma repos: PrismaEncryptedVoteRepository (+ implements EncryptedVoteReaderPort), PrismaImmutableLogRepository — via UnitOfWork (atomic append)
    - **Deps**: 4.1, 3.1 | **Ref**: components.md — Infrastructure
  - [x] 4.3 (Integration) Testcontainers Postgres: idempotent submit (unique voteToken), atomic vote+log append, **UPDATE/DELETE ถูกปฏิเสธ** (append-only), schema gate ยืนยันไม่มีคอลัมน์ identity
    - **Deps**: 4.2 | **Ref**: data-model.md — Migration; correctness.md — P-VC2

- [ ] 5. Infrastructure — key provider, ballot handoff & cache
  - [x] 5.1 StubElectionKeyProvider (implements ElectionKeyProviderPort, dev ElGamal keypair) + **contract test** (สลับเป็น threshold key ของ counting-results ภายหลัง)
    - **Deps**: 3.1, 1.1 | **Ref**: components.md — Infrastructure; design — Risk #1
  - [x] 5.2 VoteCryptoBallotConfirmationConsumer (implements ballot-voting BallotConfirmationConsumerPort → SubmitEncryptedVote) + ขยาย ballot-voting `POST /ballot/confirm` DTO รับ `encryptedVote` (backward-compatible) + แทน NoopBallotConfirmationConsumer ใน wiring
    - **Deps**: 3.2 | **Ref**: components.md — Infrastructure; api-spec.md — Internal Submission Path; design — Risk #3
  - [x] 5.3 Redis election-key cache (`vc:election-key:{electionId}`, TTL ~10min) + behaviour test
    - **Deps**: 3.2 | **Ref**: data-model.md — Redis

- [ ] 6. Interface — HTTP + module + E2E
  - [x] 6.1 VoteCryptoController (AuthGuard VOTER): GET /api/v1/votes/encryption-key + zod DTOs + additive error mapping (INVALID_BALLOT_PROOF/MALFORMED_CIPHERTEXT/DUPLICATE_VOTE/IDENTITY_LINKAGE_DENIED/KEY_UNAVAILABLE) + vote-crypto NestJS module (wire ports→adapters, export ENCRYPTED_VOTE_READER) + register ใน AppModule
    - **Deps**: 3.2, 4.2, 5.1, 5.2, 5.3 | **Ref**: api-spec.md — Endpoints; components.md — Interface
  - [x] 6.2 (E2E) Playwright smoke: fetch encryption-key → client encrypt → confirm ผ่าน ballot-voting → encrypted vote ปรากฏใน log; verify receipt/event ไม่มี identity (unlinkability); submit ซ้ำ idempotent
    - **Deps**: 6.1 | **Ref**: api-spec.md; correctness.md — P-VC1

## Task Summary
| Task | Title | Deps | Status |
|------|-------|------|--------|
| 1.1–1.3 | packages/crypto: ElGamal (P-VC3), Chaum-Pedersen (P-VC4), Merkle/HashChain (P-VC2) | foundation | ✅ |
| 2.1–2.2 | Domain: EncryptedVoteLog + VO; verifier/chain/guard (P-VC1/P-VC2/P-VC4) | 1.x | ✅ |
| 3.1–3.3 | Application: ports + use cases (submit/encryption-key/checkpoint/inclusion) | 2.x | ✅ |
| 4.1–4.3 | Persistence: schema/migration/append-only, repos, integration | 2.1/3.1 | ✅ |
| 5.1–5.3 | Key-provider stub + ballot handoff + Redis cache | 3.x | ✅ |
| 6.1–6.2 | Interface: REST + module + E2E | 3.x/4.x/5.x | ✅ |

## Requirements Coverage
| US | Tasks | Status |
|----|-------|--------|
| US-011 (E2E encryption, ห้าม plaintext server, append-only log) | 1.1, 1.2, 1.3, 2.1, 2.2, 3.2, 3.3, 4.1, 4.2, 5.1, 5.2, 6.1, 6.2 | ✅ |
| US-012 (unlinkability, แยกสถานะใช้สิทธิ์, ปฏิเสธ+audit การโยง) | 2.1, 2.2, 3.2, 4.1, 4.3, 6.2 | ✅ |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| packages/crypto (ElGamal/Chaum-Pedersen/Merkle/HashChain) | 1.1, 1.2, 1.3 |
| Domain EncryptedVoteLog + VO | 2.1 |
| BallotEncryptionVerifier / ImmutableLogChain / IdentityLinkageGuard | 2.2 |
| Ports (ElectionKeyProvider/EncryptedVoteReader/BallotConfirmationConsumer/repos) | 3.1 |
| Use case SubmitEncryptedVote / GetElectionEncryptionKey | 3.2 |
| Use case AppendBulletinCheckpoint / GetInclusionProof | 3.3 |
| EncryptedVote / ImmutableLogEntry / LogCheckpoint + migration | 4.1 |
| PrismaEncryptedVoteRepository (+Reader) / PrismaImmutableLogRepository | 4.2 |
| StubElectionKeyProvider | 5.1 |
| VoteCryptoBallotConfirmationConsumer + ballot-voting handoff | 5.2 |
| Redis election-key cache | 5.3 |
| VoteCryptoController + module composition root | 6.1 |

## Testing Coverage
- **Unit**: 1.1, 1.2, 1.3, 2.2, 3.2, 3.3
- **PBT**: 1.1 (P-VC3), 1.2 (P-VC4), 1.3 + 2.2 (P-VC2), 2.2 (P-VC1)
- **Integration**: 4.3 (Postgres — idempotency, atomic append, append-only enforcement), 5.3 (Redis)
- **Contract**: 5.1 (ElectionKeyProviderPort), 5.2 (BallotConfirmationConsumerPort end-to-end)
- **E2E**: 6.2 (encrypt→confirm→log + unlinkability + idempotency)
- **Coverage summary**: 5/5 components มี test; endpoint + port handoffs มี integration/contract/E2E coverage

## Definition of Done
- Clean Architecture boundaries ผ่าน ESLint (domain/application + packages/crypto pure — ไม่มี framework/IO)
- PBT P-VC1, P-VC2, P-VC3, P-VC4 ผ่าน
- typecheck + lint ผ่าน
- migration ใช้ได้ + append-only บังคับจริง (integration พิสูจน์ UPDATE/DELETE ถูกปฏิเสธ)
- unlinkability: EncryptedVote/log/event ไม่มี identity (พิสูจน์ด้วย P-VC1 + schema gate + E2E)
- server ไม่เก็บ/ไม่รับ plaintext (E2E client-side encryption เท่านั้น)
- ballot-voting handoff ทำงาน end-to-end (contract/integration ผ่าน) แบบ backward-compatible

## Execution Waves
| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (packages/crypto primitives) | foundation |
| 2 | P2 (Domain) | P1 |
| 3 | P3 (Application) | P2 |
| 4 | P4 (Persistence), P5 (Key-provider/ballot-handoff/cache) | P3 |
| 5 | P6 (Interface + module + E2E) | P4, P5 |

### File Ownership
- P1 → `packages/crypto/**`
- P2/P3 → `apps/api/src/modules/vote-crypto/domain/**`, `.../application/**`
- P4 → `apps/api/src/modules/vote-crypto/infrastructure/persistence/**`, `prisma/schema.prisma` (+ migration)
- P5 → `apps/api/src/modules/vote-crypto/infrastructure/{key-provider,ballot-handoff,cache}/**`, `apps/api/src/modules/ballot-voting/**` (additive: consumer swap + confirm DTO, backward-compatible)
- P6 → `apps/api/src/modules/vote-crypto/interface/**`, `.../vote-crypto.module.ts`, `apps/api/src/app.module.ts` (register), `apps/api/src/core/interface/**` (additive filter codes only), `apps/api/test/e2e/**`

## Notes
- crypto primitives (packages/crypto) เป็น pure computation — สร้างก่อนและ property-test ก่อน (D4-2/D4-3)
- `EncryptedVote` **ห้ามมีคอลัมน์/FK ผูก identity** — gate ใน 4.1/4.3 + P-VC1 (D3-4)
- append-only ของ ImmutableLogEntry/LogCheckpoint บังคับที่ DB (trigger/permission) เหมือน foundation AuditEntry (D4-7)
- ElectionKeyProvider ใช้ stub keypair (dev) + contract test — สลับเป็น threshold key ของ counting-results เมื่อ unit นั้นพร้อม (D3-8/D4-4)
- ballot-voting handoff (5.2) ขยาย confirm DTO แบบ backward-compatible เพื่อลดผลกระทบต่อ unit ที่ implement แล้ว (D4-5/Risk #3)
- event ใช้ชื่อ `crypto.vote.submitted` payload `{ voteToken, occurredAt }` ตาม foundation integration.md (ไม่มี identity)
