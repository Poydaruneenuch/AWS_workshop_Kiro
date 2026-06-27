# API Specification — Unit: election-admin

## Overview
- **Style**: REST (foundation envelope/error) + **SSE** สำหรับ monitor stream
- **Base**: `/api/v1/admin`
- **Auth**: ทุก endpoint ต้อง JWT + RBAC **EC_ADMIN** (foundation RolesGuard) ยกเว้นที่ระบุ

## Endpoints (RBAC: EC_ADMIN)

### POST /api/v1/admin/elections
- สร้าง election event — body `{ name }` → `{ data: { electionId, status:"DRAFT" } }`

### POST /api/v1/admin/elections/{id}/candidates
- เพิ่มผู้สมัคร — body `{ ballotType, districtCode?, number, name, party?, photoUrl? }`
- **Errors**: 400 VALIDATION_ERROR (COUNCIL ต้องมี districtCode; GOVERNOR ห้ามมี), 409 CONFLICT (เลขซ้ำในเขต/ประเภท)

### PUT /api/v1/admin/elections/{id}/schedule
- ตั้งเวลาเปิด-ปิดหีบ — body `{ openAt, closeAt }` → `{ data: { scheduleId, state:"SCHEDULED" } }`
- **Errors**: 400 (openAt ≥ closeAt)

### POST /api/v1/admin/elections/{id}/open  /  /close
- เปิด/ปิดหีบด้วยตนเอง (นอกเหนือ scheduler) → publish `admin.poll.opened`/`admin.poll.closed`

### POST /api/v1/admin/elections/{id}/emergency
- body `{ action: "PAUSE" | "RESUME" | "EXTEND", newCloseAt? }`
- EXTEND → `newCloseAt` ต้อง > closeAt เดิม (มิฉะนั้น 409 CONFLICT) → publish `admin.poll.extended`
- PAUSE/RESUME → publish `admin.poll.paused`/`admin.poll.opened`

### GET /api/v1/admin/monitor/snapshot
- snapshot ปัจจุบัน — `{ data: { turnout, byDistrict, systemHealth, securityEvents } }`

### GET /api/v1/admin/monitor/stream  (SSE)
- **Content-Type**: `text/event-stream` (ไม่ผ่าน envelope interceptor)
- push event `monitor` เป็นช่วง/เมื่อมีอัปเดต: `{ turnout, byDistrict, systemHealth, securityEvents }`
- ปิด stream เมื่อ client ตัดการเชื่อมต่อ

## Internal Sync Port (ไม่ใช่ HTTP)
`ElectionConfigQueryPort` (in-process) — `getCandidates(districtCode)`, `getPollStatus(electionId, now) → { state, isVotingOpen }` — ใช้โดย ballot-voting และ counting-results

## Error Mapping
ใช้ตาม foundation (400/401/403/404/409/503). ไม่มี code ใหม่เฉพาะ unit นี้
