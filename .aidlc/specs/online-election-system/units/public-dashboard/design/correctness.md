# Correctness Properties — Unit: public-dashboard

## Overview
**PBT Framework**: fast-check (Vitest pbt project). ทดสอบ **pure logic** ของ unit — `PublicResultsProjector` (mapping + secrecy whitelist) และ idempotency ของ refresh — ไม่แตะ DB/network. (D3-10)

> unit นี้เป็น read-side/consumer — ความถูกต้องหลักคือ "projection ตรงกับ source", "ไม่รั่วข้อมูลส่วนตัว", และ "apply ซ้ำได้ผลเดิม".

---

## P-PD1: Projection fidelity (source ↔ public view)
**Validates**: US-022.1, US-022.2
**Property**: สำหรับ `PublishedResultsSource` ใด ๆ (governor candidates + 50 districts + turnout + noVote + merkleRoot) — `PublicResultsProjector.project(source)` ต้องคง **ผลรวมต่อผู้สมัคร, ผลรายเขตทุกเขต, turnout, noVote, และ merkleRoot ครบถ้วนตรงกับ source** (ไม่ตก/ไม่เพี้ยน/ไม่สลับเขต)

```javascript
fc.assert(fc.property(sourceResultsArb, (source) => {
  const view = PublicResultsProjector.project(source);
  expect(view.governor.candidates).toEqual(source.governor.candidates.map(pickPublic));
  expect(view.governor.turnout).toBe(source.governor.turnout);
  expect(view.governor.noVote).toBe(source.governor.noVote);
  expect(view.districts.map(d => [d.districtCode, sum(d.candidates), d.noVote]))
    .toEqual(source.districts.map(d => [d.districtCode, sum(d.candidates), d.noVote]));
  expect(view.verification.merkleRoot).toBe(source.verification.merkleRoot);
}));
```
**Edge cases**: 0 เขต, ผู้สมัครได้ 0 คะแนน, turnout=0, ผลรวมระดับล้าน, district code ไม่เรียง

## P-PD2: Public-payload secrecy (no PII / no ballot content / no identity)
**Validates**: US-022 (PDPA/ballot secrecy, D3-9)
**Property**: สำหรับ source ใด ๆ (รวมกรณีถูกยัด field แปลกปลอม เช่น `voterId`, `nationalId`, `voteToken`, `choices`, ciphertext) — public view ที่ project แล้ว (serialize เป็น JSON) ต้อง **ไม่ปรากฏ field/ค่าที่เป็น PII, เนื้อหาบัตร, หรือ identity** — มีเฉพาะ whitelist (`candidateId/number/name/count/noVote/turnout/districtCode/merkleRoot/publishedAt/lastUpdatedAt`)

```javascript
fc.assert(fc.property(sourceWithInjectedSecretsArb, (source) => {
  const json = JSON.stringify(PublicResultsProjector.project(source));
  for (const banned of ["voterId","nationalId","voteToken","choices","ciphertext","trackingId"]) {
    expect(json).not.toContain(banned);
  }
  // ทุก key ใน output ต้องอยู่ใน whitelist
  expect(everyKeyIn(JSON.parse(json), PUBLIC_WHITELIST)).toBe(true);
}));
```
**Edge cases**: source มี field เกิน (forward-compat), nested object, ค่า null

## P-PD3: Refresh / consumer idempotency
**Validates**: US-022.3 (at-least-once event → idempotent, foundation)
**Property**: สำหรับ source เดียวกัน — การ apply `RefreshResultsProjection` (project + upsert) **ซ้ำกี่ครั้งก็ได้ผล projection สุดท้ายเท่ากัน** (เทียบเท่า apply ครั้งเดียว); ลำดับ event ที่มี `publishedAt` เดิมไม่ทำให้ snapshot ถอยหลัง

```javascript
fc.assert(fc.property(sourceResultsArb, fc.integer({min:1,max:5}), (source, n) => {
  const store = new InMemoryProjectionStore();
  for (let i=0;i<n;i++) applyRefresh(store, source);     // apply ซ้ำ n ครั้ง
  expect(store.get(source.electionId)).toEqual(applyOnce(source)); // = apply ครั้งเดียว
}));
```
**Edge cases**: apply ซ้ำด้วย sourceVersion เดิม (no-op), publishedAt เท่ากัน, snapshot ไม่มีอยู่ → สร้างใหม่

---

## Test Configuration
- **Tests per property**: 100–200
- **Shrinking**: เปิด
- **Run**: `pnpm test:pbt`
- **Organization**:
  ```
  apps/api/src/modules/public-dashboard/domain/__tests__/projection-fidelity.properties.spec.ts   (P-PD1)
  apps/api/src/modules/public-dashboard/domain/__tests__/public-secrecy.properties.spec.ts         (P-PD2)
  apps/api/src/modules/public-dashboard/application/__tests__/refresh-idempotency.properties.spec.ts (P-PD3)
  ```
