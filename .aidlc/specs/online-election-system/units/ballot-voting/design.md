# Design Document: ballot-voting

## Summary
- **Architecture**: NestJS module ตาม Clean Architecture (สืบทอด convention จาก foundation) — domain/application pure, infrastructure/interface adapters
- **Stack**: TS/NestJS + PostgreSQL/Prisma (3 ตารางใหม่) + Redis (draft) + foundation AuthGuard/CacheStore/AuditWriter/Clock/EventBus/UnitOfWork + shared kernel Voter/District (reuse)
- **Components**: 4 — Domain (BallotSession + BallotSelectionRules + VotingReceipt + VO), Application (5 use cases + ports), Infrastructure (Redis draft + Prisma repos + crypto-handoff stub + ElectionConfigQuery binding), Interface (BallotController)
- **Entities**: 3 ใหม่ (BallotSession, VotingReceipt, SealedBallot) + reuse shared kernel
- **Endpoints**: 5 — GET ballot, POST selections, GET review, POST confirm, GET receipt
- **Integrations**: election-admin `ElectionConfigQueryPort` (candidates + poll status, sync in-process); identity-auth session JWT (gate); vote-crypto ผ่าน `BallotConfirmationConsumerPort` (stub no-op จนกว่าจะ build)
- **Testing**: PBT Yes — P-BV1 selection validity, P-BV2 confirm immutability, P-BV3 receipt secrecy
- **Key Decisions**: gate ด้วย session JWT; draft ใน Redis; ดึง config จาก election-admin; re-check หีบเปิดตอน confirm; ส่งต่อ vote-crypto ผ่าน provided port (stub) + รักษา ballot secrecy; receipt = opaque trackingId เท่านั้น; กติกาเลือก GOVERNOR≤1 / COUNCIL≤seatCount + noVote exclusive; persist session/receipt ใน Postgres

## Architecture

### Context (ภายใน modular monolith)
```
[apps/web] ──REST /api/v1/ballot/*──▶ [ballot-voting module] (AuthGuard VOTER)
                                         │ uses (ports)
   ┌────────────────────┬───────────────┴───────┬──────────────────┬────────────────┐
   ▼                    ▼                       ▼                  ▼                ▼
ElectionConfigQueryPort BallotDraftPort   BallotSession/Receipt/  BallotConfirmation AuditWriter
(election-admin, sync)  (Redis)           SealedBallot Repo       ConsumerPort       +EventBus/Outbox
 getCandidates/                            (Prisma)               (vote-crypto stub)
 getPollStatus

publish voting.ballot.confirmed ─▶ (vote-crypto later) ; subscribe voter.otp.verified ─▶ audit/binding
```

### Key Design Decisions
1. **Gate ด้วย session JWT** (D3-1) — identity-auth ออก JWT role VOTER; ballot endpoints ใช้ foundation AuthGuard (event ใช้เพื่อ audit เท่านั้น)
2. **Config จาก election-admin port** (D3-3) — ไม่ข้าม boundary ไปอ่าน DB ของ unit อื่น; reuse `ElectionConfigQueryPort`
3. **Re-check หีบเปิดตอน confirm** (D3-4) — กันกรณีหีบปิดระหว่างผู้ใช้กรอก
4. **Ballot secrecy + E2E forward-compat** (D3-5/D3-6) — receipt ไม่มีเนื้อหา; confirmed selections "sealed" ชั่วคราวรอ vote-crypto เข้ารหัส (E2E client-side จะมาแทน) แล้วลบ; ส่งต่อผ่าน provided port (stub now)
5. **Confirm immutability + one-session-per-voter** (D3-8/P-BV2) — DB unique(voterId, electionId) + CONFIRMED terminal

## Traceability

| Requirement | Component(s) | API Endpoint(s) | Design File | Status |
|---|---|---|---|---|
| US-007 (แสดงบัตรตามเขต + no-vote) | LoadBallot, BallotSelectionRules, ElectionConfigQueryPort | GET /ballot | components.md, api-spec.md, correctness.md (P-BV1) | ✅ Covered |
| US-008 (review & confirm, ห้ามแก้หลังยืนยัน) | SelectChoices, ReviewBallot, ConfirmBallot, BallotSession | POST /ballot/selections, GET /ballot/review, POST /ballot/confirm | components.md, correctness.md (P-BV1/P-BV2) | ✅ Covered |
| US-009 (voting receipt, ไม่เปิดเผยเนื้อหา) | IssueReceipt, VotingReceipt, TrackingIdentifier | POST /ballot/confirm, GET /ballot/receipt | api-spec.md, correctness.md (P-BV3) | ✅ Covered |
| US-010 (flow ≤ 5 นาที, progress, accessibility) | BallotController (step metadata) + apps/web (WCAG, progress, help) | ทุก endpoint (step 1/4..4/4) | components.md; design — Risk #3 | ⚠️ Partial (API flow + step meta ใน unit นี้; UI/accessibility/วิดีโอช่วยเหลือ อยู่ที่ apps/web) |

### Coverage Summary
- Requirements covered: 4/4 (US-007..010; US-010 ส่วน UI อยู่ที่ apps/web — documented)
- Gaps: ไม่มี (US-010 ฝั่ง UI เป็นงาน web layer ตาม foundation WCAG base)
- Components without requirement: ไม่มี

## Open Questions & Risks
| # | Risk | Impact | Status |
|---|------|--------|--------|
| 1 | vote-crypto ยังไม่ build → confirmed selections เก็บ sealed ชั่วคราว server-side (ยังไม่ E2E จริง) ผ่าน stub consumer | High | Open (mitigated by provided port + secrecy on receipt/audit) |
| 2 | session → voterId resolution: JWT subject ↔ Voter ยังไม่มี resolver (เหมือน voter-registration) → ใช้ subject เป็น voterId ชั่วคราว | Medium | Open (forward-compatible) |
| 3 | US-010 accessibility/flow timing วัดผลจริงต้องทดสอบที่ apps/web (WCAG 2.1 AA) | Medium | Deferred to web layer |

## Detailed Specifications
- [Components](design/components.md)
- [Data Model](design/data-model.md)
- [API Specification](design/api-spec.md)
- [Correctness Properties](design/correctness.md)

> NFR, testing architecture, repo structure, conventions: สืบทอดจาก foundation (`units/foundation/design/*`, `.kiro/steering/*`)

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md (FR-03) | Requirements | US-007..010 |
| units/election-admin/design/* (ElectionConfigQueryPort) | Upstream contract | LoadBallot, ConfirmBallot |
| units/identity-auth/design/* (session JWT) | Upstream contract | access gating |
| units/foundation/design/* | Shared conventions | ทุกส่วน |
