# Correctness Properties — Unit: election-admin

## Overview
**PBT Framework**: fast-check (Vitest pbt project). Properties ทดสอบ pure domain (`PollWindowPolicy`, `PollSchedule.extend`) — ไม่แตะ DB/IO

---

## P-EA1: Poll-window enforcement
**Validates**: US-020
**Property**: การลงคะแนนเปิดได้ ก็ต่อเมื่อ state = OPEN และ `now` อยู่ในช่วง [openAt, closeAt] และไม่ PAUSED; กรณีอื่นทั้งหมดต้องปิด

```javascript
fc.assert(fc.property(
  scheduleArb,   // { openAt, closeAt(open<close), state }
  fc.date(),     // now
  (sched, now) => {
    const open = PollWindowPolicy.isVotingOpen(sched, now);
    const expected =
      sched.state === "OPEN" &&
      now.getTime() >= sched.openAt.getTime() &&
      now.getTime() <= sched.closeAt.getTime();
    expect(open).toBe(expected);
  }
));
```
**Edge cases**: now = openAt (boundary), now = closeAt (boundary), state PAUSED ในช่วงเวลา, SCHEDULED ก่อน openAt

## P-EA2: Schedule extension monotonicity
**Validates**: US-021 (emergency extend)
**Property**: การ `extend(newCloseAt)` สำเร็จ ก็ต่อเมื่อ `newCloseAt > closeAt` ปัจจุบัน และผลลัพธ์ต้องเลื่อน closeAt ไปข้างหน้าเสมอ (ไม่มีทางหด)

```javascript
fc.assert(fc.property(
  scheduleArb, fc.date(),
  (sched, newCloseAt) => {
    const result = PollSchedule.from(sched).extend(newCloseAt);
    if (newCloseAt.getTime() > sched.closeAt.getTime()) {
      expect(result.isOk()).toBe(true);
      expect(result.value.closeAt.getTime()).toBeGreaterThan(sched.closeAt.getTime());
    } else {
      expect(result.isErr()).toBe(true);  // ห้ามหดเวลา
    }
  }
));
```
**Edge cases**: newCloseAt = closeAt (ต้อง err), newCloseAt < openAt, extend ขณะ CLOSED

---

## Test Configuration
- **Tests per property**: 300
- **Run**: `pnpm test:pbt`
- **Organization**: `apps/api/src/modules/election-admin/domain/__tests__/*.properties.spec.ts`
