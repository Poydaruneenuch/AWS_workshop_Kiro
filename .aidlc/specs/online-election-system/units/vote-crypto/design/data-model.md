# Data Model — Unit: vote-crypto

## Overview
- **Database**: PostgreSQL (Prisma 5.x) — สืบทอดจาก foundation
- **Scope**: เพิ่ม persistence models ของ encrypted votes + immutable log. **ออกแบบเพื่อ unlinkability**: ไม่มีตารางใดใน unit นี้เก็บ voterId หรือ FK ไปยัง Voter/BallotSession (US-012.1)
- **Crypto (D3-1)**: ciphertext เป็น exponential ElGamal (รองรับ homomorphic tally + threshold decryption ที่ counting-results)

> Clean Architecture: ตารางเป็น persistence model (infrastructure). domain (`EncryptedVote`, `ImmutableLogEntry`) เป็นคนละ type — แปลงผ่าน mapper

## Entities (new — vote-crypto)

### EncryptedVote
- **Purpose**: encrypted ballot หนึ่งใบ จัดเก็บโดยไม่ผูกกับ identity (US-011/US-012)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | voteToken | String | yes | **unique** (opaque, anonymous — locator สำหรับ verify) |
  | electionId | UUID | yes | |
  | districtCode | String | yes | (สำหรับ tally รายเขต — quasi-identifier ที่ยอมรับได้: 50 เขต, anonymity set ใหญ่) |
  | ciphertext | Json | yes | ElGamal ciphertext ต่อบัตร (`{ governor: {c1,c2}, council: [{c1,c2}...] }`) |
  | proof | Json | yes | NIZK Chaum-Pedersen (well-formedness) |
  | submittedAt | DateTime | yes | default now |
- **Indexes**: **unique(voteToken)** (idempotency D3-7), index(electionId, districtCode) (อ่านสำหรับ tally)
- **Business rules**:
  - **ไม่มีคอลัมน์ voterId / FK ไป Voter หรือ BallotSession** (unlinkability — P-VC1)
  - immutable หลัง insert (เขียนคู่กับ ImmutableLogEntry ใน UnitOfWork เดียว)
  - server ไม่เก็บ/ไม่รับ plaintext (ciphertext เท่านั้น — P-VC3)

### ImmutableLogEntry (append-only)
- **Purpose**: ลำดับ tamper-evident ของ encrypted votes (US-011.3) — รากฐาน bulletin board (US-017 deferred) และ inclusion proof (US-015)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | sequence | BigInt | yes | PK, autoincrement (ordering) |
  | voteToken | String | yes | unique (อ้าง EncryptedVote.voteToken) |
  | leafHash | String | yes | `hash(voteToken + ciphertext + proof)` |
  | prevHash | String | yes | entryHash ของ entry ก่อนหน้า |
  | entryHash | String | yes | `hash(prevHash + leafHash)` (tamper-evident chain) |
  | createdAt | DateTime | yes | default now |
- **Indexes**: unique(voteToken), PK(sequence)
- **Business rules**: **append-only** — ห้าม UPDATE/DELETE (บังคับด้วย DB role/permission + trigger เช่นเดียวกับ foundation AuditEntry); chain ตรวจ integrity ได้ (P-VC2)

### LogCheckpoint (published Merkle root)
- **Purpose**: snapshot Merkle root ของ log ณ ช่วงเวลาหนึ่ง — เผยแพร่เพื่อให้ตรวจ inclusion/ความครบถ้วนได้ (US-011.3, รากฐาน bulletin board)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | |
  | upToSequence | BigInt | yes | ครอบคลุม log ถึง sequence นี้ |
  | merkleRoot | String | yes | root เหนือ leafHash ทั้งหมด ≤ upToSequence |
  | publishedAt | DateTime | yes | default now |
- **Indexes**: index(electionId, upToSequence)
- **Business rules**: append-only; merkleRoot คำนวณจาก `packages/crypto` Merkle util

## Redis Key Schemas (cache)
| Key pattern | Value | TTL | Purpose |
|-------------|-------|-----|---------|
| `vc:election-key:{electionId}` | JSON election public key + group params | ~10 นาที | cache public key (ลด round-trip ไป ElectionKeyProviderPort) |

## Referenced Entities (ไม่สร้างใหม่ / ข้าม unit)
- **(ห้ามอ้าง) Voter / BallotSession** — โดยเจตนา: vote-crypto ไม่ผูกกับ identity (US-012)
- **AuditEntry** (foundation) — บันทึก submission/ความพยายามผูก identity (ไม่มีเนื้อหา/identity ของ vote)
- **OutboxEvent** (foundation) — publish `crypto.vote.submitted`

## ER Diagram
```
EncryptedVote (1) ──(1:1)── ImmutableLogEntry        (อ้างผ่าน voteToken; NO link → Voter)
ImmutableLogEntry (chain ผ่าน prevHash/entryHash)
LogCheckpoint (Merkle root เหนือ leafHash ≤ upToSequence)

   ✗ ไม่มีความสัมพันธ์ใด ๆ ไป Voter / BallotSession (unlinkability โดยการออกแบบ)
```

## Access Patterns
| Query | Frequency | Index |
|-------|-----------|-------|
| insert EncryptedVote + ImmutableLogEntry (atomic) | สูงมาก (วันเลือกตั้ง) | unique(voteToken), PK(sequence) |
| ตรวจ idempotency ด้วย voteToken | สูง | unique(voteToken) |
| อ่าน encrypted votes ตาม election/เขต (counting) | กลาง (หลังปิดหีบ) | index(electionId, districtCode) |
| สร้าง Merkle inclusion proof / read log เรียงลำดับ | กลาง | PK(sequence) |
| อ่าน latest LogCheckpoint | ต่ำ | index(electionId, upToSequence) |

## Migration Strategy
- Prisma Migrate: เพิ่ม `EncryptedVote`, `ImmutableLogEntry`, `LogCheckpoint`
- Append-only ของ `ImmutableLogEntry` (+ `LogCheckpoint`) บังคับด้วย DB role/permission + trigger ป้องกัน UPDATE/DELETE (reuse แนวทาง foundation AuditEntry)
- ตรวจสอบ schema review: ยืนยันว่า `EncryptedVote` **ไม่มี** คอลัมน์/FK ที่ผูกกับ identity (gate ใน code review)
