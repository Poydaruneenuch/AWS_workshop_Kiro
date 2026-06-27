# Data Model — Unit: counting-results

## Overview
- **Database**: PostgreSQL (Prisma 5.x) — สืบทอดจาก foundation
- **Scope**: ผลการนับ + key-share submissions + threshold key material. **ไม่ผูกกับ identity ของผู้ลงคะแนน** (อ่าน encrypted votes ผ่าน vote-crypto reader ที่ identity-free อยู่แล้ว)
- **Crypto**: threshold ElGamal (Shamir k-of-n) ต่อยอดจาก exponential ElGamal ของ vote-crypto

## Entities (new — counting-results)

### TallySession
- **Purpose**: รอบการนับของหนึ่ง election (US-013)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | unique |
  | state | Enum | yes | `READY`, `COLLECTING_SHARES`, `DECRYPTED`, `PUBLISHED` |
  | threshold | Int | yes | k (จำนวน share ขั้นต่ำ) |
  | trusteeCount | Int | yes | n |
  | merkleRoot | String | no | snapshot ของ encrypted-vote log ณ ตอนนับ (จาก vote-crypto) |
  | createdAt / decryptedAt / publishedAt | DateTime | mixed | lifecycle timestamps |
- **Indexes**: unique(electionId), index(state)
- **Business rules**: state monotonic; เข้าสู่ DECRYPTED ได้ต่อเมื่อ poll ปิด + partials ≥ threshold

### KeyShareSubmission
- **Purpose**: partial decryption + DLEQ proof จาก trustee (US-013)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | |
  | trusteeId | String | yes | |
  | partialPayload | Json | yes | partial decryptions (ต่อ aggregated ciphertext) + DLEQ proof |
  | submittedAt | DateTime | yes | default now |
- **Indexes**: unique(electionId, trusteeId) (กันส่งซ้ำต่อ trustee), index(electionId)
- **Business rules**: DLEQ ต้อง verify ก่อนบันทึก; idempotent ต่อ (electionId, trusteeId)

### TallyResult
- **Purpose**: ผลรวมที่ถอดรหัสแล้ว (US-014) — append-only หลัง publish
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | unique |
  | governorCounts | Json | yes | per-candidate totals (ผู้ว่าฯ รวม กทม.) |
  | turnout | Int | yes | จำนวนผู้ใช้สิทธิ์ |
  | noVoteGovernor | Int | yes | บัตรไม่ประสงค์ลงคะแนน (ผู้ว่าฯ) |
  | transcript | Json | yes | universal-verify: DLEQ proofs + merkleRoot + tally proof |
  | publishedAt | DateTime | yes | |
- **Indexes**: unique(electionId)
- **Business rules**: append-only หลัง publish (DB trigger ห้าม UPDATE/DELETE — reuse foundation pattern)

### DistrictResult
- **Purpose**: ผล สก. แยก 50 เขต (US-014)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | |
  | districtCode | String | yes | (50 เขต) |
  | councilCounts | Json | yes | per-candidate totals (สก. เขตนั้น) |
  | noVoteCouncil | Int | yes | |
- **Indexes**: unique(electionId, districtCode), index(electionId)

### ElectionThresholdKey (key lifecycle — interim trusted-dealer)
- **Purpose**: public key + metadata ของ threshold key (D3-3). **ไม่เก็บ sk รวม**; shares ของ trustee เก็บแยก เข้ารหัส at rest (KMS)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | unique |
  | publicKeyHex | String | yes | เผยแพร่ให้ vote-crypto ใช้เข้ารหัส |
  | threshold / trusteeCount | Int | yes | k / n |
  | encryptedShares | Json | yes | per-trustee share **เข้ารหัส at rest (KMS)** — interim trusted-dealer |
  | createdAt | DateTime | yes | |
- **Indexes**: unique(electionId)
- **Business rules**: trusted-dealer interim (server เห็น sk ชั่วขณะ split) — documented risk; ยกระดับ DKG ภายหลัง

## Referenced (ไม่สร้างใหม่)
- vote-crypto `EncryptedVote` (อ่านผ่าน `EncryptedVoteReaderPort` — identity-free), Merkle root/inclusion (US-015)
- election-admin `Election`/`Candidate`/`District` (ผ่าน `ElectionConfigQueryPort`)
- foundation `AuditEntry`, `OutboxEvent`

## ER Diagram
```
TallySession (1)──(1) ElectionThresholdKey        (per electionId)
TallySession (1)──<(N) KeyShareSubmission
TallyResult (1)──<(50) DistrictResult              (per electionId)
  (อ่าน encrypted votes จาก vote-crypto — ไม่มี FK ข้าม unit)
```

## Access Patterns
| Query | Frequency | Index |
|-------|-----------|-------|
| upsert TallySession by electionId | ต่ำ | unique(electionId) |
| insert KeyShareSubmission (idempotent) | ต่ำ (n trustees) | unique(electionId, trusteeId) |
| อ่าน encrypted votes ทั้ง election (tally) | ครั้งเดียว/นับ | (vote-crypto reader) |
| อ่านผล per-position/per-district (public) | สูง (วันประกาศผล) | unique(electionId), unique(electionId, districtCode) |

## Migration Strategy
- Prisma Migrate: เพิ่ม `TallySession`, `KeyShareSubmission`, `TallyResult`, `DistrictResult`, `ElectionThresholdKey` + enums
- Append-only ของ `TallyResult`/`DistrictResult` หลัง publish บังคับด้วย DB trigger (reuse foundation AuditEntry pattern)
