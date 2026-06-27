# API Specification — Unit: identity-auth

## Overview
- **Style**: REST (สืบทอด convention จาก foundation: envelope `{ data, meta }`, error `{ error: { code, message, details, requestId } }`)
- **Base**: `/api/v1/auth`
- **Auth**: endpoints เหล่านี้เป็นส่วนของการ "สร้าง" session — เริ่มแบบ public แล้วจบด้วยการออก session JWT

## Endpoints

### POST /api/v1/auth/identity/start
- **Description**: เริ่ม OIDC Authorization Code + PKCE กับ ThaiD/NDID
- **Auth**: public
- **Response 200**: `{ data: { authorizationUrl, state, codeChallenge }, meta }`

### POST /api/v1/auth/identity/callback
- **Description**: แลก authorization code → verify identity → สร้าง AuthSession
- **Request**: `{ code, state, codeVerifier }`
- **Response 200**: `{ data: { sessionId, status: "IDENTITY_VERIFIED" }, meta }`
- **Errors**: 401 UNAUTHENTICATED (verify ล้มเหลว), 503 DEPENDENCY_UNAVAILABLE (NDID ไม่พร้อม)

### POST /api/v1/auth/otp/send
- **Description**: ส่ง OTP ให้ subject ที่ผ่าน identity แล้ว
- **Request**: `{ sessionId, channel? }`
- **Response 200**: `{ data: { otpRef, expiresAt, channel }, meta }`
- **Errors**: 409 CONFLICT (session ไม่อยู่สถานะที่ขอ OTP ได้), 429 (ขอ OTP ถี่เกิน)

### POST /api/v1/auth/otp/verify
- **Description**: ยืนยัน OTP → ออก internal session JWT (อายุ ~15 นาที)
- **Request**: `{ sessionId, otpRef, code }`
- **Response 200**: `{ data: { accessToken, expiresIn, subject, role }, meta }`
- **Errors**:
  - 401 UNAUTHENTICATED — OTP ไม่ถูกต้อง (พร้อม `details.remainingAttempts`)
  - 423 LOCKED — บัญชีถูกล็อก (พร้อม `details.lockedUntil`)  *(เพิ่ม mapping ใหม่: AccountLockedError → 423)*
  - 410 GONE — OTP หมดอายุ/ใช้ไปแล้ว

## Error Mapping เพิ่มเติม (unit-specific)
| Error | HTTP | code |
|-------|------|------|
| AccountLockedError | 423 | ACCOUNT_LOCKED |
| OtpExpiredError | 410 | OTP_EXPIRED |

> mapping พื้นฐานอื่น ๆ (validation/unauthorized/dependency) ใช้ตาม foundation GlobalExceptionFilter
