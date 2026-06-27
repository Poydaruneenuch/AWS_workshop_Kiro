# Data Model — Unit: election-admin

## Overview
- **Database**: PostgreSQL (Prisma) — เพิ่มตารางถาวร 3 ตาราง อ้าง District จาก foundation shared kernel
- **ORM**: Prisma 5 + UnitOfWork (foundation)
- Real-time metrics aggregate เก็บใน Redis (ephemeral) ไม่ใช่ตารางถาวร

## Entities

### Election
| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| id | UUID | yes | PK |
| name | String | yes | เช่น "เลือกตั้งผู้ว่าฯ กทม. 2569" |
| status | Enum | yes | DRAFT, CONFIGURED, ACTIVE, CLOSED |
| createdAt | DateTime | yes | default now |
- **Relationships**: has many Candidate, has one PollSchedule
- **Business rules**: ต้องมีผู้สมัครผู้ว่าฯ ≥ 1 และครบทุกเขตก่อนเปลี่ยนเป็น CONFIGURED

### Candidate
| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| id | UUID | yes | PK |
| electionId | UUID | yes | FK → Election.id |
| ballotType | Enum | yes | GOVERNOR (ผู้ว่าฯ), COUNCIL (สก.) |
| districtCode | String? | conditional | FK → District.code (required เมื่อ COUNCIL) |
| number | Int | yes | หมายเลขผู้สมัคร |
| name | String | yes | |
| party | String? | no | สังกัดพรรค |
| photoUrl | String? | no | |
- **Indexes**: index(electionId, ballotType, districtCode), unique(electionId, ballotType, districtCode, number)
- **Business rules**: GOVERNOR → districtCode = null (เลือกทั้ง กทม.); COUNCIL → ต้องมี districtCode

### PollSchedule
| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| id | UUID | yes | PK |
| electionId | UUID | yes | unique FK → Election.id |
| openAt | DateTime | yes | เวลาเปิดหีบ |
| closeAt | DateTime | yes | เวลาปิดหีบ (extend ได้ไปข้างหน้าเท่านั้น) |
| state | Enum | yes | SCHEDULED, OPEN, PAUSED, CLOSED |
| pausedAt | DateTime? | no | เมื่อ PAUSED |
- **Business rules**: openAt < closeAt; extend → closeAt ใหม่ > closeAt เดิม (monotonic, P-EA2); voting open ก็ต่อเมื่อ state=OPEN และ now ∈ [openAt, closeAt] (P-EA1)

## ER Diagram
```
District (foundation) ──< (N) Candidate (COUNCIL)
Election (1) ──< (N) Candidate
Election (1) ──1── PollSchedule
```

## Redis (ephemeral monitor metrics)
| Key | Value | Purpose |
|-----|-------|---------|
| `monitor:turnout:{electionId}` | counter | จำนวนผู้ใช้สิทธิ์ (จาก crypto.vote.submitted) |
| `monitor:turnout:{electionId}:{districtCode}` | counter | turnout รายเขต |
| `monitor:security:{electionId}` | list/counter | security events ล่าสุด |

## Migration Strategy
- Prisma migration เพิ่ม Election, Candidate, PollSchedule + enums; อ้าง District ที่มีอยู่
- ทุกการเปลี่ยนค่า config/schedule → audit (foundation append-only)
