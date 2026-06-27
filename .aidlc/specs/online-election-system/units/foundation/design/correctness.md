# Correctness Properties — Unit: foundation

## Overview
**PBT Framework**: fast-check (รันใน Vitest)

Foundation นิยาม invariant ของ shared building blocks ที่ทุก unit พึ่งพา (audit hash chain, response envelope, RBAC, outbox). Property เชิง crypto/counting เชิงลึกจะถูกนิยามในเฟส design ของ unit vote-crypto และ counting-results

---

## Properties

### P1: Audit hash chain integrity
**Validates**: US-016 (รากฐาน), foundation AuditWriter
**Property**: สำหรับลำดับ audit entry ใด ๆ การคำนวณ `entryHash = hash(prevHash + payload)` ต่อเนื่องกัน ต้องตรวจจับการแก้ไข/แทรก/ลบได้เสมอ (chain ขาดเมื่อมีการเปลี่ยนแปลง)

```javascript
fc.assert(fc.property(
  fc.array(auditPayloadArb, { minLength: 1, maxLength: 200 }),
  (payloads) => {
    const chain = buildAuditChain(payloads);
    expect(verifyChain(chain)).toBe(true);
    // ทุกการ tamper ต้องทำให้ verify ล้มเหลว
    for (let i = 0; i < chain.length; i++) {
      const tampered = tamperAt(chain, i);
      expect(verifyChain(tampered)).toBe(false);
    }
  }
));
```
**Generators**: `auditPayloadArb` สุ่ม action/actorType/metadata
**Edge Cases**: chain ยาว 1 entry, payload ว่าง, metadata มี unicode (ภาษาไทย)

### P2: Response envelope round-trip
**Validates**: foundation ResponseEnvelopeInterceptor
**Property**: data ใด ๆ ที่ผ่าน envelope แล้ว unwrap ต้องได้ค่าเดิม และ meta.requestId เป็น UUID เสมอ

```javascript
fc.assert(fc.property(jsonValueArb, (data) => {
  const env = wrapEnvelope(data, ctx);
  expect(unwrap(env)).toEqual(data);
  expect(isUuid(env.meta.requestId)).toBe(true);
}));
```
**Generators**: `jsonValueArb` (nested objects/arrays/primitives)
**Edge Cases**: null, empty object/array, deeply nested

### P3: RBAC decision monotonicity
**Validates**: foundation RolesGuard
**Property**: ผู้ใช้ที่ไม่มี required role ต้องถูกปฏิเสธเสมอ และผู้ใช้ที่มี role ตรงต้องผ่านเสมอ (ไม่มี state ภายนอกมาเปลี่ยนผล)

```javascript
fc.assert(fc.property(roleArb, requiredRolesArb, (userRole, required) => {
  const allowed = canAccess(userRole, required);
  expect(allowed).toBe(required.includes(userRole));
}));
```
**Generators**: `roleArb` ∈ {VOTER, EC_ADMIN, OBSERVER, PUBLIC}, `requiredRolesArb` เซตย่อยของ roles
**Edge Cases**: required ว่าง (public), หลาย role

### P4: Outbox at-least-once + idempotency
**Validates**: foundation Event Bus + Outbox
**Property**: ทุก event ที่เขียน outbox ต้องถูก dispatch อย่างน้อยหนึ่งครั้ง และการ dispatch ซ้ำต้องไม่เปลี่ยนผลลัพธ์ฝั่ง consumer (idempotent by eventId)

```javascript
fc.assert(fc.property(
  fc.array(eventArb, { minLength: 1, maxLength: 100 }),
  fc.array(fc.nat(), { maxLength: 100 }),  // ลำดับ retry สุ่ม
  (events, retries) => {
    const sink = new IdempotentSink();
    dispatchWithRetries(events, retries, sink);
    expect(sink.uniqueProcessed()).toEqual(new Set(events.map(e => e.id)));
  }
));
```
**Generators**: `eventArb` (eventId UUID + name + payload)
**Edge Cases**: dispatch ซ้ำหลายรอบ, event เดียวกันส่งซ้ำ

---

## Test Configuration
- **Tests per property**: 300 (security-critical เช่น P1 ใช้ 1000)
- **Timeout**: 5s ต่อ property
- **Shrinking**: เปิด — log failing input, save counterexample

**Run**: `pnpm test:pbt`

**Organization**:
```
tests/properties/
├── audit-chain.properties.spec.ts
├── envelope.properties.spec.ts
├── rbac.properties.spec.ts
└── outbox.properties.spec.ts
```
