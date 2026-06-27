# Tasks — Unit: election-admin

## Summary
- **Total Tasks**: 15 tasks ใน 5 phases
- **Execution Waves**: 4 waves
- **Strategy**: แตกตาม Clean Architecture layer
- **Testing Approach**: Hybrid (TDD สำหรับ PollWindowPolicy/PollSchedule; test-after adapters/controller)
- **Derived from**: election-admin design (components, data-model, api-spec, correctness)

## Task Phases

- [x] 1. Domain — Election & Poll model
  - [x] 1.1 (TDD) Election aggregate + Candidate + value objects (TimeWindow, SeatCount, CandidateRef) + invariants
    - **Deps**: foundation | **Ref**: components.md; data-model.md
  - [x] 1.2 (TDD) PollSchedule aggregate (state machine) + extend (monotonic) + PollWindowPolicy (pure) + PBT P-EA1, P-EA2
    - **Deps**: 1.1 | **Ref**: correctness.md — P-EA1/P-EA2
  - [x] 1.3 Domain events: admin.election.configured / admin.poll.opened|closed|paused|extended
    - **Deps**: 1.1 | **Ref**: components.md — Domain events

- [x] 2. Application — Use cases + ports
  - [x] 2.1 Ports: ElectionRepositoryPort, PollSchedulerPort, MetricsAggregatorPort + provided ElectionConfigQueryPort
    - **Deps**: 1.1 | **Ref**: components.md — Application
  - [x] 2.2 Use cases: CreateElectionEvent, ConfigurePollSchedule, OpenPoll, ClosePoll (publish events + audit) + tests (fakes)
    - **Deps**: 1.2, 1.3, 2.1 | **Ref**: components.md
  - [x] 2.3 Use cases: TriggerEmergencyControl (pause/resume/extend), GetMonitorSnapshot + ElectionConfigQueryPort impl + tests
    - **Deps**: 2.1, 1.2 | **Ref**: components.md; api-spec.md — emergency

- [x] 3. Infrastructure — persistence & migration
  - [x] 3.1 Prisma schema: Election, Candidate, PollSchedule + enums + migration
    - **Deps**: 1.1 | **Ref**: data-model.md — Entities, Migration
  - [x] 3.2 PrismaElectionRepository (implements ElectionRepositoryPort) via UnitOfWork
    - **Deps**: 3.1, 2.1 | **Ref**: components.md — Infrastructure
  - [x] 3.3 (Integration) Testcontainers Postgres: repo CRUD + schedule persistence + extend monotonic
    - **Deps**: 3.2 | **Ref**: testing-strategy (foundation)

- [x] 4. Infrastructure — scheduler & metrics
  - [x] 4.1 NestSchedulerAdapter (implements PollSchedulerPort) — ตั้งเวลายิง open/close (idempotent + Redis leader-lock)
    - **Deps**: 2.1 | **Ref**: components.md; design — Risk #1
  - [x] 4.2 RedisMetricsAggregator (implements MetricsAggregatorPort) — subscribe events → aggregate Redis counters
    - **Deps**: 2.1 | **Ref**: components.md; data-model.md — Redis
  - [x] 4.3 (Integration) Testcontainers Redis: metrics aggregate from events + snapshot
    - **Deps**: 4.2 | **Ref**: testing-strategy (foundation)

- [x] 5. Interface — HTTP + SSE
  - [x] 5.1 ElectionAdminController (RBAC EC_ADMIN): elections, candidates, schedule, open/close, emergency + zod DTOs
    - **Deps**: 2.2, 2.3 | **Ref**: api-spec.md — Endpoints
  - [x] 5.2 MonitorController SSE (/monitor/stream) + /monitor/snapshot
    - **Deps**: 4.2 | **Ref**: api-spec.md — SSE
  - [x] 5.3 election-admin NestJS module (composition root wiring ports→adapters, register controllers, scheduler)
    - **Deps**: 3.2, 4.1, 4.2, 5.1, 5.2 | **Ref**: components.md
  - [x] 5.4 (E2E) Playwright smoke: configure election→set schedule→open→close; emergency extend → 200; vote outside window blocked (via ElectionConfigQueryPort contract)
    - **Deps**: 5.3 | **Ref**: api-spec.md

## Task Summary
| Task | Title | Deps | Status |
|------|-------|------|--------|
| 1.1–1.3 | Domain: Election/Candidate, PollSchedule+PollWindowPolicy (P-EA1/P-EA2), events | foundation | ⬜ |
| 2.1–2.3 | Application: ports + use cases + ElectionConfigQueryPort | 1.x | ⬜ |
| 3.1–3.3 | Persistence: schema/migration, repo, integration | 1.1/2.1 | ⬜ |
| 4.1–4.3 | Scheduler + Redis metrics + integration | 2.1 | ⬜ |
| 5.1–5.4 | Interface: REST + SSE + module + E2E | 2.x/3.x/4.x | ⬜ |

## Requirements Coverage
| US | Tasks | Status |
|----|-------|--------|
| US-019 (จัดการ election/เขต/ผู้สมัคร) | 1.1, 2.2, 3.1, 3.2, 5.1 | ⬜ |
| US-020 (เปิด-ปิดหีบตามเวลา) | 1.2, 2.2, 4.1, 5.1 | ⬜ |
| US-021 (monitor + emergency) | 2.3, 4.2, 5.2 | ⬜ |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| Election/Candidate aggregate | 1.1, 3.1, 3.2 |
| PollSchedule + PollWindowPolicy | 1.2 |
| Domain events | 1.3 |
| Use cases + ElectionConfigQueryPort | 2.2, 2.3, 2.1 |
| PrismaElectionRepository | 3.2 |
| NestSchedulerAdapter | 4.1 |
| RedisMetricsAggregator | 4.2 |
| ElectionAdminController | 5.1 |
| MonitorController (SSE) | 5.2 |
| Module composition root | 5.3 |

## Testing Coverage
- **Unit**: 1.1, 1.2, 2.2, 2.3
- **PBT**: 1.2 (P-EA1 poll-window, P-EA2 schedule monotonicity)
- **Integration**: 3.3 (Postgres), 4.3 (Redis)
- **E2E**: 5.4 (configure→open→close, emergency extend)
- **Coverage summary**: 4/4 components มี test; 7 REST + 1 SSE endpoints มี controller/E2E coverage

## Definition of Done
- Clean Architecture boundaries ผ่าน ESLint (domain/application pure)
- PBT P-EA1, P-EA2 ผ่าน
- typecheck + lint ผ่าน
- migration ใช้ได้ (integration test ผ่าน)
- ทุก endpoint มี coverage

## Execution Waves
| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (Domain) | foundation |
| 2 | P2 (Application) | P1 |
| 3 | P3 (Persistence), P4 (Scheduler+Metrics) | P2 |
| 4 | P5 (Interface + module + E2E) | P3, P4 |

### File Ownership
- P1/P2 → `apps/api/src/modules/election-admin/domain/**`, `.../application/**`
- P3 → `apps/api/src/modules/election-admin/infrastructure/persistence/**`, `prisma/schema.prisma` (+ migration)
- P4 → `apps/api/src/modules/election-admin/infrastructure/scheduler/**`, `.../infrastructure/metrics/**`
- P5 → `apps/api/src/modules/election-admin/interface/**`, `.../election-admin.module.ts`, `apps/api/test/e2e/**`

## Notes
- Scheduler ต้อง idempotent (event id) + Redis leader-lock เพื่อกัน open/close ซ้ำในหลาย instance (design Risk #1)
- prisma/schema.prisma ถูกแก้ใน P3 (shared file) — ทำใน wave 3 หลัง domain/application เสร็จ เพื่อเลี่ยง conflict กับ unit อื่นที่อาจแก้ schema
