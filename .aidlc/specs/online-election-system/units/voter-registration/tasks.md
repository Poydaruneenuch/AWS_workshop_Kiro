# Tasks — Unit: voter-registration

## Summary
- **Total Tasks**: 16 tasks ใน 5 phases
- **Execution Waves**: 4 waves
- **Strategy**: แตกตาม Clean Architecture layer
- **Testing Approach**: Hybrid (TDD สำหรับ pure domain — VoteCastStatus/ReconciliationPolicy/EligibilityRules/RegistrationWindow; test-after adapters/controller)
- **Derived from**: voter-registration design (components, data-model, api-spec, correctness)

## Task Phases

- [x] 1. Domain — Eligibility, Registration & VoteCast model
  - [x] 1.1 (TDD) VoteCastStatus state machine (PENDING_RECONCILIATION→CONFIRMED/RECONCILED/DUPLICATE_DETECTED) + ReconciliationPolicy (pure) + PBT P-VR1, P-VR2
    - **Deps**: foundation | **Ref**: components.md — Domain; correctness.md — P-VR1/P-VR2
  - [x] 1.2 (TDD) EligibilityRules (อายุ≥18, กทม., ไม่เพิกถอน) + RegistrationWindow (isOpen) + value objects (NationalId hash, DistrictCode) + PBT P-VR3
    - **Deps**: foundation | **Ref**: components.md — Domain; correctness.md — P-VR3
  - [x] 1.3 OnlineRegistration aggregate + domain events (registration.voter.registered-online, registration.vote.cast-recorded)
    - **Deps**: 1.1 | **Ref**: components.md — Domain events; data-model.md

- [x] 2. Application — Use cases + ports
  - [x] 2.1 Ports: CivilRegistryPort, CentralPollingPort, EligibilityCachePort, VoterRepository, RegistrationRepository, VoteCastRepository, RegistrationWindowRepository + provided DoubleVoteCheckPort
    - **Deps**: 1.1 | **Ref**: components.md — Application
  - [x] 2.2 Use cases: CheckEligibility (cache→registry→rules→upsert Voter), RegisterOnlineVoting (window enforcement) + tests (fakes)
    - **Deps**: 1.2, 1.3, 2.1 | **Ref**: components.md; api-spec.md
  - [x] 2.3 Use cases: CheckDoubleVote (2s timeout→fallback), MarkVoteCast (idempotent insert-or-ignore), ReconcilePendingVotes + tests (fakes)
    - **Deps**: 1.1, 2.1 | **Ref**: components.md; correctness.md — P-VR1/P-VR2

- [x] 3. Infrastructure — persistence & migration
  - [x] 3.1 Prisma schema: OnlineRegistration, VoteCastStatus, RegistrationWindow + enums + unique(voterId,electionId) + unique(voteToken) + migration
    - **Deps**: 1.1 | **Ref**: data-model.md — Entities, Migration
  - [x] 3.2 Prisma repos: PrismaVoterRepository (upsert by nationalIdHash), Registration, VoteCast (insert-or-ignore), RegistrationWindow — via UnitOfWork
    - **Deps**: 3.1, 2.1 | **Ref**: components.md — Infrastructure
  - [x] 3.3 (Integration) Testcontainers Postgres: double-vote กันด้วย unique constraint, MarkVoteCast idempotency, window query
    - **Deps**: 3.2 | **Ref**: testing-strategy (foundation); correctness.md — P-VR1

- [x] 4. Infrastructure — external ACL, cache, scheduler, event consumer
  - [x] 4.1 StubCivilRegistryAdapter (CivilRegistryPort) + StubCentralPollingAdapter (CentralPollingPort, 2s timeout, idempotent) + contract tests (request/response shape)
    - **Deps**: 2.1 | **Ref**: components.md — Infrastructure; design — Risk #1
  - [x] 4.2 RedisEligibilityCache (non-PII, TTL) + ReconciliationScheduler (Redis leader-lock) + VoteSubmittedEventHandler (idempotent consumer ของ crypto.vote.submitted, key=voteToken)
    - **Deps**: 2.1, 2.3 | **Ref**: components.md; data-model.md — Redis; design — Risk #2
  - [x] 4.3 (Integration) Testcontainers Redis: eligibility cache TTL/non-PII, reconcile job, event handler idempotency (no-op safe)
    - **Deps**: 4.1, 4.2 | **Ref**: testing-strategy (foundation)

- [x] 5. Interface — HTTP + module + E2E
  - [x] 5.1 VoterRegistrationController: eligibility/check, registrations (POST), registrations/me (GET) + zod DTOs + error mapping (NOT_ELIGIBLE/ALREADY_REGISTERED/REGISTRATION_CLOSED)
    - **Deps**: 2.2 | **Ref**: api-spec.md — Endpoints
  - [x] 5.2 ReconciliationAdminController (RBAC EC_ADMIN): admin/reconcile + expose DoubleVoteCheckPort (provided)
    - **Deps**: 2.3 | **Ref**: api-spec.md — admin/reconcile, internal port
  - [x] 5.3 voter-registration NestJS module (composition root: wire ports→adapters, register controllers, scheduler, event handler) + register ใน AppModule
    - **Deps**: 3.2, 4.1, 4.2, 5.1, 5.2 | **Ref**: components.md
  - [x] 5.4 (E2E) Playwright smoke: check eligibility→register; ลงทะเบียนนอก window ถูกบล็อก; กันลงคะแนนซ้ำ (MarkVoteCast ซ้ำ → คงสถานะเดียว)
    - **Deps**: 5.3 | **Ref**: api-spec.md; correctness.md — P-VR1/P-VR3

## Task Summary
| Task | Title | Deps | Status |
|------|-------|------|--------|
| 1.1–1.3 | Domain: VoteCastStatus+ReconciliationPolicy (P-VR1/P-VR2), EligibilityRules+RegistrationWindow (P-VR3), OnlineRegistration+events | foundation | ⬜ |
| 2.1–2.3 | Application: ports + use cases (eligibility/register/double-vote/mark/reconcile) | 1.x | ⬜ |
| 3.1–3.3 | Persistence: schema/migration, repos (unique-constraint), integration | 1.1/2.1 | ⬜ |
| 4.1–4.3 | External ACL stub + cache + scheduler + event consumer + integration | 2.x | ⬜ |
| 5.1–5.4 | Interface: REST + admin + module + E2E | 2.x/3.x/4.x | ⬜ |

## Requirements Coverage
| US | Tasks | Status |
|----|-------|--------|
| US-001 (ตรวจสอบสิทธิ์) | 1.2, 2.2, 3.2, 4.1, 4.2, 5.1 | ⬜ |
| US-002 (ลงทะเบียน online) | 1.2, 1.3, 2.2, 3.1, 3.2, 5.1 | ⬜ |
| US-003 (กันลงคะแนนซ้ำ real-time) | 1.1, 2.3, 3.2, 4.1, 5.2 | ⬜ |
| US-004 (fallback + reconciliation) | 1.1, 2.3, 4.2, 5.2 | ⬜ |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| VoteCastStatus state machine + ReconciliationPolicy | 1.1 |
| EligibilityRules + RegistrationWindow + value objects | 1.2 |
| OnlineRegistration aggregate + domain events | 1.3 |
| Ports (Civil/CentralPolling/Cache/Repos/DoubleVoteCheck) | 2.1 |
| Use cases (CheckEligibility/RegisterOnlineVoting) | 2.2 |
| Use cases (CheckDoubleVote/MarkVoteCast/ReconcilePendingVotes) | 2.3 |
| Prisma schema + migration (unique constraints) | 3.1 |
| Prisma repositories (Voter upsert, VoteCast insert-or-ignore) | 3.2 |
| StubCivilRegistry/StubCentralPolling adapters | 4.1 |
| RedisEligibilityCache + ReconciliationScheduler + VoteSubmittedEventHandler | 4.2 |
| VoterRegistrationController | 5.1 |
| ReconciliationAdminController + DoubleVoteCheckPort | 5.2 |
| Module composition root | 5.3 |

## Testing Coverage
- **Unit**: 1.1, 1.2, 2.2, 2.3
- **PBT**: 1.1 (P-VR1 double-vote prevention, P-VR2 reconciliation idempotency), 1.2 (P-VR3 window enforcement)
- **Contract**: 4.1 (ACL stub request/response shape)
- **Integration**: 3.3 (Postgres unique-constraint/idempotency), 4.3 (Redis cache/reconcile/event)
- **E2E**: 5.4 (eligibility→register; window block; double-vote prevention)
- **Coverage summary**: 4/4 components มี test; 4 REST + 1 internal port มี controller/E2E coverage

## Definition of Done
- Clean Architecture boundaries ผ่าน ESLint (domain/application pure — ห้าม import NestJS/Prisma/ioredis/axios)
- PBT P-VR1, P-VR2, P-VR3 ผ่าน
- typecheck + lint ผ่าน
- migration ใช้ได้ (integration test ผ่าน)
- กันลงคะแนนซ้ำพิสูจน์ด้วย integration (unique constraint) + PBT
- ทุก endpoint มี coverage

## Execution Waves
| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (Domain) | foundation |
| 2 | P2 (Application) | P1 |
| 3 | P3 (Persistence), P4 (External/Cache/Scheduler/Event) | P2 |
| 4 | P5 (Interface + module + E2E) | P3, P4 |

### File Ownership
- P1/P2 → `apps/api/src/modules/voter-registration/domain/**`, `.../application/**`
- P3 → `apps/api/src/modules/voter-registration/infrastructure/persistence/**`, `prisma/schema.prisma` (+ migration)
- P4 → `apps/api/src/modules/voter-registration/infrastructure/{external,cache,scheduler,messaging}/**`
- P5 → `apps/api/src/modules/voter-registration/interface/**`, `.../voter-registration.module.ts`, `apps/api/src/app.module.ts` (register), `apps/api/test/e2e/**`

## Notes
- กันลงคะแนนซ้ำใช้ DB unique(voterId, electionId) เป็น source of truth + MarkVoteCast idempotent (insert-or-ignore) — ทนต่อ retry/concurrent/หลายช่องทาง (D3-6)
- คูหากลาง timeout 2s → บันทึก PENDING_RECONCILIATION (ไม่ปฏิเสธผู้ใช้); reconcile ผ่าน scheduler (leader-lock) + manual admin (D3-3/D3-4/D3-5)
- VoteSubmittedEventHandler ต้อง no-op safe ก่อน vote-crypto ถูก build; idempotency key = voteToken (D3-9)
- prisma/schema.prisma + app.module.ts เป็น shared files — แก้ใน wave 3/4 หลัง domain/application เสร็จ เพื่อเลี่ยง conflict กับ unit อื่น
