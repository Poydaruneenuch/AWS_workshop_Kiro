# Correctness Properties — Unit: identity-auth

## Overview
**PBT Framework**: fast-check (Vitest pbt project) — reuse จาก foundation. Properties ทดสอบ pure `LockoutPolicy` และ OTP single-use logic (ชั้น domain/application — ไม่แตะ Redis/IO)

---

## P-IA1: Lockout monotonicity
**Validates**: US-006
**Property**: สำหรับลำดับผลการยืนยัน OTP ใด ๆ เมื่อจำนวนครั้งที่ผิด "สะสม" ถึงเกณฑ์ (5) บัญชีต้องถูกล็อกเสมอ และเมื่อล็อกแล้ว การ verify ทุกครั้งต้องถูกปฏิเสธจนกว่า lockedUntil จะผ่าน (monotonic — ไม่มีทางกลับมา unlocked ก่อนเวลา)

```javascript
fc.assert(fc.property(
  fc.array(fc.boolean(), { maxLength: 50 }),  // true = correct, false = wrong
  fc.date(),
  (results, now) => {
    let state = initialLockState();
    let failures = 0;
    for (const ok of results) {
      const decision = lockoutPolicy.evaluate(state, ok, now);
      if (!ok) failures++;
      if (failures >= THRESHOLD) {
        expect(decision.locked).toBe(true);
      }
      // เมื่อล็อกแล้ว ผล verify ถัดไปต้องถูกปฏิเสธ
      if (decision.locked) {
        expect(canAttempt(decision, now)).toBe(false);
      }
      state = decision.nextState;
    }
  }
));
```
**Edge cases**: ผิดติดกันครบ 5, สลับถูก/ผิด, verify ขณะกำลังล็อก

## P-IA2: OTP single-use / no-reuse
**Validates**: US-005
**Property**: OTP reference ที่ถูก verify สำเร็จแล้ว หรือหมดอายุแล้ว ต้องไม่สามารถใช้ verify ผ่านได้อีก (idempotent invalidation)

```javascript
fc.assert(fc.property(
  otpRefArb, fc.string(),
  (otpRef, code) => {
    const store = new InMemoryOtpState();
    store.put(otpRef, { code, used: false });
    const first = verifyOtp(store, otpRef, code);     // may pass/fail
    if (first.status === "verified") {
      const second = verifyOtp(store, otpRef, code);  // reuse
      expect(second.status).not.toBe("verified");      // ห้ามผ่านซ้ำ
    }
  }
));
```
**Edge cases**: verify ซ้ำหลังสำเร็จ, verify หลังหมดอายุ, otpRef ที่ไม่มีอยู่

---

## Test Configuration
- **Tests per property**: 300
- **Shrinking**: เปิด
- **Run**: `pnpm test:pbt`
- **Organization**: `apps/api/src/modules/identity-auth/domain/__tests__/*.properties.spec.ts`
