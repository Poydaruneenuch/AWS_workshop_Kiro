# Components — Unit: election-admin

## Overview
NestJS module ตาม Clean Architecture (reuse foundation: Prisma/UoW, EventBus/outbox, Redis, RBAC EC_ADMIN, AuditWriter, response/error). รับผิดชอบการตั้งค่าและควบคุมการเลือกตั้ง: election event/เขต/ผู้สมัคร, ตารางเปิด-ปิดหีบ, monitor real-time (SSE), emergency controls

## Components

### 1. Domain — Election & Poll model (`modules/election-admin/domain`)
- **Purpose**: business rules ของการตั้งค่าเลือกตั้งและช่วงเวลาเปิดหีบ (pure)
- **Exposes**:
  - Aggregate `Election` (root) — ผูกกับ `Candidate[]` และ District refs; invariants: ผู้ว่าฯ 1 ที่นั่งทั้ง กทม., สก. ตาม District.seatCount
  - Aggregate `PollSchedule` (root) — state `SCHEDULED → OPEN → CLOSED` (+ `PAUSED`), `open/close/pause/resume/extend`
  - Domain service `PollWindowPolicy` (pure): `isVotingOpen(schedule, now) → boolean` (open ก็ต่อเมื่ออยู่ใน [openAt, closeAt] และไม่ PAUSED)
  - Value objects: `TimeWindow`, `SeatCount`, `CandidateRef`
  - Domain events: `admin.election.configured`, `admin.poll.opened`, `admin.poll.closed`, `admin.poll.paused`, `admin.poll.extended`
- **Key decisions**: 1) PollWindowPolicy + extend เป็น pure → property-test (P-EA1/P-EA2); 2) extend เลื่อน closeAt ไปข้างหน้าเท่านั้น (monotonic)

### 2. Application — Use cases + ports (`modules/election-admin/application`)
- **Use cases**: CreateElectionEvent, ConfigurePollSchedule, OpenPoll, ClosePoll, TriggerEmergencyControl (pause/resume/extend), GetMonitorSnapshot
- **Provided sync port** (consumed by unit อื่น): `ElectionConfigQueryPort` — `getCandidates(districtCode)`, `getPollStatus(electionId, now)` (ballot-voting/counting ใช้)
- **Consumed ports**: `ElectionRepositoryPort`, `PollSchedulerPort` (ตั้ง job เปิด/ปิดตามเวลา), `MetricsAggregatorPort` (อ่าน snapshot), `EventBus`, `AuditWriter`, `Clock`

### 3. Infrastructure — adapters (`modules/election-admin/infrastructure`)
- **PrismaElectionRepository** (implements ElectionRepositoryPort) — Election/Candidate/PollSchedule ผ่าน UnitOfWork
- **NestSchedulerAdapter** (implements PollSchedulerPort) — ตั้งเวลายิง OpenPoll/ClosePoll (@nestjs/schedule); on-request time check เป็น authoritative, scheduler เป็นตัวกระตุ้น
- **RedisMetricsAggregator** (implements MetricsAggregatorPort) — subscribe domain events (vote submitted, security, health) → aggregate counters ใน Redis → อ่าน snapshot
- **Emergency**: ปรับ PollSchedule state + publish event ผ่าน outbox

### 4. Interface — HTTP + SSE (`modules/election-admin/interface`)
- **ElectionAdminController** (RBAC: EC_ADMIN) — CRUD election/candidate, configure schedule, open/close, emergency (pause/resume/extend)
- **MonitorController** — `GET /api/v1/admin/monitor/stream` (SSE) push turnout/health/security real-time; `GET /api/v1/admin/monitor/snapshot`
- ใช้ foundation ResponseEnvelopeInterceptor (สำหรับ non-SSE), GlobalExceptionFilter, RolesGuard

## Interactions
```
[ElectionAdminController] → CreateElectionEvent/ConfigurePollSchedule/OpenPoll/ClosePoll/Emergency
       → ElectionRepositoryPort(Prisma/UoW) + PollSchedulerPort + publish events(outbox) + AuditWriter
[MonitorController(SSE)] → GetMonitorSnapshot → MetricsAggregatorPort(Redis) ← (subscribe) domain events
[ballot-voting/counting] → ElectionConfigQueryPort.getPollStatus(now) → PollWindowPolicy
```
