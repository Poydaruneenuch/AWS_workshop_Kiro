# Design Document: vote-crypto

## Summary
- **Architecture**: NestJS module ตาม Clean Architecture (สืบทอด convention จาก foundation) — domain/application pure (รวม crypto primitives ใน `packages/crypto`), infrastructure/interface adapters
- **Stack**: TS/NestJS + PostgreSQL/Prisma (3 ตารางใหม่) + Redis (cache public key) + `@noble/curves`/`@noble/hashes` (pure TS crypto) + foundation CryptoService/KMS/AuditWriter/EventBus/Outbox/UnitOfWork/AuthGuard
- **Components**: 5 — packages/crypto (ElGamal + Chaum-Pedersen + Merkle), Domain (EncryptedVoteLog + verifier + log chain + linkage guard), Application (4 use cases + ports), Infrastructure (Prisma repos + key-provider stub + ballot-confirmation consumer), Interface (VoteCryptoController)
- **Entities**: 3 ใหม่ (EncryptedVote, ImmutableLogEntry, LogCheckpoint) — **ไม่มี link ไป Voter/identity โดยการออกแบบ**
- **Endpoints**: 1 HTTP (GET encryption-key) + การ submit ผ่าน ballot-voting confirm handoff (provided port)
- **Integrations**: ballot-voting (implement `BallotConfirmationConsumerPort`); counting-results (provide `EncryptedVoteReaderPort`); election key ผ่าน `ElectionKeyProviderPort` (stub now); publish `crypto.vote.submitted` → voter-registration
- **Testing**: PBT Yes — P-VC1 unlinkability, P-VC2 immutable-log integrity, P-VC3 encryption round-trip & no-plaintext-leak, P-VC4 ZK proof soundness/completeness (Hybrid TDD)
- **Key Decisions**: exponential ElGamal (threshold-ready); true client-side E2E; anonymous VoteToken + แยก store; immutable log = hash chain + Merkle; NIZK Chaum-Pedersen verify-before-append; idempotent submission; ElectionKeyProviderPort stub

## Architecture

### Context (ภายใน modular monolith)
```
[apps/web client]
   │ 1) GET /api/v1/votes/encryption-key (election public key)
   │ 2) encrypt selections ฝั่ง client (packages/crypto)
   │ 3) POST /api/v1/ballot/confirm { electionId, encryptedVote }
   ▼
[ballot-voting ConfirmBallot] ──BallotConfirmationConsumerPort──▶ [vote-crypto module] (AuthGuard VOTER)
                                                                     │ SubmitEncryptedVote
   ┌──────────────────────┬──────────────────────┬──────────────────┴───────┬─────────────────┐
   ▼                      ▼                      ▼                           ▼                 ▼
BallotEncryptionVerifier  EncryptedVoteRepository  ImmutableLogRepository   ElectionKeyProvider AuditWriter
(Chaum-Pedersen, pure)    (Prisma, no voterId)     (Prisma, append-only      Port (stub keypair) +EventBus/Outbox
                                                    hash chain + Merkle)

publish "crypto.vote.submitted" { voteToken } ─▶ voter-registration (mark "ใช้สิทธิ์แล้ว")
provide EncryptedVoteReaderPort ─▶ counting-results (threshold decrypt + tally)
```

### Technology Stack
- **Backend**: NestJS 10 (Node.js 20, TypeScript 5.4) — module ใน modular monolith
- **Database**: PostgreSQL 15 + Prisma 5 (append-only log บังคับด้วย DB trigger/permission)
- **Crypto**: `@noble/curves` (exponential ElGamal บน secp256k1) + `@noble/hashes` (Merkle/hash chain) ใน `packages/crypto` (pure, isomorphic client/server)
- **Cache**: Redis (ioredis) — cache election public key
- **Reuse จาก foundation**: AuthGuard/RolesGuard, CryptoService/SecretsProvider/KMS, AuditWriter (hash chain), EventBus + transactional Outbox, UnitOfWork/Prisma, CacheStore, Clock

### Key Design Decisions
1. **Exponential ElGamal บน EC (D3-1)** — additively homomorphic + รองรับ threshold decryption ที่ counting-results โดยไม่ต้อง re-design
2. **True client-side E2E (D3-2)** — เบราว์เซอร์เข้ารหัสด้วย election public key ก่อนส่ง; server เห็นเฉพาะ ciphertext (US-011.1/.2); แทน server-side sealing ของ ballot-voting
3. **Unlinkability โดยการแยก store (D3-4)** — `EncryptedVote` ไม่มี voterId/FK; สถานะ "ใช้สิทธิ์แล้ว" อยู่ที่ voter-registration; event payload ไม่มี identity (US-012)
4. **Immutable log = hash chain + Merkle root (D3-5)** — tamper-evident ordering + inclusion proof (US-011.3, รากฐาน bulletin board/individual verifiability)
5. **NIZK verify-before-append (D3-6)** — Chaum-Pedersen พิสูจน์บัตร well-formed; ปฏิเสธ malformed โดยไม่ถอดรหัส (fail-closed)
6. **Idempotent submission (D3-7)** — VoteToken opaque + unique constraint (insert-or-ignore)

## Traceability

| Requirement | Component(s) | API/Mechanism | Data Entity | Design File | Status |
|---|---|---|---|---|---|
| US-011 (E2E encryption, ห้าม plaintext ฝั่ง server, append-only log) | packages/crypto (ElGamal/Chaum-Pedersen), GetElectionEncryptionKey, SubmitEncryptedVote, ImmutableLogChain | GET /votes/encryption-key + confirm handoff (BallotConfirmationConsumerPort) | EncryptedVote, ImmutableLogEntry, LogCheckpoint | components.md, data-model.md, api-spec.md, correctness.md (P-VC2/P-VC3/P-VC4) | ✅ Covered |
| US-012 (unlinkability, แยกสถานะใช้สิทธิ์, ปฏิเสธ+audit การโยง) | EncryptedVote (no voterId), IdentityLinkageGuard, SubmitEncryptedVote (event ไม่มี identity) | publish `crypto.vote.submitted` { voteToken }; IDENTITY_LINKAGE_DENIED + audit | EncryptedVote | components.md, data-model.md, correctness.md (P-VC1) | ✅ Covered |

### Coverage Summary
- **Requirements covered**: 2/2 (US-011, US-012)
- **Gaps**: ไม่มีสำหรับ scope ของ unit นี้
- **Enables (downstream, นอก scope unit นี้)**: US-013 (threshold decryption — ใช้ ElGamal ที่เลือก + `EncryptedVoteReaderPort`), US-015 (individual verifiability — Merkle inclusion proof), US-017 (public bulletin board — LogCheckpoint/Merkle root; FA-06 deferred)
- **Components without requirement**: ไม่มี (LogCheckpoint/Merkle เป็นส่วนของ US-011.3 append-only log + รากฐาน verifiability)

## Open Questions & Risks
| # | Question/Risk | Impact | Status |
|---|--------------|--------|--------|
| 1 | counting-results ยังไม่ build → ใช้ `StubElectionKeyProvider` (dev keypair) แทน threshold key จริงของ trustees | High | Open (mitigated: provided port + contract test; สลับเป็น threshold key เมื่อ counting-results พร้อม) |
| 2 | Unlinkability ระดับ store + policy/audit (D3-4 option 1) — receipt ของ ballot-voting (trackingId = voteToken) ผูกกับ voterId ในอีก unit ⇒ มี path ทางอ้อม voterId→voteToken→ciphertext (เนื้อหายังเข้ารหัส, เปิดเผยไม่ได้หากไม่ถึง threshold). Cryptographic unlinkability แข็งแรงกว่า (blind signature/mixnet — D3-4 option 2) ยังไม่ทำ | High | Open (documented; เนื้อหา vote ยังลับด้วย encryption + homomorphic tally; พิจารณา blind signature ในเฟสถัดไป) |
| 3 | ballot-voting `POST /ballot/confirm` ต้องขยาย body รับ `encryptedVote` + เปลี่ยน `SealedBallot` เป็น client ciphertext (กระทบ ballot-voting ที่ implement แล้ว) | Medium | Open (ประสานตอน tasks/implement; backward-compatible adapter) |
| 4 | districtCode ใน EncryptedVote เป็น quasi-identifier (จำเป็นต่อ tally รายเขต) | Low | Mitigated (50 เขต, anonymity set ใหญ่; ไม่มี identity อื่น) |

## Detailed Specifications
- [Components](design/components.md)
- [Data Model](design/data-model.md)
- [API Specification](design/api-spec.md)
- [Correctness Properties](design/correctness.md)

> NFR, testing architecture, repo structure, conventions: สืบทอดจาก foundation (`units/foundation/design/*`, `.kiro/steering/*`)

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md (FR-04, NFR Security) | Requirements | US-011, US-012 |
| units/foundation/design/* (CryptoService, AuditWriter hash chain, EventBus/Outbox, integration `crypto.vote.submitted` + `EncryptedVoteReaderPort`) | Shared conventions/contracts | ทุกส่วน |
| units/ballot-voting/design/* (`BallotConfirmationConsumerPort`, SealedBallot, receipt trackingId) | Upstream contract | SubmitEncryptedVote handoff |
