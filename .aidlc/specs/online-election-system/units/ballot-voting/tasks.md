# Tasks — Unit: ballot-voting

## Summary
- **Total Tasks**: 15 tasks ใน 5 phases
- **Execution Waves**: 4 waves
- **Strategy**: แตกตาม Clean Architecture layer
- **Testing Approach**: Hybrid (TDD สำหรับ pure domain — BallotSelectionRules/BallotSession/VotingReceipt; test-after adapters/controller)
- **Derived from**: ballot-voting design (components, data-model, api-spec, correctness)

## Task Phases

- [x] 1. Domain — Ballot model
  - [x] 1.1 (TDD) BallotSelectionRules (pure: GOVERNOR≤1, COUNCIL≤seatCount, NoVote exclusive) + value objects (CandidateRef, NoVoteOption, TrackingIdentifier, BallotKind) + PBT P-BV1
    - **Deps**: foundation | **Ref**: components.md — Domain; correctness.md — P-BV1
  - [x] 1.2 (TDD) BallotSession aggregate (DRAFT→CONFIRMED, terminal/immutable) + VotingReceipt (opaque trackingId, no choices) + PBT P-BV2, P-BV3
    - **Deps**: 1.1 | **Ref**: components.md — Domain; correctness.md — P-BV2/P-BV3
  - [x] 1.3 Domain events: voting.ballot.confirmed (payload ไม่มีเนื้อหา), voting.receipt.issued
    - **Deps**: 1.2 | **Ref**: components.md — Domain events; data-model.md

- [x] 2. Application — Use cases + ports
  - [x] 2.1 Ports: ElectionConfigQueryPort (consume), BallotDraftPort, BallotSessionRepository, VotingReceiptRepository, SealedBallotRepository + provided BallotConfirmationConsumerPort
    - **Deps**: 1.1 | **Ref**: components.md — Application
  - [x] 2.2 Use cases: LoadBallot (getPollStatus+getCandidates), SelectChoices (validate→draft), ReviewBallot + tests (fakes)
    - **Deps**: 1.1, 2.1 | **Ref**: components.md; api-spec.md
  - [x] 2.3 Use cases: ConfirmBallot (re-check poll open→validate→seal→publish→handoff→receipt, idempotent), IssueReceipt/GetReceipt + tests (fakes)
    - **Deps**: 1.2, 1.3, 2.1 | **Ref**: components.md; correctness.md — P-BV2/P-BV3

- [x] 3. Infrastructure — persistence & migration
  - [x] 3.1 Prisma schema: BallotSession, VotingReceipt, SealedBallot + enum BallotSessionStatus + unique(voterId,electionId)/unique(ballotSessionId)/unique(trackingId) + migration
    - **Deps**: 1.2 | **Ref**: data-model.md — Entities, Migration
  - [x] 3.2 Prisma repos: PrismaBallotSessionRepository, PrismaVotingReceiptRepository, PrismaSealedBallotRepository — via UnitOfWork
    - **Deps**: 3.1, 2.1 | **Ref**: components.md — Infrastructure
  - [x] 3.3 (Integration) Testcontainers Postgres: unique(voterId,electionId), confirm idempotency, receipt unique, sealed lifecycle
    - **Deps**: 3.2 | **Ref**: testing-strategy (foundation); correctness.md — P-BV2

- [x] 4. Infrastructure — draft cache & crypto handoff
  - [x] 4.1 RedisBallotDraftStore (BallotDraftPort, TTL ~15min) + behaviour tests
    - **Deps**: 2.1 | **Ref**: components.md; data-model.md — Redis
  - [x] 4.2 NoopBallotConfirmationConsumer (BallotConfirmationConsumerPort stub) + ElectionConfigQuery binding helper (consume ELECTION_CONFIG_QUERY token)
    - **Deps**: 2.1 | **Ref**: components.md; design — Risk #1
  - [x] 4.3 (Integration) Testcontainers Redis: draft round-trip + TTL expiry
    - **Deps**: 4.1 | **Ref**: testing-strategy (foundation)

- [x] 5. Interface — HTTP + module + E2E
  - [x] 5.1 BallotController (AuthGuard VOTER): GET ballot, POST selections, GET review, POST confirm, GET receipt + zod DTOs + additive error mapping (POLL_CLOSED/INVALID_SELECTION/BALLOT_ALREADY_CONFIRMED/NO_SELECTION_PENDING)
    - **Deps**: 2.2, 2.3 | **Ref**: api-spec.md — Endpoints
  - [x] 5.2 ballot-voting NestJS module (composition root: wire ports→adapters, consume ELECTION_CONFIG_QUERY from election-admin) + register ใน AppModule
    - **Deps**: 3.2, 4.1, 4.2, 5.1 | **Ref**: components.md
  - [x] 5.3 (E2E) Playwright smoke: load→select→review→confirm→receipt (no choices); poll-closed blocked; confirm ซ้ำ idempotent (คง receipt เดิม)
    - **Deps**: 5.2 | **Ref**: api-spec.md; correctness.md — P-BV2/P-BV3

## Task Summary
| Task | Title | Deps | Status |
|------|-------|------|--------|
| 1.1–1.3 | Domain: BallotSelectionRules (P-BV1), BallotSession+VotingReceipt (P-BV2/P-BV3), events | foundation | ⬜ |
| 2.1–2.3 | Application: ports + use cases (load/select/review/confirm/receipt) | 1.x | ⬜ |
| 3.1–3.3 | Persistence: schema/migration, repos, integration | 1.2/2.1 | ⬜ |
| 4.1–4.3 | Draft cache + crypto-handoff stub + config binding + integration | 2.1 | ⬜ |
| 5.1–5.3 | Interface: REST + module + E2E | 2.x/3.x/4.x | ⬜ |

## Requirements Coverage
| US | Tasks | Status |
|----|-------|--------|
| US-007 (แสดงบัตรตามเขต + no-vote) | 1.1, 2.2, 4.2, 5.1 | ⬜ |
| US-008 (review & confirm, immutable) | 1.1, 1.2, 2.2, 2.3, 3.1, 3.2, 5.1 | ⬜ |
| US-009 (voting receipt, secrecy) | 1.2, 2.3, 3.2, 5.1 | ⬜ |
| US-010 (flow ≤5นาที / step meta; UI ที่ apps/web) | 5.1 (step metadata) | ⬜ (UI/accessibility = web layer) |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| BallotSelectionRules + value objects | 1.1 |
| BallotSession state machine + VotingReceipt | 1.2 |
| Domain events | 1.3 |
| Ports (ElectionConfigQuery/Draft/Repos/ConfirmationConsumer) | 2.1 |
| Use cases LoadBallot/SelectChoices/ReviewBallot | 2.2 |
| Use cases ConfirmBallot/IssueReceipt | 2.3 |
| Prisma schema + migration | 3.1 |
| Prisma repositories | 3.2 |
| RedisBallotDraftStore | 4.1 |
| NoopBallotConfirmationConsumer + ElectionConfigQuery binding | 4.2 |
| BallotController | 5.1 |
| Module composition root | 5.2 |

## Testing Coverage
- **Unit**: 1.1, 1.2, 2.2, 2.3
- **PBT**: 1.1 (P-BV1), 1.2 (P-BV2, P-BV3)
- **Integration**: 3.3 (Postgres), 4.3 (Redis)
- **E2E**: 5.3 (full voting flow + poll-closed + confirm idempotency)
- **Coverage summary**: 4/4 components มี test; 5 endpoints มี controller/E2E coverage

## Definition of Done
- Clean Architecture boundaries ผ่าน ESLint (domain/application pure)
- PBT P-BV1, P-BV2, P-BV3 ผ่าน
- typecheck + lint ผ่าน
- migration ใช้ได้ (integration ผ่าน)
- ballot secrecy: receipt/audit ไม่มีเนื้อหาบัตร (พิสูจน์ด้วย P-BV3 + E2E)
- ทุก endpoint มี coverage

## Execution Waves
| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (Domain) | foundation |
| 2 | P2 (Application) | P1 |
| 3 | P3 (Persistence), P4 (Draft/Crypto-handoff) | P2 |
| 4 | P5 (Interface + module + E2E) | P3, P4 |

### File Ownership
- P1/P2 → `apps/api/src/modules/ballot-voting/domain/**`, `.../application/**`
- P3 → `apps/api/src/modules/ballot-voting/infrastructure/persistence/**`, `prisma/schema.prisma` (+ migration)
- P4 → `apps/api/src/modules/ballot-voting/infrastructure/{cache,crypto-handoff}/**`
- P5 → `apps/api/src/modules/ballot-voting/interface/**`, `.../ballot-voting.module.ts`, `apps/api/src/app.module.ts` (register), `apps/api/src/core/interface/**` (additive filter codes only), `apps/api/test/e2e/**`

## Notes
- ดึงผู้สมัคร/สถานะหีบจาก election-admin `ELECTION_CONFIG_QUERY` token (sync in-process) — ไม่ข้าม DB boundary (D3-3)
- re-check `isVotingOpen` ตอน ConfirmBallot กันหีบปิดระหว่างกรอก (D3-4)
- vote-crypto ยังไม่ build → `NoopBallotConfirmationConsumer` (stub); sealed selections เก็บชั่วคราว รักษา secrecy (D3-5)
- ConfirmBallot idempotent ต่อ (voterId, electionId) ผ่าน DB unique + CONFIRMED terminal (P-BV2)
- prisma/schema.prisma + app.module.ts + core filter เป็น shared files — แก้ใน wave 3/4 หลัง domain/application เสร็จ เพื่อเลี่ยง conflict
