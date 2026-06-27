# Design Decisions (D3) — Unit: election-admin

## Context Summary
- **Unit**: election-admin — สร้าง/จัดการ election event, เขต, ผู้สมัคร, กำหนดเวลาเปิด-ปิดหีบ, monitor real-time + emergency controls (US-019, US-020, US-021)
- **Inherited from foundation** (ไม่ถามซ้ำ): TS/NestJS, Clean Architecture, PostgreSQL/Prisma + UnitOfWork, REST+OpenAPI envelope, RBAC (EC_ADMIN), Redis cache, EventBus + transactional outbox, AuditWriter (append-only), JWT/auth, testing stack
- **Events ที่ unit อื่นรอ**: `admin.poll.closed` (→ counting-results), `admin.poll.opened`; config events
- **คำถามด้านล่างเฉพาะการตัดสินใจของ unit นี้**

---

## Decision Questions

### D3-1: กลไกบังคับเวลาเปิด-ปิดหีบ (US-020)
**Question**: บังคับช่วงเวลาเปิดหีบอย่างไร?
- 1) On-request time check (ทุก vote ตรวจกับ PollSchedule) + scheduled job ยิง event เปิด/ปิด ณ เวลาที่กำหนด **(Recommended)**
- 2) เฉพาะ on-request time check (ไม่มี scheduler)
- 3) เฉพาะ scheduled job เปลี่ยน state
- 4) Other: _______

**Answer**: 

---

### D3-2: ที่จัดเก็บข้อมูล election (Prisma entities ใหม่)
**Question**: โครงสร้างข้อมูล election/candidate/schedule?
- 1) ตาราง Prisma ใหม่: Election, Candidate, PollSchedule (อ้าง District จาก foundation shared kernel) **(Recommended)**
- 2) เก็บรวมใน JSON column เดียว
- 3) Other: _______

**Answer**: 

---

### D3-3: Transport ของ real-time monitoring (US-021)
**Question**: ส่งข้อมูล monitor (turnout/health/security) แบบ real-time ให้เจ้าหน้าที่อย่างไร?
- 1) Server-Sent Events (SSE) — ทางเดียว server→client เพียงพอสำหรับ dashboard, เบากว่า WebSocket **(Recommended)**
- 2) WebSocket (สองทาง)
- 3) Polling (client ดึงเป็นช่วง)
- 4) Other: _______

**Answer**: 

---

### D3-4: แหล่งข้อมูล metrics ของ monitor
**Question**: turnout/health/security metrics มาจากไหน?
- 1) Subscribe domain events (vote submitted, security events) → aggregate ใน Redis แล้ว push ผ่าน SSE **(Recommended)**
- 2) Query ตรงจาก DB เป็นช่วง
- 3) ใช้ external observability (CloudWatch) เป็นหลัก
- 4) Other: _______

**Answer**: 

---

### D3-5: Emergency controls (US-021)
**Question**: หยุดชั่วคราว/ขยายเวลา ทำงานอย่างไร?
- 1) ปรับ PollSchedule state (PAUSED/extended endTime) + ยิง event `admin.poll.paused`/`admin.poll.extended` → ทุก unit ที่บังคับเวลาเช็คสถานะนี้ **(Recommended)**
- 2) Feature flag ภายนอก
- 3) Other: _______

**Answer**: 

---

### D3-6: Correctness & Property-Based Testing (MANDATORY)
**Question**: invariant ใดของ election-admin ที่ควรพิสูจน์ด้วย PBT?
- 1) Poll-window enforcement (vote ได้ก็ต่อเมื่ออยู่ในช่วง [open, close] และไม่ PAUSED) + schedule monotonicity (ขยายเวลาเลื่อน close ไปข้างหน้าเท่านั้น) **(Recommended)**
- 2) เฉพาะ poll-window enforcement
- 3) ไม่ทำ PBT สำหรับ unit นี้
- 4) Other: _______

**Answer**: 

---

## Decisions Summary
- D3-1 Poll Enforcement: On-request time check + scheduled job ยิง event เปิด/ปิด
- D3-2 Election Storage: Prisma ใหม่ — Election, Candidate, PollSchedule (อ้าง District จาก foundation)
- D3-3 Monitor Transport: Server-Sent Events (SSE)
- D3-4 Metrics Source: Subscribe domain events → aggregate ใน Redis → push SSE
- D3-5 Emergency Controls: ปรับ PollSchedule state (PAUSED/extended) + ยิง event
- D3-6 PBT Properties: Poll-window enforcement + schedule monotonicity

---

## Validation Notes
- ✅ สอดคล้องกับ foundation (Prisma/UoW, EventBus/outbox, Redis, RBAC, audit reuse)
- ✅ `admin.poll.opened/closed/paused/extended` events ใช้ naming + outbox ของ foundation; counting-results subscribe `admin.poll.closed`
- ℹ️ unit อื่นที่บังคับเวลา (ballot-voting) จะ query สถานะ PollSchedule ผ่าน sync port (ElectionConfigQueryPort ตาม units.md)

---

**Instructions**: กรอกคำตอบแล้วตอบ "done" หรือ "use recommendations"
