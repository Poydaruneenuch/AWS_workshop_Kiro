# Data Model — Unit: foundation

## Overview
- **Database**: PostgreSQL (relational)
- **ORM/Client**: Prisma 5.x
- **Scope ของ foundation**: shared kernel entities + cross-cutting tables (RBAC, audit). Entity เชิง domain ของแต่ละ unit จะถูกออกแบบในเฟส design ของ unit นั้น โดยอ้างอิง shared kernel นี้

> หมายเหตุ Clean Architecture: ตารางด้านล่างเป็น persistence model (ชั้น infrastructure). domain entities/value objects เป็นคนละ type — แปลงผ่าน mapper ใน repository adapter

## Entities (Shared Kernel & Cross-Cutting)

### Voter (reference identity)
- **Purpose**: ตัวแทนผู้มีสิทธิ์ที่ระบบรู้จัก โดยอ้างถึงทะเบียนราษฎร์ — เก็บเฉพาะ reference + สถานะ ไม่เก็บข้อมูลส่วนบุคคลเกินจำเป็น (PDPA)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | nationalIdHash | String | yes | unique, hashed (ไม่เก็บเลขบัตรตรง ๆ) |
  | districtCode | String | yes | FK → District.code |
  | createdAt | DateTime | yes | default now |
- **Relationships**: belongs to District
- **Indexes**: unique(nationalIdHash), index(districtCode)
- **Business rules**: nationalIdHash ใช้ salted hash; ไม่ผูกกับ vote content (unlinkability ระดับระบบ)

### District (เขตเลือกตั้ง)
- **Purpose**: 50 เขตของ กทม.
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | code | String | yes | PK (เช่น "BKK-01") |
  | name | String | yes | |
  | seatCount | Int | yes | จำนวน สก. ที่เลือกได้ (1-3) |
- **Indexes**: PK(code)
- **Business rules**: seatCount ระหว่าง 1–3

### Role / UserAccount (RBAC)
- **Purpose**: บัญชีผู้ใช้ฝั่งเจ้าหน้าที่/ผู้สังเกตการณ์ และการกำหนดบทบาท (ผู้ลงคะแนนใช้ session จาก Digital ID ไม่ใช่ UserAccount)
- **UserAccount Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | subject | String | yes | unique (OIDC subject) |
  | role | Enum(Role) | yes | EC_ADMIN, OBSERVER |
  | status | Enum | yes | ACTIVE, DISABLED |
  | createdAt | DateTime | yes | default now |
- **Role enum**: `VOTER`, `EC_ADMIN`, `OBSERVER`, `PUBLIC`
- **Indexes**: unique(subject), index(role)

### AuditEntry (append-only)
- **Purpose**: บันทึก audit ทุกขั้นตอนสำคัญ (foundation provides table + writer; ต่อยอดเป็น bulletin board/observer access ภายหลัง — ดู FA-06 deferred)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | BigInt | yes | PK, autoincrement |
  | occurredAt | DateTime | yes | default now |
  | actorType | Enum | yes | VOTER, EC_ADMIN, OBSERVER, SYSTEM |
  | action | String | yes | เช่น "VoteCastRecorded" |
  | entityRef | String | no | reference (ไม่เปิดเผย vote content) |
  | prevHash | String | yes | hash ของ entry ก่อนหน้า (tamper-evident chain) |
  | entryHash | String | yes | hash ของ entry นี้ |
  | metadata | Json | no | ข้อมูลเพิ่มเติมที่ไม่ละเมิด unlinkability |
- **Indexes**: index(occurredAt), index(action)
- **Business rules**: append-only (no UPDATE/DELETE — enforce ด้วย DB trigger/permission); `entryHash = hash(prevHash + payload)` เพื่อ integrity chain

### OutboxEvent (domain event reliability)
- **Purpose**: transactional outbox สำหรับ publish domain events อย่างเชื่อถือได้ (atomic กับ business write)
- **Fields**: id (UUID, PK), eventName (String), payload (Json), createdAt (DateTime), publishedAt (DateTime?, nullable)
- **Indexes**: index(publishedAt) — สำหรับ dispatcher poll รายการที่ยังไม่ส่ง

## ER Diagram
```
District (1) ──< (N) Voter
Role ──(enum)── UserAccount
AuditEntry (chain ผ่าน prevHash/entryHash)
OutboxEvent (standalone, polled by dispatcher)
```

## Access Patterns
| Query | Frequency | Index Used |
|-------|-----------|------------|
| ค้นหา Voter ด้วย nationalIdHash | สูง (วันเลือกตั้ง) | unique(nationalIdHash) |
| ดึง District + seatCount | สูง | PK(code) |
| ตรวจ role ของ UserAccount | กลาง | unique(subject) |
| อ่าน AuditEntry ตามช่วงเวลา/action | กลาง (ผู้สังเกตการณ์) | index(occurredAt), index(action) |
| poll OutboxEvent ที่ publishedAt is null | สูง (background) | index(publishedAt) |

## Migration Strategy
- Prisma Migrate; แต่ละ unit เพิ่ม model ของตนใน `schema.prisma` (หรือ split schema) แล้ว `prisma migrate`
- Append-only constraint ของ AuditEntry บังคับด้วย DB role/permission + trigger ป้องกัน UPDATE/DELETE
