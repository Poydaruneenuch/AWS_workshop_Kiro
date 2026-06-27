# Tasks Decisions (D4) — Unit: ballot-voting

## Context Summary
- **Unit**: ballot-voting — 4 stories, 4 components, 5 REST endpoints, 3 Prisma entities ใหม่
- **Inherited from foundation**: testing stack (Vitest/Testcontainers/Playwright/fast-check), Clean Architecture, ACL/port pattern, CI/CD เลื่อน
- **Design (D3)**: session-JWT gate; Redis draft; ElectionConfigQueryPort (election-admin); re-check poll open at confirm; vote-crypto handoff via provided port (stub); receipt opaque; PBT P-BV1/P-BV2/P-BV3

---

## Decision Questions

### D4-1: แนวทางการพัฒนา/ทดสอบ
- 1) Hybrid — TDD สำหรับ pure domain (BallotSelectionRules, BallotSession state machine, VotingReceipt → P-BV1/P-BV2/P-BV3) + test-after สำหรับ repo/draft/controller **(Recommended)**
- 2) TDD ทั้งหมด
- 3) Test-after ทั้งหมด
- 4) Other: _______

**Answer**: 1) Hybrid

### D4-2: ขอบเขต testing
- 1) Unit + PBT + Integration (Testcontainers Postgres: session/receipt unique + Redis: draft TTL) + E2E smoke (load→select→review→confirm→receipt; poll-closed blocked) **(Recommended)**
- 2) Unit + PBT + Integration
- 3) Unit + PBT
- 4) Other: _______

**Answer**: 1) Unit + PBT + Integration + E2E smoke

### D4-3: การแตกงาน
- 1) ตาม Clean Architecture layer: domain (Ballot/BallotSelectionRules/VotingReceipt) → application (5 use cases + ports) → infrastructure (Redis draft, Prisma repos, crypto-handoff stub, ElectionConfigQuery binding) → interface (BallotController) **(Recommended)**
- 2) ตาม endpoint/story
- 3) Other: _______

**Answer**: 1) ตาม Clean Architecture layer

### D4-4: งาน migration
- 1) รวมงาน Prisma migration (BallotSession/VotingReceipt/SealedBallot + enum + unique constraints) ในเฟส infrastructure **(Recommended)**
- 2) แยกเป็น task migration ก่อนเริ่ม
- 3) Other: _______

**Answer**: 1) รวมงาน Prisma migration ในเฟส infrastructure

### D4-5: การเชื่อม cross-unit (ElectionConfigQueryPort + vote-crypto handoff)
- 1) Consume `ELECTION_CONFIG_QUERY` token ที่ election-admin export ตรง ๆ; vote-crypto handoff เป็น provided port + NoopBallotConfirmationConsumer (stub) สลับเป็น real adapter ภายหลัง **(Recommended)**
- 2) สร้าง facade/ACL ของตัวเองครอบ election-admin
- 3) เลื่อนการเชื่อมออกไป
- 4) Other: _______

**Answer**: 1) Consume ELECTION_CONFIG_QUERY token + vote-crypto handoff via provided port (stub)

### D4-6: การทำงานคู่ขนาน
- 1) Waves ตาม layer; เปิดคู่ขนานเฉพาะ adapters อิสระ (Redis draft / Prisma repos / crypto-handoff stub) **(Recommended)**
- 2) Sequential ทั้งหมด
- 3) Other: _______

**Answer**: 1) Waves ตาม layer; adapters อิสระคู่ขนานได้

---

## Decisions Summary
- D4-1 Approach: Hybrid (TDD for pure domain P-BV1/P-BV2/P-BV3 + test-after adapters/controller)
- D4-2 TestingScope: Unit + PBT + Integration (Testcontainers Postgres+Redis) + E2E smoke
- D4-3 Breakdown: By Clean Architecture layer (domain → application → infrastructure → interface)
- D4-4 Migration: Prisma migration (3 entities + enum + unique constraints) within infrastructure phase
- D4-5 CrossUnit: Consume ELECTION_CONFIG_QUERY token; vote-crypto handoff via provided port + Noop stub
- D4-6 Parallel: Waves by layer; independent adapters (Redis draft/Prisma repos/crypto stub) parallel

---

**Instructions**: กรอกคำตอบแล้วตอบ "done" หรือ "use recommendations"
