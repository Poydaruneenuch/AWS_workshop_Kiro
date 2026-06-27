# Design Document: election-admin

## Summary
- **Architecture**: NestJS module + Clean Architecture (reuse foundation conventions)
- **Stack**: TS/NestJS + PostgreSQL/Prisma (3 ตารางใหม่) + Redis (monitor metrics) + SSE (real-time) + foundation EventBus/outbox/AuditWriter/RBAC
- **Components**: 4 — Domain (Election, PollSchedule, PollWindowPolicy), Application (6 use cases + ElectionConfigQueryPort), Infrastructure (Prisma repo, scheduler, Redis metrics), Interface (ElectionAdminController + MonitorController SSE)
- **Entities**: Election, Candidate, PollSchedule (อ้าง District จาก foundation)
- **Endpoints**: 7 REST (RBAC EC_ADMIN) + 1 SSE stream
- **Integrations**: ภายใน — publish admin.poll.* events (outbox); provide ElectionConfigQueryPort (sync) ให้ ballot-voting/counting
- **Testing**: PBT P-EA1 (poll-window enforcement), P-EA2 (schedule extension monotonicity) — NFR สืบทอด foundation
- **Key Decisions**: on-request time check + scheduler trigger; SSE สำหรับ monitor; emergency = ปรับ PollSchedule state + events

## Architecture
```
[EC_ADMIN] ─REST /api/v1/admin/*─▶ [ElectionAdminController] ─▶ use cases ─▶ Prisma(Election/Candidate/PollSchedule)
                                                              ├▶ PollSchedulerPort (เปิด/ปิดตามเวลา)
                                                              └▶ EventBus(outbox): admin.poll.opened/closed/paused/extended
[EC_ADMIN] ─SSE /admin/monitor/stream─▶ [MonitorController] ◀─ RedisMetricsAggregator ◀─(subscribe) crypto.vote.submitted, security events
[ballot-voting / counting-results] ─(in-process)─▶ ElectionConfigQueryPort.getPollStatus(now) ─▶ PollWindowPolicy
```

### Key Design Decisions
1. **On-request time check (authoritative) + scheduler trigger** — กันลงคะแนนนอกเวลาแม้ job พลาด (D3-1)
2. **PollWindowPolicy + extend เป็น pure domain** — property-test ได้ (P-EA1/P-EA2)
3. **SSE สำหรับ monitor** — ทางเดียว server→client เพียงพอ เบากว่า WebSocket (D3-3)
4. **Metrics aggregate ใน Redis จาก domain events** — ไม่ query DB หนักระหว่าง peak (D3-4)
5. **Emergency = state transition + event** — units ที่บังคับเวลาเห็น PAUSED/extended ทันที (D3-5)

## Traceability
| Requirement | Component(s) | API | Design File | Status |
|---|---|---|---|---|
| US-019 (จัดการ election event/เขต/ผู้สมัคร) | Election aggregate, CreateElectionEvent, PrismaElectionRepository | POST /admin/elections, /candidates, PUT /schedule | components.md, data-model.md | ✅ Covered |
| US-020 (เปิด-ปิดหีบตามเวลา) | PollSchedule, PollWindowPolicy, OpenPoll/ClosePoll, NestSchedulerAdapter | POST /open, /close | components.md, correctness.md (P-EA1) | ✅ Covered |
| US-021 (monitor + emergency) | GetMonitorSnapshot, RedisMetricsAggregator, TriggerEmergencyControl, MonitorController(SSE) | /monitor/snapshot, /monitor/stream, /emergency | components.md, api-spec.md, correctness.md (P-EA2) | ✅ Covered |

### Coverage Summary
- Requirements covered: 3/3 (US-019, US-020, US-021)
- Gaps: ไม่มี · Components without requirement: ไม่มี

## Open Questions & Risks
| # | Risk | Impact | Status |
|---|------|--------|--------|
| 1 | Scheduler ใน modular monolith หลาย instance อาจยิง open/close ซ้ำ → ต้อง idempotent (event id) หรือ leader lock (Redis) | Medium | Mitigated by idempotent events + Redis lock |
| 2 | SSE จำนวนผู้สังเกตการณ์/เจ้าหน้าที่พร้อมกัน — จำกัด connection ต่อ instance | Low | Monitor ใช้เฉพาะ EC_ADMIN (จำนวนน้อย) |

## Detailed Specifications
- [Components](design/components.md)
- [Data Model](design/data-model.md)
- [API Specification](design/api-spec.md)
- [Correctness Properties](design/correctness.md)

> NFR, testing architecture, repo structure, conventions: สืบทอดจาก foundation

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md (FR-07) | Requirements | US-019, US-020, US-021 |
| units/foundation/design/* | Shared conventions | ทุกส่วน |
