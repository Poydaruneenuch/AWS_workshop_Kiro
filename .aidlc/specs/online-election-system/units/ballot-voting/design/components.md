# Components — Unit: ballot-voting

## Overview
ballot-voting เป็น NestJS module ตาม Clean Architecture (domain → application → infrastructure → interface) reuse cross-cutting จาก foundation (AuthGuard/RolesGuard, CacheStore, AuditWriter, Clock, EventBus, UnitOfWork) + shared kernel (District.seatCount). รับผิดชอบ flow การลงคะแนน: โหลดบัตรตามเขต (US-007) → เลือก/ตรวจทาน (US-008) → ยืนยันส่งบัตร → ออก receipt (US-009) ภายใต้ช่วงเวลาเปิดหีบ และ flow กระชับ (US-010)

## Components

### 1. Domain — Ballot model (`modules/ballot-voting/domain`)
- **Purpose**: business rules ของบัตร/การเลือก/การยืนยัน (pure TS, ไม่มี IO)
- **Exposes**:
  - Aggregate `BallotSession` (root: `Ballot`) — **state machine**: `DRAFT` → `CONFIRMED` (CONFIRMED เป็น terminal — แก้ไม่ได้, P-BV2)
  - Entities: `BallotSelection` (ตัวเลือกต่อบัตร GOVERNOR/COUNCIL), `VotingReceipt`
  - Value objects: `CandidateRef`, `NoVoteOption`, `TrackingIdentifier` (opaque), `BallotKind` (GOVERNOR | COUNCIL)
  - Domain service (pure) `BallotSelectionRules` — ตรวจความถูกต้องของการเลือก: GOVERNOR ≤ 1, COUNCIL ≤ `seatCount` (1–3), `NoVoteOption` mutually-exclusive กับการเลือกผู้สมัครในบัตรเดียวกัน (P-BV1)
  - Domain events: `voting.ballot.confirmed` (payload ไม่มีเนื้อหาบัตร: { ballotSessionId, districtCode, occurredAt } — ตาม foundation integration.md), `voting.receipt.issued`
- **Consumes**: foundation domain primitives (Result, AppError, Role)
- **Key decisions**: (D3-7) selection rules เป็น pure → property-test; (D3-2/D3-9) confirm immutability; receipt ไม่มีเนื้อหา (D3-6/secrecy)

### 2. Application — Use cases + ports (`modules/ballot-voting/application`)
- **Purpose**: orchestrate flow ผ่าน ports (ไม่รู้จัก framework/IO)
- **Use cases**:
  - `LoadBallot` (US-007): `ElectionConfigQueryPort.getPollStatus` (ต้อง isVotingOpen) + `getCandidates(districtCode)` → ประกอบบัตร GOVERNOR (citywide) + COUNCIL (เขตผู้ใช้) + ตัวเลือก NoVote
  - `SelectChoices` (US-008): ตรวจ `BallotSelectionRules` → เก็บ draft ผ่าน `BallotDraftPort` (Redis, TTL ~15 นาที)
  - `ReviewBallot` (US-008): อ่าน draft → สรุปตัวเลือกให้ยืนยัน
  - `ConfirmBallot` (US-008/US-009): **re-check** `getPollStatus().isVotingOpen` → validate selections → สร้าง `BallotSession` CONFIRMED (idempotent ต่อ voter+election) → seal selections (`SealedBallotRepository`) → publish `voting.ballot.confirmed` → ส่งต่อ `BallotConfirmationConsumerPort` (vote-crypto, stub now) → ออก receipt
  - `IssueReceipt` / `GetReceipt` (US-009): สร้าง/อ่าน `VotingReceipt` (opaque `TrackingIdentifier`, ไม่มีเนื้อหาบัตร)
- **Ports**:
  - consumed: `ElectionConfigQueryPort` (จาก election-admin), `BallotDraftPort` (Redis), `BallotSessionRepository`, `VotingReceiptRepository`, `SealedBallotRepository`
  - **provided-for-downstream**: `BallotConfirmationConsumerPort` (vote-crypto จะ implement; stub no-op ตอนนี้ — D3-5)
- **Consumes**: foundation `AuditWriter`, `Clock`, `EventBus`, `UnitOfWork`

### 3. Infrastructure — adapters (`modules/ballot-voting/infrastructure`)
- **RedisBallotDraftStore** (implements `BallotDraftPort`) — draft selections ใน Redis TTL ~15 นาที คีย์ด้วย ballotSessionId (D3-2)
- **Prisma repositories**: `PrismaBallotSessionRepository` (unique(voterId, electionId) — กันลงคะแนนซ้ำใน channel online), `PrismaVotingReceiptRepository` (unique(ballotSessionId), unique(trackingId)), `PrismaSealedBallotRepository` (sealed selections ชั่วคราว — vote-crypto ดึงไปเข้ารหัสแล้วลบ)
- **NoopBallotConfirmationConsumer** (implements `BallotConfirmationConsumerPort`) — stub no-op จนกว่า vote-crypto จะถูก build (D3-5); replaceable adapter
- **ElectionConfigQuery binding** — inject token `ELECTION_CONFIG_QUERY` ที่ election-admin export (sync in-process)
- **Key decisions**: draft ใน Redis; durable session/receipt ใน Postgres; ส่งต่อ crypto ผ่าน port (stub)

### 4. Interface — HTTP (`modules/ballot-voting/interface`)
- **BallotController** (RBAC: VOTER ผ่าน foundation `AuthGuard`):
  - `GET  /api/v1/ballot?electionId=` — โหลดบัตร (US-007)
  - `POST /api/v1/ballot/selections` — บันทึก draft (US-008)
  - `GET  /api/v1/ballot/review?electionId=` — สรุปก่อนยืนยัน (US-008)
  - `POST /api/v1/ballot/confirm` — ยืนยันส่งบัตร → receipt (US-008/009)
  - `GET  /api/v1/ballot/receipt?electionId=` — ดู receipt (US-009)
- ใช้ foundation ResponseEnvelopeInterceptor + GlobalExceptionFilter + ZodValidationPipe; response แต่ละขั้นแนบ step metadata (เช่น 1/4) เพื่อรองรับ flow ≤ 5 นาที (US-010); UI/accessibility (WCAG 2.1 AA) อยู่ที่ apps/web

## Interactions
```
[BallotController] (AuthGuard VOTER)
  → [LoadBallot]     → ElectionConfigQueryPort.getPollStatus(isVotingOpen) + getCandidates(districtCode)
  → [SelectChoices]  → BallotSelectionRules.validate → BallotDraftPort(Redis)
  → [ReviewBallot]   → BallotDraftPort(read)
  → [ConfirmBallot]  → getPollStatus (re-check) → BallotSelectionRules → BallotSession(CONFIRMED)
                        → SealedBallotRepository(seal) → publish voting.ballot.confirmed
                        → BallotConfirmationConsumerPort (vote-crypto stub) → IssueReceipt
  → [GetReceipt]     → VotingReceiptRepository(read)

[EventBus] voter.otp.verified ─▶ (audit/binding only — gating ใช้ session JWT)
```
