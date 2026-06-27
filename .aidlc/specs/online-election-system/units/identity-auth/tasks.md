# Tasks — Unit: identity-auth

## Summary
- **Total Tasks**: 12 tasks ใน 5 phases
- **Execution Waves**: 4 waves
- **Strategy**: แตกตาม Clean Architecture layer (domain → application → infrastructure → interface)
- **Testing Approach**: Hybrid (TDD สำหรับ LockoutPolicy/OTP single-use; test-after สำหรับ adapters/controller)
- **Derived from**: identity-auth design (components.md, data-model.md, api-spec.md, correctness.md); reuse foundation conventions

## Task Phases

- [x] 1. Domain — Authentication model
  - [x] 1.1 (TDD) สร้าง AuthSession aggregate + value objects (Subject, OtpChallengeRef, AttemptCount, LockState) + state machine
    - **Deps**: foundation | **Ref**: components.md — Domain; data-model.md — Domain Types
  - [x] 1.2 (TDD) LockoutPolicy (pure) + unit tests + PBT P-IA1 (lockout monotonicity)
    - **Deps**: 1.1 | **Ref**: correctness.md — P-IA1
  - [x] 1.3 Domain events: voter.identity.verified / voter.otp.verified / voter.account.locked
    - **Deps**: 1.1 | **Ref**: components.md — Domain events; integration.md (foundation)

- [x] 2. Application — Use cases + ports
  - [x] 2.1 unit-local ports: OtpStatePort, LockoutStatePort, SessionIssuerPort
    - **Deps**: 1.1 | **Ref**: components.md — Application
  - [x] 2.2 Use cases: StartIdentityVerification, RequestOtp, VerifyOtp (orchestrate DigitalIdPort + lockout + session) + (TDD) PBT P-IA2 (OTP single-use) + use-case tests (fakes)
    - **Deps**: 1.2, 1.3, 2.1 | **Ref**: components.md — Application; correctness.md — P-IA2

- [x] 3. Infrastructure — adapters
  - [x] 3.1 RedisOtpStateAdapter (implements OtpStatePort) — Redis TTL ~5min (foundation CacheStore)
    - **Deps**: 2.1 | **Ref**: data-model.md — Redis Key Schemas
  - [x] 3.2 RedisLockoutStateAdapter (implements LockoutStatePort) — atomic incr + TTL 15min + emit locked event
    - **Deps**: 2.1 | **Ref**: data-model.md; api-spec.md — 423
  - [x] 3.3 SessionJwtIssuer (implements SessionIssuerPort, wrap foundation JwtService, 15min no-refresh) + NdidDigitalIdAdapter (implements DigitalIdPort, stub→InMemoryDigitalId for dev/test)
    - **Deps**: 2.1 | **Ref**: components.md — Infrastructure

- [x] 4. Interface — HTTP
  - [x] 4.1 AuthFlowController: identity/start, identity/callback, otp/send, otp/verify + zod DTOs
    - **Deps**: 2.2 | **Ref**: api-spec.md — Endpoints
  - [x] 4.2 Error mapping: AccountLockedError→423, OtpExpiredError→410 (extend foundation filter) + identity-auth NestJS module (composition root wiring ports→adapters)
    - **Deps**: 4.1, 3.1, 3.2, 3.3 | **Ref**: api-spec.md — Error Mapping

- [x] 5. Tests — integration & E2E
  - [x] 5.1 (Integration) Redis Testcontainers + OTP/lockout adapters + OIDC/OTP via InMemoryDigitalId (verify flow + lock at 5 fails)
    - **Deps**: 3.1, 3.2, 3.3 | **Ref**: correctness.md; design — Testing
  - [x] 5.2 (E2E) Playwright smoke: identity/callback→otp/send→otp/verify→ออก JWT→GET /auth/me; lockout path → 423
    - **Deps**: 4.2 | **Ref**: api-spec.md

## Task Summary
| Task | Title | Deps | Status |
|------|-------|------|--------|
| 1.1–1.3 | Domain: AuthSession, LockoutPolicy(+P-IA1), events | foundation | ⬜ |
| 2.1–2.2 | Application: ports + use cases (+P-IA2) | 1.x | ⬜ |
| 3.1–3.3 | Infra: Redis OTP/lockout, JWT issuer, NDID adapter | 2.1 | ⬜ |
| 4.1–4.2 | Interface: controller + error mapping + module | 2.2/3.x | ⬜ |
| 5.1–5.2 | Integration + E2E | 3.x/4.2 | ⬜ |

## Requirements Coverage
| US | Tasks | Status |
|----|-------|--------|
| US-005 (Digital ID + OTP) | 1.1, 2.1, 2.2, 3.1, 3.3, 4.1, 5.1, 5.2 | ⬜ |
| US-006 (account lockout) | 1.2, 3.2, 4.2, 5.1 | ⬜ |

## Design Coverage
| Design Element | Task IDs |
|----------------|----------|
| AuthSession / value objects | 1.1 |
| LockoutPolicy | 1.2 |
| Domain events | 1.3 |
| Use cases + ports | 2.1, 2.2 |
| Redis OTP/lockout adapters | 3.1, 3.2 |
| JWT issuer / NDID adapter | 3.3 |
| AuthFlowController + endpoints | 4.1 |
| Error mapping (423/410) + module | 4.2 |

## Testing Coverage
- **Unit**: 1.1, 1.2, 2.2
- **PBT**: 1.2 (P-IA1 lockout monotonicity), 2.2 (P-IA2 OTP single-use)
- **Integration**: 5.1 (Redis Testcontainers + mock NDID)
- **E2E**: 5.2 (login flow + lockout)
- **Coverage summary**: 4/4 components มี test; 4/4 endpoints มี integration/E2E coverage

## Definition of Done
- Clean Architecture boundaries ผ่าน ESLint
- domain/application pure (ไม่ import framework/IO)
- PBT P-IA1, P-IA2 ผ่าน
- typecheck + lint ผ่าน
- ทุก endpoint มี integration/E2E coverage

## Execution Waves
| Wave | Phases | Resolved Dependencies |
|------|--------|----------------------|
| 1 | P1 (Domain) | foundation |
| 2 | P2 (Application) | P1 |
| 3 | P3 (Infrastructure) | P2 (ports) |
| 4 | P4 (Interface), P5 (Integration+E2E) | P3 |

### File Ownership
- P1/P2 → `apps/api/src/modules/identity-auth/domain/**`, `.../application/**`
- P3 → `apps/api/src/modules/identity-auth/infrastructure/**`
- P4 → `apps/api/src/modules/identity-auth/interface/**`, `.../identity-auth.module.ts`, foundation exception filter extension
- P5 → `apps/api/src/modules/identity-auth/**/__tests__/**`, `apps/api/test/e2e/**`, `apps/web/test/e2e/**`

## Notes
- NdidDigitalIdAdapter เป็น stub จนกว่าจะได้ ThaiD/NDID spec จริง (dev/test ใช้ InMemoryDigitalId)
- ไม่มีตารางถาวรใหม่ — state อยู่ใน Redis (TTL); migration จึงไม่จำเป็นสำหรับ unit นี้
