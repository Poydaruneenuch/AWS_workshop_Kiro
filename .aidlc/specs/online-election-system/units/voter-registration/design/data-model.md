# Data Model — Unit: voter-registration

## Overview
- **Database**: PostgreSQL (Prisma 5.x) — สืบทอดจาก foundation
- **Scope**: เพิ่ม persistence models ของ unit นี้ใน `schema.prisma` แล้ว `prisma migrate`. อ้างอิง shared kernel (`Voter`, `District`) ของ foundation — ไม่สร้างซ้ำ
- **PDPA**: ไม่เก็บเลขบัตรประชาชนดิบ — ใช้ `nationalIdHash` (salted hash) ตาม convention ของ foundation `Voter`; ผล eligibility ที่ cache เป็น non-PII

> Clean Architecture: ตารางด้านล่างเป็น persistence model (infrastructure). domain entities/value objects เป็นคนละ type — แปลงผ่าน mapper ใน repository adapter

## Entities (new — voter-registration)

### OnlineRegistration
- **Purpose**: บันทึกการลงทะเบียนใช้สิทธิ์แบบ online ล่วงหน้า (US-002)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | voterId | UUID | yes | FK → Voter.id |
  | electionId | UUID | yes | (election reference) |
  | status | Enum | yes | `REGISTERED` |
  | districtCode | String | yes | FK → District.code (snapshot ขณะลงทะเบียน) |
  | confirmationRef | String | yes | หลักฐานยืนยันให้ผู้ใช้ |
  | registeredAt | DateTime | yes | default now |
- **Indexes**: **unique(voterId, electionId)**, index(electionId)
- **Business rules**: สร้างได้เฉพาะเมื่อ `RegistrationWindow.isOpen` และผ่าน eligibility

### VoteCastStatus
- **Purpose**: สถานะการใช้สิทธิ์ + การกระทบยอด (US-003/004) — source of truth กันลงคะแนนซ้ำ
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | voterId | UUID | yes | FK → Voter.id |
  | electionId | UUID | yes | |
  | channel | Enum | yes | `ONLINE`, `BOOTH` |
  | state | Enum | yes | `PENDING_RECONCILIATION`, `CONFIRMED`, `RECONCILED`, `DUPLICATE_DETECTED` |
  | voteToken | String | no | idempotency key (จาก `crypto.vote.submitted`) — unique เมื่อ not null |
  | recordedAt | DateTime | yes | default now |
  | reconciledAt | DateTime | no | |
- **Indexes**: **unique(voterId, electionId)** (กันซ้ำ — D3-6), unique(voteToken) where not null (idempotency — D3-9), index(state) (poll pending)
- **Business rules**: insert-or-ignore บน unique(voterId, electionId); การเปลี่ยน state เป็นไปตาม state machine; append เหตุการณ์ลง audit

### RegistrationWindow
- **Purpose**: ช่วงเวลาเปิดลงทะเบียน online ต่อ election (D3-8, เก็บใน unit เอง)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | unique |
  | opensAt | DateTime | yes | |
  | closesAt | DateTime | yes | closesAt > opensAt |
- **Indexes**: unique(electionId)
- **Business rules**: `isOpen(now) = opensAt ≤ now < closesAt`

> **EligibilityRecord**: ไม่ persist เป็นตารางถาวร (PDPA) — ผลลัพธ์ non-PII ถูก cache ใน Redis เท่านั้น; การลงทะเบียนสำเร็จจะ materialize เป็น `OnlineRegistration`

## Redis Key Schemas (cache, non-PII)
| Key pattern | Value | TTL | Purpose |
|-------------|-------|-----|---------|
| `vr:eligibility:{nationalIdHash}` | JSON { eligible: bool, districtCode } | ~10 นาที | cache ผลตรวจสอบสิทธิ์ (D3-2) |
| `vr:reconcile:leader` | lock token | สั้น | leader-lock ของ ReconciliationScheduler (D3-5) |

## Referenced Entities (foundation shared kernel — ไม่สร้างใหม่)
- **Voter** — upsert ด้วย nationalIdHash (D3-7); ผูก OnlineRegistration/VoteCastStatus ผ่าน voterId
- **District** — districtCode + seatCount
- **AuditEntry** — บันทึก VoteCastRecorded, DUPLICATE_DETECTED, การเข้าถึง admin reconcile (append-only hash chain)
- **OutboxEvent** — publish `VoterRegisteredOnline`, `VoteCastRecorded` แบบ transactional

## ER Diagram
```
Voter (1) ──< (N) OnlineRegistration
Voter (1) ──< (N) VoteCastStatus
District (1) ──< (N) OnlineRegistration   (districtCode)
RegistrationWindow (1 ต่อ electionId, standalone)
```

## Access Patterns
| Query | Frequency | Index Used |
|-------|-----------|------------|
| upsert Voter ด้วย nationalIdHash | สูง (ช่วงลงทะเบียน) | unique(nationalIdHash) — foundation |
| ตรวจ/insert VoteCastStatus (voterId, electionId) | สูง (วันเลือกตั้ง) | unique(voterId, electionId) |
| insert-or-ignore ด้วย voteToken | สูง | unique(voteToken) |
| poll VoteCastStatus state = PENDING_RECONCILIATION | กลาง (background) | index(state) |
| ดึง RegistrationWindow ของ election | สูง | unique(electionId) |

## Migration Strategy
- Prisma Migrate: เพิ่ม models `OnlineRegistration`, `VoteCastStatus`, `RegistrationWindow` + enums ใน `schema.prisma` → `prisma migrate dev`
- Unique constraints เป็นกลไกกันลงคะแนนซ้ำหลัก (DB-enforced)
