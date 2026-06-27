# Components — Unit: identity-auth

## Overview
identity-auth เป็น NestJS module ตาม Clean Architecture (domain → application → infrastructure → interface) reuse cross-cutting จาก foundation (JwtService, CacheStore, AuditWriter, Clock, DigitalIdPort, RolesGuard). รับผิดชอบ flow ยืนยันตัวตนก่อนลงคะแนน: OIDC (Authorization Code + PKCE) → OTP → ออก internal session JWT พร้อม lockout

## Components

### 1. Domain — Authentication model (`modules/identity-auth/domain`)
- **Purpose**: business rules ของการยืนยันตัวตนและ lockout (pure TS)
- **Exposes**:
  - Aggregate `AuthSession` (root) — สถานะ flow: `PENDING_IDENTITY` → `IDENTITY_VERIFIED` → `OTP_SENT` → `AUTHENTICATED` | `LOCKED`
  - Value objects: `Subject` (OIDC sub), `OtpChallengeRef`, `AttemptCount`, `LockState` (lockedUntil)
  - Domain service `LockoutPolicy` — pure: `registerFailure(attempts) → { locked: boolean, lockedUntil? }`; เกณฑ์ 5 ครั้ง → lock 15 นาที (sliding)
  - Domain events: `voter.identity.verified`, `voter.otp.verified`, `voter.account.locked`
- **Consumes**: foundation domain primitives (Result, AppError, Role)
- **Key decisions**: 1) state machine ชัดเจน; 2) LockoutPolicy เป็น pure function → property-test ได้ (P-IA1)

### 2. Application — Use cases (`modules/identity-auth/application`)
- **Purpose**: orchestrate flow ผ่าน ports (ไม่รู้จัก framework/IO)
- **Use cases**:
  - `StartIdentityVerification` — รับ OIDC authorization code+PKCE → `DigitalIdPort.verifyIdentity` → สร้าง AuthSession
  - `RequestOtp` — `DigitalIdPort.sendOtp` → เก็บ OtpChallengeRef ใน OtpStatePort
  - `VerifyOtp` — `DigitalIdPort.verifyOtp` + ปรับ LockoutPolicy ผ่าน LockoutStatePort; สำเร็จ → ออก session ผ่าน SessionIssuerPort
- **Ports (unit-local interfaces, implement ที่ infrastructure)**: `OtpStatePort`, `LockoutStatePort`, `SessionIssuerPort` (wrap foundation JwtService)
- **Consumes**: `DigitalIdPort`, `AuditWriter`, `Clock`, `EventBus` (จาก @election/shared-types)

### 3. Infrastructure — adapters (`modules/identity-auth/infrastructure`)
- **RedisOtpStateAdapter** (implements OtpStatePort) — เก็บ OTP challenge/attempt ใน Redis, TTL ~5 นาที (ใช้ foundation CacheStore)
- **RedisLockoutStateAdapter** (implements LockoutStatePort) — atomic incr + TTL = 15 นาที (sliding); emit `voter.account.locked`
- **SessionJwtIssuer** (implements SessionIssuerPort) — เรียก foundation JwtService ออก JWT อายุ ~15 นาที (no refresh)
- **NdidDigitalIdAdapter** (implements DigitalIdPort) — ACL จริงไป ThaiD/NDID (OIDC Auth Code + PKCE); dev/test ใช้ foundation `InMemoryDigitalId`
- **Key decisions**: lockout state ใน Redis (runtime) + เหตุการณ์ล็อกบันทึกลง audit ผ่าน event → foundation AuditEventSubscriber

### 4. Interface — HTTP (`modules/identity-auth/interface`)
- **AuthFlowController**:
  - `POST /api/v1/auth/identity/start` — เริ่ม OIDC (คืน authorization URL + PKCE challenge) 
  - `POST /api/v1/auth/identity/callback` — แลก code → verify → AuthSession
  - `POST /api/v1/auth/otp/send` — ส่ง OTP
  - `POST /api/v1/auth/otp/verify` — ยืนยัน OTP → ออก session JWT (หรือ 423 Locked)
- ใช้ foundation ResponseEnvelopeInterceptor + GlobalExceptionFilter + ZodValidationPipe
- **GET /auth/me** มีอยู่แล้วใน foundation (ไม่ทำซ้ำ)

## Interactions
```
[AuthFlowController] → [StartIdentityVerification] → DigitalIdPort.verifyIdentity (NDID/mock)
                     → [RequestOtp]               → DigitalIdPort.sendOtp + OtpStatePort(Redis)
                     → [VerifyOtp]                → DigitalIdPort.verifyOtp + LockoutPolicy + LockoutStatePort(Redis)
                                                   → success: SessionIssuerPort(JWT) + publish voter.otp.verified
                                                   → lock:    publish voter.account.locked → (foundation) AuditWriter
```
