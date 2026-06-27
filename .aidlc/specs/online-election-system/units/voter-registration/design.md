# Design Document: voter-registration

## Summary
- **Architecture**: NestJS module ตาม Clean Architecture (สืบทอด convention จาก foundation) — domain/application pure, infrastructure/interface adapters
- **Stack**: TS/NestJS + PostgreSQL/Prisma (3 ตารางใหม่) + Redis (eligibility cache, leader-lock) + foundation CacheStore/AuditWriter/Clock/EventBus/UnitOfWork + shared kernel Voter/District (reuse)
- **Components**: 4 — Domain (VoterEligibility + OnlineRegistration + VoteCastStatus state machine + pure rules), Application (5 use cases + ports), Infrastructure (stub ACL adapters + Prisma repos + scheduler + event handler), Interface (VoterRegistration + Reconcile admin controllers)
- **Entities**: 3 ใหม่ (OnlineRegistration, VoteCastStatus, RegistrationWindow) + reuse shared kernel
- **Endpoints**: 4 — eligibility/check, registrations (POST), registrations/me (GET), admin/reconcile + 1 internal sync port (DoubleVoteCheckPort)
- **Integrations**: ทะเบียนราษฎร์ + ระบบคูหากลาง ผ่าน ACL ports (stub + contract test; ยังไม่มี spec จริง)
- **Testing**: PBT Yes — P-VR1 double-vote prevention, P-VR2 reconciliation idempotency, P-VR3 window enforcement
- **Key Decisions**: stub ACL + contract test; cache non-PII TTL สั้น; timeout 2s → fallback pending; state machine PENDING→CONFIRMED/RECONCILED/DUPLICATE; กันซ้ำด้วย DB unique constraint + idempotent MarkVoteCast; reconcile = scheduled job + manual; upsert Voter ด้วย nationalIdHash; idempotent consumer ของ crypto.vote.submitted

## Architecture

### Context (ภายใน modular monolith)
```
[apps/web] ──REST /api/v1/voter/*──▶ [voter-registration module]
                                        │ uses (ports)
   ┌───────────────┬───────────────┬────┴────────┬──────────────┬─────────────┐
   ▼               ▼               ▼             ▼              ▼             ▼
CivilRegistryPort CentralPolling  EligibilityCache  Voter/Reg/   AuditWriter  EventBus
(ทะเบียนราษฎร์ ACL) Port(คูหากลาง)  (Redis)         VoteCast Repo  (foundation) +Outbox
   stub+contract   stub, 2s timeout                 (Prisma)

[EventBus] crypto.vote.submitted ─▶ VoteSubmittedEventHandler (idempotent) ─▶ MarkVoteCast
[Scheduler] poll PENDING ─▶ ReconcilePendingVotes
```

### Key Design Decisions
1. **External ผ่าน ACL stub + contract test** (D3-1) — domain/application ไม่ผูก protocol; สลับเป็น real adapter ภายหลังโดยไม่แก้ business logic
2. **กันลงคะแนนซ้ำที่ DB** (D3-6) — unique(voterId, electionId) เป็น source of truth + MarkVoteCast idempotent (insert-or-ignore) → ทนต่อ retry/concurrent/หลายช่องทาง
3. **Resilience-first** (D3-3/D3-4) — คูหากลาง timeout 2s → บันทึก PENDING_RECONCILIATION แทนปฏิเสธผู้ใช้; reconcile ทีหลัง (scheduled + manual)
4. **PDPA by design** (D3-2/D3-7) — ไม่เก็บเลขบัตรดิบ (nationalIdHash), cache เฉพาะผล non-PII, ไม่ persist EligibilityRecord ถาวร
5. **Forward-compatible events** (D3-9) — เตรียม idempotent consumer ของ `crypto.vote.submitted` (key=voteToken) ไว้ก่อน vote-crypto จะถูก build

## Traceability

| Requirement | Component(s) | API Endpoint(s) | Design File | Status |
|---|---|---|---|---|
| US-001 (ตรวจสอบสิทธิ์) | CheckEligibility, EligibilityRules, StubCivilRegistryAdapter, RedisEligibilityCache, PrismaVoterRepository | POST /voter/eligibility/check | components.md, data-model.md, api-spec.md | ✅ Covered |
| US-002 (ลงทะเบียน online) | RegisterOnlineVoting, RegistrationWindow, PrismaRegistrationRepository | POST /voter/registrations | components.md, api-spec.md, correctness.md (P-VR3) | ✅ Covered |
| US-003 (กันลงคะแนนซ้ำ real-time) | CheckDoubleVote, MarkVoteCast, StubCentralPollingAdapter, PrismaVoteCastRepository | DoubleVoteCheckPort (internal), event MarkVoteCast | components.md, correctness.md (P-VR1) | ✅ Covered |
| US-004 (fallback + reconciliation) | VoteCastStatus state machine, ReconciliationPolicy, ReconciliationScheduler, ReconciliationAdminController | POST /voter/admin/reconcile | components.md, data-model.md, correctness.md (P-VR2) | ✅ Covered |

### Coverage Summary
- Requirements covered: 4/4 (US-001..004)
- Gaps: ไม่มี
- Components without requirement: ไม่มี (DoubleVoteCheckPort/VoteSubmittedEventHandler เป็น integration จำเป็นของ US-003)

## Open Questions & Risks
| # | Risk | Impact | Status |
|---|------|--------|--------|
| 1 | spec/credentials จริงของทะเบียนราษฎร์ + คูหากลางยังไม่มี → ใช้ stub ACL + contract test | High | Open (mitigated by ACL boundary) |
| 2 | `crypto.vote.submitted` schema ขึ้นกับ vote-crypto ที่ยังไม่ build → ยึด { voteToken, occurredAt } ตาม foundation integration.md | Medium | Open |
| 3 | electionId reference ยังไม่มี Election table ของ voter scope (election-admin เป็นเจ้าของ) → เก็บเป็น UUID reference | Low | Accepted |

## Detailed Specifications
- [Components](design/components.md)
- [Data Model](design/data-model.md)
- [API Specification](design/api-spec.md)
- [Correctness Properties](design/correctness.md)

> NFR, testing architecture, repo structure, conventions: สืบทอดจาก foundation (`units/foundation/design/*`, `.kiro/steering/*`)

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md (FR-01) | Requirements | US-001..004 |
| units/foundation/design/* | Shared conventions | ทุกส่วน (Clean Architecture, ports, ACL, audit, Voter/District, outbox/events) |
