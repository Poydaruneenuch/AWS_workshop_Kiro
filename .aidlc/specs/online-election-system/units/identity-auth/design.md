# Design Document: identity-auth

## Summary
- **Architecture**: NestJS module ตาม Clean Architecture (สืบทอด convention จาก foundation) — domain/application pure, infrastructure/interface adapters
- **Stack**: TS/NestJS + Redis (OTP/lockout state) + foundation JwtService/CacheStore/AuditWriter/DigitalIdPort (reuse, ไม่สร้างใหม่)
- **Components**: 4 — Domain (AuthSession + LockoutPolicy), Application (3 use cases), Infrastructure (Redis OTP/lockout, NDID adapter, JWT issuer), Interface (AuthFlowController)
- **Entities**: ไม่มีตารางถาวรใหม่ — ใช้ Redis ephemeral + shared kernel (Voter/UserAccount/AuditEntry)
- **Endpoints**: 4 — identity/start, identity/callback, otp/send, otp/verify (GET /auth/me มีใน foundation แล้ว)
- **Integrations**: ThaiD/NDID ผ่าน DigitalIdPort (ACL); dev/test ใช้ InMemoryDigitalId
- **Testing**: PBT Yes (P-IA1 lockout monotonicity, P-IA2 OTP single-use) — NFR สืบทอดจาก foundation
- **Key Decisions**: OIDC Auth Code + PKCE; OTP ใน Redis TTL 5 นาที; lock 5 ครั้ง/15 นาที; session JWT 15 นาที no-refresh; ยืนยันครั้งเดียวต่อ session

## Architecture

### Context (ภายใน modular monolith)
```
[apps/web] ──REST /api/v1/auth/*──▶ [identity-auth module]
                                       │ uses (ports)
        ┌──────────────────────────────┼─────────────────────────────┐
        ▼                ▼              ▼               ▼              ▼
  DigitalIdPort      CacheStore     AuditWriter      Clock        JwtService
 (NDID/ mock ACL)    (Redis)        (foundation)   (foundation)  (foundation)
```

### Key Design Decisions
1. **OIDC Authorization Code + PKCE** — มาตรฐานปลอดภัยสุดสำหรับ web client (D3-1)
2. **Ephemeral state ใน Redis** — OTP/lockout ใช้ TTL, ไม่เพิ่มตารางถาวร (D3-2/D3-4); รองรับ peak วันเลือกตั้ง
3. **Lockout เป็น pure domain policy** — property-test ได้ (P-IA1)
4. **Session JWT สั้น 15 นาที ไม่มี refresh** — ลด attack window, เหมาะ flow ลงคะแนน ≤ 5 นาที (D3-5)
5. **เหตุการณ์ระบุตัวตน/ล็อก → domain events → foundation audit** (append-only hash chain)

## Traceability

| Requirement | Component(s) | API Endpoint(s) | Design File | Status |
|---|---|---|---|---|
| US-005 (ยืนยัน Digital ID + OTP) | StartIdentityVerification, RequestOtp, VerifyOtp, NdidDigitalIdAdapter | POST /auth/identity/start, /identity/callback, /otp/send, /otp/verify | components.md, api-spec.md | ✅ Covered |
| US-006 (account lockout) | LockoutPolicy (domain), RedisLockoutStateAdapter | POST /auth/otp/verify (423 LOCKED) | components.md, correctness.md | ✅ Covered |

### Coverage Summary
- Requirements covered: 2/2 (US-005, US-006)
- Gaps: ไม่มี
- Components without requirement: ไม่มี (ทุก component map ไป US-005/006 หรือ cross-cutting reuse)

## Open Questions & Risks
| # | Risk | Impact | Status |
|---|------|--------|--------|
| 1 | NDID OIDC spec จริงยังไม่มี → ใช้ DigitalIdPort + mock จนกว่าจะได้ | High | Open |
| 2 | Redis เป็น single source ของ lockout — ต้อง HA (foundation ระบุ ElastiCache cluster) | Medium | Mitigated by foundation infra |

## Detailed Specifications
- [Components](design/components.md)
- [Data Model](design/data-model.md)
- [API Specification](design/api-spec.md)
- [Correctness Properties](design/correctness.md)

> NFR, testing architecture, repo structure, conventions: สืบทอดจาก foundation (`units/foundation/design/*`, `.kiro/steering/*`)

## External References
| Source | Type | Used in |
|--------|------|---------|
| requirements-th-election.md (FR-02) | Requirements | US-005, US-006 |
| units/foundation/design/* | Shared conventions | ทุกส่วน (Clean Architecture, ports, JWT, audit, DigitalIdPort) |
