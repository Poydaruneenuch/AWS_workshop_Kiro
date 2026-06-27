# Data Model — Unit: ballot-voting

## Overview
- **Database**: PostgreSQL (Prisma 5.x) — สืบทอดจาก foundation
- **Scope**: เพิ่ม persistence models ของ unit นี้ + ใช้ shared kernel (Voter, District). Draft selections เป็น ephemeral ใน Redis (ไม่ persist)
- **Ballot secrecy (D3-5/D3-6)**: ตัวเลือกที่ยืนยัน (sealed) เก็บ "ชั่วคราว" รอ vote-crypto ดึงไปเข้ารหัส (E2E) แล้วลบ; receipt/audit ไม่มีเนื้อหาบัตร

> Clean Architecture: ตารางเป็น persistence model (infrastructure). domain เป็นคนละ type — แปลงผ่าน mapper

## Entities (new — ballot-voting)

### BallotSession
- **Purpose**: รอบการลงคะแนนของผู้ใช้หนึ่งคนต่อหนึ่งการเลือกตั้ง (US-007/008)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | voterId | UUID | yes | FK → Voter.id |
  | electionId | UUID | yes | |
  | districtCode | String | yes | FK → District.code (snapshot) |
  | status | Enum | yes | `DRAFT`, `CONFIRMED` |
  | createdAt | DateTime | yes | default now |
  | confirmedAt | DateTime | no | set เมื่อ CONFIRMED |
- **Indexes**: **unique(voterId, electionId)** (หนึ่งรอบต่อ voter/election — สอดคล้องหลักหนึ่งเสียง), index(status)
- **Business rules**: DRAFT→CONFIRMED เท่านั้น; CONFIRMED แก้ไม่ได้ (P-BV2)

### VotingReceipt
- **Purpose**: หลักฐานการลงคะแนน ไม่เปิดเผยเนื้อหา (US-009)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | ballotSessionId | UUID | yes | FK → BallotSession.id, unique |
  | trackingId | String | yes | unique (opaque) |
  | confirmedAt | DateTime | yes | |
- **Indexes**: unique(ballotSessionId), unique(trackingId)
- **Business rules**: ไม่มี field ที่เก็บตัวเลือก (secrecy, P-BV3); trackingId ใช้ verify ภายหลัง (US-015)

### SealedBallot (transient — รอ vote-crypto)
- **Purpose**: เก็บตัวเลือกที่ยืนยันแล้วชั่วคราวเพื่อส่งต่อ vote-crypto เข้ารหัส (D3-5); ลบเมื่อ vote-crypto ดึงไปแล้ว
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | ballotSessionId | UUID | yes | unique |
  | payload | Json | yes | sealed selections (จะถูกแทนที่ด้วย client-side ciphertext เมื่อ vote-crypto E2E พร้อม) |
  | createdAt | DateTime | yes | default now |
- **Indexes**: unique(ballotSessionId), index(createdAt)
- **Business rules**: เป็น staging เท่านั้น — vote-crypto consume แล้วลบ; ไม่ใช่ที่จัดเก็บถาวรของ vote content

## Redis Key Schemas (ephemeral draft)
| Key pattern | Value | TTL | Purpose |
|-------------|-------|-----|---------|
| `bv:draft:{ballotSessionId}` | JSON draft selections | ~15 นาที | ตัวเลือกชั่วคราวก่อนยืนยัน (D3-2) |

## Referenced Entities (shared kernel — ไม่สร้างใหม่)
- **Voter** — voterId (จาก session JWT subject → voter resolution)
- **District** — districtCode + seatCount (กติกาจำนวนที่เลือก สก.)
- **AuditEntry** — บันทึก BallotConfirmed/ReceiptIssued (ไม่มีเนื้อหาบัตร)
- **OutboxEvent** — publish `voting.ballot.confirmed`, `voting.receipt.issued`

## ER Diagram
```
Voter (1) ──< (N) BallotSession ──(1:1)── VotingReceipt
BallotSession (1) ──(0..1)── SealedBallot (transient)
District (1) ──< (N) BallotSession (districtCode)
```

## Access Patterns
| Query | Frequency | Index |
|-------|-----------|-------|
| upsert/insert BallotSession (voterId, electionId) | สูง (วันเลือกตั้ง) | unique(voterId, electionId) |
| อ่าน/เขียน draft | สูง | Redis key |
| อ่าน receipt ด้วย trackingId | กลาง | unique(trackingId) |
| vote-crypto ดึง SealedBallot | กลาง (เมื่อ build) | unique(ballotSessionId) |

## Migration Strategy
- Prisma Migrate: เพิ่ม `BallotSession`, `VotingReceipt`, `SealedBallot` + enum BallotSessionStatus
- unique(voterId, electionId) เสริมการกันลงคะแนนซ้ำ (ร่วมกับ voter-registration VoteCastStatus)
