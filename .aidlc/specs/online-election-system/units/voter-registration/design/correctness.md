# Correctness Properties — Unit: voter-registration

## Overview
**PBT Framework**: fast-check (Vitest pbt project) — reuse จาก foundation. Properties ทดสอบ pure domain logic (`VoteCastStatus` state machine, `ReconciliationPolicy`, `RegistrationWindow`, double-vote invariant) — ไม่แตะ DB/Redis/network

---

## P-VR1: Double-vote prevention invariant
**Validates**: US-003 (+ US-006 หลักการหนึ่งคนหนึ่งเสียง)
**Property**: สำหรับลำดับความพยายามบันทึกการใช้สิทธิ์ใด ๆ ของผู้ลงคะแนนคนเดียว (หลายช่องทาง/หลาย retry/หลาย voteToken, มาในลำดับใดก็ได้) จำนวน "recorded cast" ที่นับเป็นใช้สิทธิ์จริง (CONFIRMED/RECONCILED) ต้อง ≤ 1 ต่อ (voter, election) เสมอ — insert-or-ignore บน unique key เป็น idempotent

```javascript
fc.assert(fc.property(
  fc.array(markVoteCastCmdArb, { maxLength: 50 }),  // ช่องทาง/voteToken/เวลาแบบสุ่ม
  (commands) => {
    const ledger = new InMemoryVoteCastLedger();   // จำลอง unique(voterId, electionId)
    for (const cmd of commands) ledger.markVoteCast(cmd);  // idempotent
    const counted = ledger.countRecorded(VOTER, ELECTION); // CONFIRMED | RECONCILED
    expect(counted).toBeLessThanOrEqual(1);
  }
));
```
**Edge cases**: คำสั่งซ้ำ voteToken เดิม, online+booth พร้อมกัน, retry หลัง CONFIRMED, ลำดับสลับ

## P-VR2: Reconciliation idempotency
**Validates**: US-004
**Property**: การรัน `ReconcilePendingVotes` ซ้ำบนชุดข้อมูลเดิม (snapshot ของคูหากลางเดิม) ต้องให้สถานะปลายทางเดิมเสมอ (idempotent) และการตัดสิน DUPLICATE_DETECTED ต้อง deterministic — รันกี่ครั้งก็ไม่ทำให้ CONFIRMED กลายเป็นอย่างอื่นหรือสลับไปมา

```javascript
fc.assert(fc.property(
  pendingSetArb, boothRecordsArb,
  (pending, booth) => {
    const once  = reconcile(structuredClone(pending), booth);
    const twice = reconcile(once, booth);            // รันซ้ำ
    expect(twice).toEqual(once);                     // stable fixpoint
    // ไม่มี state regression: CONFIRMED/RECONCILED ไม่กลับเป็น PENDING
    for (const r of twice) expect(isTerminalConsistent(r)).toBe(true);
  }
));
```
**Edge cases**: pending ที่ booth ลงด้วย (→ DUPLICATE_DETECTED), pending ที่ booth ไม่ลง (→ RECONCILED/CONFIRMED), set ว่าง, รันซ้ำหลายรอบ

## P-VR3: Registration-window enforcement
**Validates**: US-002
**Property**: `RegisterOnlineVoting` ต้องสำเร็จ **ก็ต่อเมื่อ** `opensAt ≤ now < closesAt` เท่านั้น — นอกช่วงต้องถูกปฏิเสธด้วย `RegistrationClosedError` เสมอ (ไม่ขึ้นกับ eligibility)

```javascript
fc.assert(fc.property(
  windowArb, fc.date(),
  (window, now) => {
    const open = window.isOpen(now);
    const result = tryRegister({ window, now, eligible: true });
    if (open) expect(result.ok).toBe(true);
    else      expect(result.error).toBe("REGISTRATION_CLOSED");
  }
));
```
**Edge cases**: now = opensAt (รวม), now = closesAt (ไม่รวม), ก่อนเปิด, หลังปิด, ช่วงแคบ

---

## Test Configuration
- **Tests per property**: 300
- **Shrinking**: เปิด
- **Run**: `pnpm test:pbt`
- **Organization**: `apps/api/src/modules/voter-registration/domain/__tests__/*.properties.spec.ts`
