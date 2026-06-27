# Components — Unit: voter-registration

## Overview
voter-registration เป็น NestJS module ตาม Clean Architecture (domain → application → infrastructure → interface) reuse cross-cutting จาก foundation (CacheStore, AuditWriter, Clock, EventBus, UnitOfWork, RolesGuard, shared kernel Voter/District). รับผิดชอบ: ตรวจสอบสิทธิ์ (US-001), ลงทะเบียน online ล่วงหน้า (US-002), กันลงคะแนนซ้ำ real-time + แจ้งคูหากลาง (US-003) และ fallback/reconciliation เมื่อคูหากลางไม่พร้อม (US-004)

## Components

### 1. Domain — Eligibility & Registration model (`modules/voter-registration/domain`)
- **Purpose**: business rules ของสิทธิ์/การลงทะเบียน/สถานะใช้สิทธิ์ (pure TS, ไม่มี IO)
- **Exposes**:
  - Aggregate `VoterEligibility` (root: `EligibilityRecord`) — ผลตรวจสอบสิทธิ์ (eligible, districtCode, เหตุผลที่ไม่ผ่าน)
  - Aggregate `OnlineRegistration` (root: `Registration`) — state: `REGISTERED` (online), ผูกกับ electionId
  - Entity `VoteCastStatus` — **state machine**: `PENDING_RECONCILIATION` → `CONFIRMED` | `RECONCILED` | `DUPLICATE_DETECTED` (+ channel: `ONLINE`/`BOOTH`, timestamps)
  - Value objects: `NationalId` (รับค่าเพื่อ hash, ไม่เก็บดิบ), `DistrictCode`, `RegistrationWindow` (opensAt/closesAt + `isOpen(now)`)
  - Domain services (pure): `EligibilityRules` (อายุ ≥ 18, ทะเบียนบ้าน กทม., ไม่ถูกเพิกถอน), `ReconciliationPolicy` (รวมสถานะ online/booth → ตัดสิน CONFIRMED/DUPLICATE_DETECTED แบบ deterministic)
  - Domain events: `registration.voter.registered_online` (VoterRegisteredOnline), `registration.vote.cast_recorded` (VoteCastRecorded)
- **Consumes**: foundation domain primitives (Result, AppError, Role)
- **Key decisions**: (D3-4) state machine ชัดเจนรองรับ pending; (D3-6) invariant "≤ 1 recorded cast ต่อ (voter, election)"; (D3-10) `EligibilityRules`/`ReconciliationPolicy`/`RegistrationWindow` เป็น pure → property-test ได้

### 2. Application — Use cases (`modules/voter-registration/application`)
- **Purpose**: orchestrate flow ผ่าน ports (ไม่รู้จัก framework/IO)
- **Use cases**:
  - `CheckEligibility` — `CivilRegistryPort.lookup` (ผ่าน cache) → `EligibilityRules` → upsert `Voter` (shared kernel) → คืน eligible + districtCode (US-001)
  - `RegisterOnlineVoting` — ตรวจ `RegistrationWindow.isOpen` + eligibility → บันทึก `Registration` → publish `VoterRegisteredOnline` → ออก confirmation (US-002)
  - `CheckDoubleVote` — query `CentralPollingPort.hasVotedAtBooth` (timeout 2s); ถ้า booth แล้ว → ปฏิเสธ; ถ้า ok → อนุญาต; **timeout/error → fallback** (US-003/004) — ใช้โดย ballot-voting ภายหลังผ่าน sync port
  - `MarkVoteCast` — **idempotent** (insert-or-ignore ด้วย unique constraint); บันทึก `VoteCastStatus` (CONFIRMED หรือ PENDING_RECONCILIATION ตามผล CentralPolling) → `CentralPollingPort.notifyVoteCast` (idempotent) → publish `VoteCastRecorded` (US-003)
  - `ReconcilePendingVotes` — ดึง PENDING_RECONCILIATION → query CentralPolling → `ReconciliationPolicy` → set RECONCILED/DUPLICATE_DETECTED; ถ้าพบซ้ำ → audit + alert (US-004)
- **Ports (unit-local, implement ที่ infrastructure)**: `CivilRegistryPort`, `CentralPollingPort`, `EligibilityCachePort`, `VoterRepository`, `RegistrationRepository`, `VoteCastRepository`, `RegistrationWindowRepository`
- **Consumes**: foundation `CacheStore`, `AuditWriter`, `Clock`, `EventBus`, `UnitOfWork` (จาก @election/shared-types)

### 3. Infrastructure — adapters (`modules/voter-registration/infrastructure`)
- **StubCivilRegistryAdapter** (implements `CivilRegistryPort`) — ACL ไปทะเบียนราษฎร์; ยังไม่มี spec จริง → stub deterministic + **contract test** (request/response shape), สลับเป็น real REST (mTLS) ภายหลังโดยไม่แตะ domain (D3-1)
- **StubCentralPollingAdapter** (implements `CentralPollingPort`) — ACL ไปคูหากลาง; **timeout 2s** (D3-3) → โยน `DependencyUnavailableError`; calls idempotent; dev/test ใช้ in-memory stub
- **RedisEligibilityCache** (implements `EligibilityCachePort`) — เก็บผล **non-PII** (eligible + districtCode) ใน Redis TTL ~10 นาที คีย์ด้วย nationalIdHash (D3-2, PDPA)
- **Prisma repositories**:
  - `PrismaVoterRepository` — **upsert** `Voter` ด้วย nationalIdHash (D3-7)
  - `PrismaRegistrationRepository` — `OnlineRegistration` (unique (voterId, electionId))
  - `PrismaVoteCastRepository` — `VoteCastStatus` (**unique (voterId, electionId)** เป็น source of truth กันซ้ำ — D3-6; insert-or-ignore)
  - `PrismaRegistrationWindowRepository` — `RegistrationWindow` ต่อ election (D3-8)
- **ReconciliationScheduler** (NestJS scheduler) — poll PENDING_RECONCILIATION เป็นช่วง ๆ เรียก `ReconcilePendingVotes`; เลือก leader-lock ผ่าน Redis (เหมือน election-admin) (D3-5)
- **VoteSubmittedEventHandler** (implements foundation idempotent consumer) — subscribe `crypto.vote.submitted`; idempotency key = `voteToken`; เรียก `MarkVoteCast`; no-op safe เมื่อ event ยังไม่มา (vote-crypto ยังไม่ build) (D3-9)
- **Key decisions**: external = stub + contract test; กันซ้ำที่ DB constraint; reconciliation เป็น scheduled job + manual

### 4. Interface — HTTP (`modules/voter-registration/interface`)
- **VoterRegistrationController**:
  - `POST /api/v1/voter/eligibility/check` — ตรวจสอบสิทธิ์ (US-001)
  - `POST /api/v1/voter/registrations` — ลงทะเบียน online (US-002)
  - `GET /api/v1/voter/registrations/me` — สถานะการลงทะเบียน/ใช้สิทธิ์ของตน
- **ReconciliationAdminController** (RBAC: EC_ADMIN):
  - `POST /api/v1/voter/admin/reconcile` — สั่ง reconcile รายการ pending แบบ manual (US-004, D3-5)
- ใช้ foundation ResponseEnvelopeInterceptor + GlobalExceptionFilter + ZodValidationPipe + AuthGuard/RolesGuard

## Interactions
```
[VoterRegistrationController]
  → [CheckEligibility]      → EligibilityCachePort(Redis) → CivilRegistryPort(stub ACL) → EligibilityRules → VoterRepository.upsert
  → [RegisterOnlineVoting]  → RegistrationWindow.isOpen + eligibility → RegistrationRepository → publish VoterRegisteredOnline
  → [GET registrations/me]  → RegistrationRepository + VoteCastRepository (read)

[ballot-voting (later)] ──sync port──▶ [CheckDoubleVote] → CentralPollingPort.hasVotedAtBooth (timeout 2s)
                                                          → ok | rejected | FALLBACK(pending)

[EventBus] crypto.vote.submitted ─▶ [VoteSubmittedEventHandler] → [MarkVoteCast]
                                                                  → VoteCastRepository (insert-or-ignore, unique)
                                                                  → CentralPollingPort.notifyVoteCast (idempotent)
                                                                  → publish VoteCastRecorded

[ReconciliationScheduler] (poll) / [Admin reconcile] ─▶ [ReconcilePendingVotes]
                                                          → CentralPollingPort + ReconciliationPolicy
                                                          → RECONCILED | DUPLICATE_DETECTED → AuditWriter (+ alert)
```
