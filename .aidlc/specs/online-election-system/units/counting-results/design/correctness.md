# Correctness Properties — Unit: counting-results

## Overview
**PBT Framework**: fast-check (Vitest pbt project). ทดสอบ pure logic ใน `packages/crypto` (threshold/DLEQ) + domain (`HomomorphicTally`, `ThresholdCombiner`, `TallySession` state machine) — ไม่แตะ DB/network. Hybrid TDD: เขียน property ก่อน implement threshold crypto + tally.

---

## P-CR1: Threshold security & liveness
**Validates**: US-013.2, US-013.3
**Property**: สำหรับ Shamir (k-of-n) ใด ๆ — partial decryptions จาก **< k** trustees ต้อง **ถอดรหัสไม่ได้** (combine แล้วไม่ได้ค่าจริง / ถูกปฏิเสธ); จาก **≥ k** trustees (subset ใด ๆ) ต้องถอดได้ผลเดียวกันเสมอ (Lagrange combination ไม่ขึ้นกับว่าเลือก subset ใด)

```javascript
fc.assert(fc.property(
  fc.integer({ min: 2, max: 5 }),                 // k
  fc.integer({ min: 0, max: 4 }),                 // extra trustees -> n = k + extra
  messageArb,
  (k, extra, m) => {
    const n = k + extra;
    const { pk, shares } = Shamir.split(keygen().sk, k, n);
    const ct = encrypt(pk, m, randomScalar());
    // < k: any (k-1)-subset cannot recover m
    if (k >= 2) {
      const few = partialsFrom(shares.slice(0, k - 1), ct.c1);
      expect(() => ThresholdCombiner.recover(ct, few, k)).toThrow();
    }
    // >= k: any k-subset recovers the same m
    const some = partialsFrom(pickK(shares, k), ct.c1);
    expect(ThresholdCombiner.recover(ct, some, k)).toBe(m);
  }
));
```
**Edge cases**: k=n, k=2, subset ต่างกัน, partial ของ trustee ซ้ำ

## P-CR2: Tally correctness (homomorphic ↔ decrypt)
**Validates**: US-014.1, US-014.3
**Property**: สำหรับชุดบัตร indicator-vector ใด ๆ — ผลรวมต่อผู้สมัครที่ได้จาก **homomorphic combine แล้ว threshold-decrypt** ต้องเท่ากับ **ผลรวม plaintext จริง** (นับตรง ๆ) ทุกผู้สมัคร; รวมถึง no-vote + turnout

```javascript
fc.assert(fc.property(
  ballotsArb,                  // N ballots, แต่ละใบ = indicator vector ต่อผู้สมัคร (0/1)
  (ballots) => {
    const expected = sumPerCandidate(ballots);                 // ground truth
    const combined = HomomorphicTally.perCandidate(ballots.map(toCiphertexts));
    const tallied = combined.map((ct) => ThresholdCombiner.recover(ct, kPartials(ct), k));
    expect(tallied).toEqual(expected);
    expect(sum(tallied) + noVoteCount(ballots)).toBe(ballots.length); // turnout reconciliation
  }
));
```
**Edge cases**: ทุกใบ no-vote, ผู้สมัครได้ 0 คะแนน, ผลรวมใหญ่ (ใกล้ขอบ bounded discrete-log), เขตเดียว/หลายเขต

## P-CR3: No-decrypt-before-close
**Validates**: US-013.1
**Property**: สำหรับลำดับ operation ใด ๆ — `TallyVotes`/decrypt ต้องถูกปฏิเสธ (fail-closed) ตราบใดที่ poll ยังไม่ปิด; การถอดรหัสจะเกิดได้ก็ต่อเมื่อ pollStatus = closed **และ** partials ≥ threshold

```javascript
fc.assert(fc.property(
  fc.boolean(),                          // pollClosed
  fc.integer({ min: 0, max: 6 }),        // partials collected
  fc.integer({ min: 1, max: 5 }),        // threshold k
  (pollClosed, partials, k) => {
    const session = TallySession.ready({ threshold: k /* ... */ });
    const result = session.canDecrypt({ pollClosed, partials });
    expect(result).toBe(pollClosed && partials >= k);
  }
));
```
**Edge cases**: poll เปิดแต่ partials ครบ (ต้องปฏิเสธ), poll ปิดแต่ partials ไม่ครบ (ปฏิเสธ), ขอบ partials = k

## P-CR4: Verification soundness (DLEQ + inclusion)
**Validates**: US-014.3 (universal), US-015 (individual)
**Property**: DLEQ proof ของ partial decryption — proof ที่สร้างถูกต้อง (honest trustee) ต้อง verify true; partial ที่ผิด/proof ที่ถูกแก้ ต้อง verify false (ปฏิเสธ). Merkle inclusion proof ของ voteToken ที่อยู่ใน log → verify true; ที่ไม่อยู่ → false

```javascript
fc.assert(fc.property(
  shareArb, ciphertextArb, fc.boolean(),   // tamper?
  (share, ct, tamper) => {
    const { partial, proof } = partialDecrypt(share, ct.c1);
    expect(Dleq.verify(share.pub, ct.c1, partial, proof)).toBe(true);     // completeness
    const bad = tamper ? tamperPartial(partial) : partial;
    if (tamper) expect(Dleq.verify(share.pub, ct.c1, bad, proof)).toBe(false); // soundness
  }
));
```
**Edge cases**: partial = identity, proof challenge ถูกแก้, trustee public ผิด

---

## Test Configuration
- **Tests per property**: 200 (P-CR1/P-CR2/P-CR4 อาจลดเป็น 100 เพราะ crypto หนัก)
- **Shrinking**: เปิด
- **Run**: `pnpm test:pbt`
- **Organization**:
  ```
  packages/crypto/__tests__/threshold.properties.spec.ts        (P-CR1)
  packages/crypto/__tests__/dleq.properties.spec.ts             (P-CR4 crypto)
  apps/api/src/modules/counting-results/domain/__tests__/tally.properties.spec.ts          (P-CR2)
  apps/api/src/modules/counting-results/domain/__tests__/no-decrypt-before-close.properties.spec.ts  (P-CR3)
  ```
