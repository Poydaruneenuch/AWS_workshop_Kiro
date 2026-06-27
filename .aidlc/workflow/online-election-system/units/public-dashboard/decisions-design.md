# D3 Design Decisions — Unit: public-dashboard

## Context Summary
- **Unit**: public-dashboard — แดชบอร์ดผลคะแนนสาธารณะ (อ่านอย่างเดียว ไม่ต้อง login)
- **Stories**: US-022 (ผล real-time + turnout สาธารณะ — Medium, MVP), US-023 (แผนที่ กทม./เปรียบเทียบครั้งก่อน — Low, Phase 2), US-024 (export CSV/JSON — Low, Phase 2)
- **Depends on**: foundation, counting-results
- **Upstream contracts (มีอยู่แล้ว)**:
  - domain event `counting.results.published` `{ electionId, publishedAt }` (consumer = public-dashboard)
  - counting-results provided `ResultsQueryPort.getPublishedResults(electionId)` → `PublishedResultsView` (governor + 50 districts + turnout + noVote + verification.merkleRoot; identity-free)
  - election-admin มี monitor metrics (turnout) ผ่าน SSE + Redis counters (อาจใช้เป็นแหล่ง turnout สด)
- **Settled by foundation (ไม่ถาม):** stack (NestJS + Next.js 14 + Postgres/Prisma + Redis), Clean Architecture 4 ชั้น, REST + envelope `{data,meta}`, error filter, inter-unit comms (sync port + domain events ผ่าน EventBus/outbox, at-least-once → idempotent), shared-types, testing tools (Vitest/Testcontainers/Playwright/fast-check), config/secrets, observability

> ⚠️ คำถามด้านล่างเป็นเฉพาะของ unit นี้เท่านั้น (decision ที่ foundation ตัดสินไปแล้วถูกข้าม)

---

## Decision Questions

### D3-1: ขอบเขต MVP ของ unit นี้
**Question**: จะ implement story ใดบ้างในรอบนี้?
- 1) เฉพาะ US-022 (ผล real-time สาธารณะ + turnout) — โฟกัส MVP, US-023/024 เลื่อน Phase 2 **(Recommended)**
- 2) US-022 + US-024 (เพิ่ม export CSV/JSON ที่ PDPA-safe)
- 3) ทั้ง US-022 + US-023 + US-024 (รวมแผนที่/เปรียบเทียบ — งานใหญ่, ต้องมีข้อมูลครั้งก่อน)
- 4) Other: _______

**Answer**: 1 (เฉพาะ US-022; US-023/US-024 เลื่อน Phase 2 — ออกแบบเผื่อขยายแต่ยังไม่ implement)

---

### D3-2: ขอบเขตของ unit (Backend API เท่านั้น vs รวม Frontend page)
**Question**: unit นี้ส่งมอบอะไร?
- 1) Backend public read API (`apps/api`) เท่านั้น — หน้าเว็บ (`apps/web`) ทำภายหลัง
- 2) Backend API + หน้าเว็บ Next.js public (`apps/web`) แบบ SSR, WCAG 2.1 AA **(Recommended)**
- 3) Frontend เท่านั้น (เรียก ResultsQueryPort ผ่าน API ที่มีอยู่) — ไม่แนะนำ เพราะยังไม่มี public endpoint
- 4) Other: _______

**Answer**: 2 (Backend API + หน้าเว็บ Next.js public SSR, WCAG 2.1 AA)

---

### D3-3: แหล่งข้อมูลผล + วิธีอัปเดต read model
**Question**: dashboard ได้ข้อมูลผลคะแนนมาอย่างไร?
- 1) Subscribe `counting.results.published` (idempotent) → ดึงผ่าน `ResultsQueryPort.getPublishedResults` → เก็บ projection (read model) ใน Redis/Postgres → serve จาก projection **(Recommended)**
- 2) เรียก `ResultsQueryPort` ตรง ๆ ทุก request (ไม่มี read model) — ง่ายแต่โหลดหนักวันเลือกตั้ง
- 3) Subscribe event แล้ว cache ใน Redis อย่างเดียว (ไม่มี durable projection)
- 4) Other: _______

**Answer**: 1 (subscribe `counting.results.published` idempotent → pull via ResultsQueryPort → durable projection + Redis)

---

### D3-4: แหล่ง turnout สด (US-022.2)
**Question**: ตัวเลข turnout/สถิติบน dashboard มาจากไหน (ผลคะแนนเผยแพร่หลังปิดหีบ แต่ turnout อยากเห็นระหว่างวัน)?
- 1) ใช้ turnout จาก `PublishedResultsView` (เห็นหลังประกาศผลเท่านั้น) — เรียบง่าย, สอดคล้องขอบเขต MVP **(Recommended)**
- 2) ดึง turnout สดระหว่างวันจาก election-admin monitor metrics (Redis counters) ผ่าน sync port ใหม่
- 3) Subscribe event `crypto.vote.submitted` เพื่อนับ turnout สดเอง (อาจซ้ำซ้อนกับ election-admin)
- 4) Other: _______

**Answer**: 1 (turnout จาก PublishedResultsView — แสดงหลังประกาศผล, ขอบเขต MVP)

---

### D3-5: การส่งข้อมูล real-time ไปยัง client
**Question**: client (เว็บ/สื่อ) รับผล real-time อย่างไร?
- 1) Server-Sent Events (SSE) — push เมื่อมีผลใหม่ (ตามแนวทางที่ election-admin monitor ใช้แล้ว) **(Recommended)**
- 2) Short-polling endpoint (client เรียกซ้ำทุก N วินาที) — เรียบง่าย, cache ได้ดี, แต่ latency สูงกว่า
- 3) WebSocket (two-way) — เกินความจำเป็นสำหรับ read-only broadcast
- 4) Other: _______

**Answer**: 1 (Server-Sent Events — ตามแนวทาง election-admin monitor)

---

### D3-6: กลยุทธ์รับโหลดสาธารณะ (read scalability วันเลือกตั้ง)
**Question**: รับมือทราฟฟิกสาธารณะจำนวนมากบน read endpoint อย่างไร?
- 1) Redis cache (cache-aside) + invalidate/refresh เมื่อ `counting.results.published` + HTTP cache headers (Cache-Control) ให้ CDN/edge cache ได้ **(Recommended)**
- 2) Redis cache อย่างเดียว (ไม่ตั้ง cache headers)
- 3) ไม่ cache (พึ่ง read replica อย่างเดียว) — เสี่ยงวันเลือกตั้ง
- 4) Other: _______

**Answer**: 1 (Redis cache-aside + invalidate on publish + Cache-Control headers สำหรับ CDN/edge)

---

### D3-7: รูปแบบ projection / endpoint สาธารณะ
**Question**: โครงสร้าง public endpoint เป็นอย่างไร?
- 1) `GET /api/v1/dashboard/{electionId}/results` (สรุปผู้ว่าฯ + 50 เขต + turnout/noVote + verification ref) + `GET .../stream` (SSE) **(Recommended)**
- 2) endpoint เดียวรวมทุกอย่าง + polling
- 3) แยก endpoint ย่อยจำนวนมาก (governor, ต่อเขต, turnout แยกกัน)
- 4) Other: _______

**Answer**: 1 (`GET /api/v1/dashboard/{electionId}/results` + `GET .../stream` SSE)

---

### D3-8: ความสอดคล้องของข้อมูล (consistency model)
**Question**: dashboard การันตีความสอดคล้องระดับใดกับ counting-results?
- 1) Eventually consistent — projection อัปเดตจาก event/cache, ระบุ `lastUpdatedAt`/`publishedAt` ชัดเจน; ผลที่ยังไม่ publish = ยังไม่แสดง (fail-closed) **(Recommended)**
- 2) Strong/read-through ทุกครั้งจาก ResultsQueryPort (สอดคล้องเป๊ะ แต่โหลดสูง)
- 3) Other: _______

**Answer**: 1 (eventually consistent + ระบุ publishedAt/lastUpdatedAt; ยังไม่ publish = ยังไม่แสดง, fail-closed)

---

### D3-9: Privacy / PDPA + ballot secrecy ของข้อมูลสาธารณะ (และ export ถ้าเลือก D3-1 opt 2/3)
**Question**: คุมการเปิดเผยข้อมูลสาธารณะอย่างไร?
- 1) เปิดเผยเฉพาะผลรวม/สถิติ identity-free (ไม่มี PII, ไม่มีเนื้อหาบัตร, ไม่มี voteToken) + เผย verification refs (merkleRoot) เท่านั้น; export (ถ้ามี) ผ่าน whitelist field เดียวกัน **(Recommended)**
- 2) เปิดเผยตาม PublishedResultsView ทั้งก้อนโดยไม่กรองเพิ่ม
- 3) Other: _______

**Answer**: 1 (identity-free aggregate/สถิติ + verification refs เท่านั้น ผ่าน whitelist; ไม่มี PII/เนื้อหาบัตร/voteToken)

---

### D3-10: Correctness & Property-Based Testing (บังคับ)
**Question**: ใช้ property-based testing (fast-check) กับ pure logic ของ unit นี้หรือไม่ และคุณสมบัติใด?
- 1) ใช้ — properties: (P-PD1) projection จาก event/ResultsQueryPort ตรงกับ source (ผลรวม/เขต/turnout); (P-PD2) public payload/export ไม่มี PII/เนื้อหาบัตร/identity (secrecy); (P-PD3) idempotency ของ event consumer (apply ซ้ำได้ผลเดิม) **(Recommended)**
- 2) ใช้ เฉพาะ P-PD2 (secrecy) อย่างเดียว
- 3) ไม่ใช้ PBT — unit/integration test ปกติพอ
- 4) Other: _______

**Answer**: 1 (PBT: P-PD1 projection fidelity, P-PD2 public-payload secrecy, P-PD3 consumer idempotency)

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
- D3-1 MVP Scope: US-022 only (real-time public results + turnout); US-023 map/compare + US-024 export deferred to Phase 2 (design for extensibility, do not implement)
- D3-2 Unit Deliverable: Backend public read API (apps/api) + Next.js public SSR page (apps/web), WCAG 2.1 AA
- D3-3 Results Source / Read Model: subscribe counting.results.published (idempotent) → pull ResultsQueryPort.getPublishedResults → durable projection (Postgres) + Redis cache; serve from projection
- D3-4 Turnout Source: turnout from PublishedResultsView (post-publish; MVP scope — no live mid-day turnout feed)
- D3-5 Real-time Transport: Server-Sent Events (SSE), mirroring election-admin monitor
- D3-6 Read Scalability: Redis cache-aside + invalidate on publish + HTTP Cache-Control headers (CDN/edge cacheable)
- D3-7 Public Endpoint Shape: GET /api/v1/dashboard/{electionId}/results + GET /api/v1/dashboard/{electionId}/stream (SSE)
- D3-8 Consistency Model: eventually consistent; expose lastUpdatedAt/publishedAt; unpublished → not shown (fail-closed)
- D3-9 Privacy/PDPA: identity-free aggregates + verification refs only via whitelist; no PII / ballot content / voteToken
- D3-10 Correctness/PBT: yes — P-PD1 projection fidelity, P-PD2 public-payload secrecy, P-PD3 consumer idempotency

---

## Validation Notes
- ✅ ไม่พบ conflict — ตัวเลือกสอดคล้องกับ foundation (SSE มีใช้แล้วใน election-admin monitor; Redis/projection ตามแนว read-heavy; identity-free สอดคล้อง PDPA/ballot secrecy)
- ℹ️ หมายเหตุขอบเขต: US-022.2 (turnout "ระหว่างนับ") ตีความแบบ MVP = แสดง turnout จากผลที่ประกาศแล้ว (D3-4 opt1). live mid-day turnout (จาก election-admin metrics) เป็น enhancement เลื่อนไป Phase 2 พร้อม US-023/US-024 — บันทึกเป็น known scope decision

---

**Instructions**: (filled with recommendations)
