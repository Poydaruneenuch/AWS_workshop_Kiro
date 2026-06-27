# Correctness Properties — Unit: ballot-voting

## Overview
**PBT Framework**: fast-check (Vitest pbt project) — reuse จาก foundation. Properties ทดสอบ pure domain logic (`BallotSelectionRules`, `BallotSession` state machine, receipt projection) — ไม่แตะ DB/Redis/network

---

## P-BV1: Selection validity
**Validates**: US-007 (โดยเฉพาะ .4 จำนวนที่เลือก) , US-008
**Property**: สำหรับชุดตัวเลือกใด ๆ การ validate ต้องผ่าน **ก็ต่อเมื่อ** ทุกบัตรเป็นไปตามกติกา: GOVERNOR เลือกได้ ≤ 1, COUNCIL เลือกได้ ≤ seatCount (1–3), และ `NoVoteOption` ห้ามมาพร้อมการเลือกผู้สมัครในบัตรเดียวกัน (mutually-exclusive); เกิน/ขัดกติกาเมื่อใดต้องถูกปฏิเสธเสมอ

```javascript
fc.assert(fc.property(
  fc.integer({ min: 1, max: 3 }),                 // seatCount
  ballotSelectionArb,                              // { governorPicks, councilPicks, govNoVote, councilNoVote }
  (seatCount, sel) => {
    const result = BallotSelectionRules.validate(sel, seatCount);
    const governorOk = sel.govNoVote ? sel.governorPicks.length === 0 : sel.governorPicks.length <= 1;
    const councilOk = sel.councilNoVote ? sel.councilPicks.length === 0 : sel.councilPicks.length <= seatCount;
    expect(result.isOk()).toBe(governorOk && councilOk);
  }
));
```
**Edge cases**: seatCount=1/2/3, เลือกเกิน 1 ช่อง, noVote + เลือกผู้สมัครพร้อมกัน, ไม่เลือกอะไรเลย (ต้องยืนยัน noVote)

## P-BV2: Confirm immutability
**Validates**: US-008 (.3 ห้ามแก้หลังยืนยัน)
**Property**: เมื่อ `BallotSession` อยู่สถานะ CONFIRMED การพยายาม select/confirm ซ้ำ ต้องไม่เปลี่ยนเนื้อหา/ผล (idempotent) — confirm ซ้ำคืน receipt เดิม, select ถูกปฏิเสธ; ไม่มีลำดับ operation ใดทำให้ CONFIRMED กลับเป็น DRAFT

```javascript
fc.assert(fc.property(
  fc.array(ballotOpArb, { maxLength: 30 }),         // ลำดับ select/confirm สุ่ม
  (ops) => {
    const session = BallotSession.draft(/* ... */);
    let firstReceipt = null;
    for (const op of ops) {
      apply(session, op);
      if (session.status === "CONFIRMED" && firstReceipt === null) firstReceipt = session.receiptRef;
      if (session.status === "CONFIRMED") {
        expect(session.status).toBe("CONFIRMED");           // ไม่ถอยกลับ
        expect(session.receiptRef).toBe(firstReceipt);       // receipt คงที่
      }
    }
  }
));
```
**Edge cases**: confirm หลาย ครั้ง, select หลัง confirm, confirm โดยไม่มี draft

## P-BV3: Receipt secrecy
**Validates**: US-009 (.2 ไม่เปิดเผยเนื้อหา)
**Property**: receipt ที่สร้างจากบัตรที่ยืนยันใด ๆ ต้อง **ไม่มี** candidateId / ชื่อผู้สมัคร / ตัวเลือกปรากฏใน serialized form — มีเพียง trackingId (opaque) + confirmedAt

```javascript
fc.assert(fc.property(
  confirmedBallotArb,
  (ballot) => {
    const receipt = VotingReceipt.issue(ballot, trackingId, now);
    const serialized = JSON.stringify(receipt.toView());
    for (const pick of ballot.allCandidateIds()) {
      expect(serialized).not.toContain(pick);          // ไม่มี candidateId
    }
    expect(Object.keys(receipt.toView()).sort()).toEqual(["confirmedAt", "trackingId"]);
  }
));
```
**Edge cases**: บัตรที่เลือกหลายผู้สมัคร, บัตร noVote, candidateId รูปแบบต่าง ๆ

---

## Test Configuration
- **Tests per property**: 300
- **Shrinking**: เปิด
- **Run**: `pnpm test:pbt`
- **Organization**: `apps/api/src/modules/ballot-voting/domain/__tests__/*.properties.spec.ts`
