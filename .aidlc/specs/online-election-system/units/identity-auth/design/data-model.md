# Data Model — Unit: identity-auth

## Overview
identity-auth ใช้ state แบบ ephemeral เป็นหลัก (Redis, TTL) — ไม่เพิ่มตารางถาวรใหม่ ยกเว้นพึ่ง shared kernel ของ foundation (Voter, UserAccount, AuditEntry). เหตุการณ์สำคัญถูกบันทึกผ่าน foundation audit (append-only)

## Redis Key Schemas (ephemeral state)

| Key pattern | Value | TTL | Purpose |
|-------------|-------|-----|---------|
| `auth:session:{sessionId}` | JSON { subject, state, createdAt } | ~15 นาที | สถานะ AuthSession ระหว่าง flow |
| `auth:otp:{otpRef}` | JSON { subject, attempts } | ~5 นาที | OTP challenge state (เนื้อหา OTP อยู่ฝั่ง provider) |
| `auth:lockout:{subject}` | counter (int) | 15 นาที (sliding ขณะล็อก) | นับ OTP fail + บังคับ lock |

## Referenced Entities (จาก foundation shared kernel — ไม่สร้างใหม่)
- **Voter** / **UserAccount** — identity reference + role (RBAC)
- **AuditEntry** — บันทึกเหตุการณ์ `voter.identity.verified`, `voter.otp.verified`, `voter.account.locked` (append-only hash chain)

## Domain Types (in-memory, ไม่ persist เป็นตาราง)
- `AuthSession` (aggregate): sessionId, subject, state enum, attemptCount, lockState?
- Value objects: Subject, OtpChallengeRef, AttemptCount, LockState(lockedUntil)

## Business Rules
- OTP single-use: เมื่อ verify สำเร็จหรือหมดอายุ ต้องลบ `auth:otp:{otpRef}` — ใช้ซ้ำไม่ได้ (property P-IA2)
- Lockout: `auth:lockout:{subject}` ≥ 5 → ล็อก; ขณะล็อกปฏิเสธทุก verify จนกว่า TTL หมด (property P-IA1)
- ไม่จัดเก็บเลข OTP หรือ PII เกินจำเป็น (PDPA); session JWT signed key จาก foundation Secrets/KMS
