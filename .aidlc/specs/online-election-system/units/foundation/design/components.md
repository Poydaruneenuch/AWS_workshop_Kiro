# Components — Unit: foundation

## Overview
Foundation จัดเตรียม shared building blocks ที่ทุก domain unit ใช้ จัดวางตาม Clean Architecture (domain primitives → application ports → infrastructure adapters → interface). โครงสร้าง core/ module เป็น composition root ของ cross-cutting concerns

## Components

### 1. Domain Primitives (`core/domain`)
- **Purpose**: building blocks ของ domain layer สำหรับทุก unit
- **Technology**: pure TypeScript (ไม่มี dependency framework)
- **Responsibilities**: base `Entity`, `ValueObject`, `AggregateRoot`, `DomainEvent` base, `Result<T,E>` type, `AppError` hierarchy, `Role` enum
- **Exposes**: abstract base classes/types ผ่าน `packages/shared-types` + `core/domain`
- **Consumes**: —
- **Key decisions**: 1) ใช้ Result type แทน throw ในชั้น domain เพื่อ explicit error flow

### 2. Application Ports (`core/application`)
- **Purpose**: นิยาม port interfaces ที่ domain/application ต้องใช้ แต่ implement ที่ infrastructure
- **Technology**: TypeScript interfaces
- **Exposes**: `Logger`, `EventBus`, `AuditWriter`, `Clock`, `SecretsProvider`, `CryptoService`, `UnitOfWork`, `CacheStore`
- **Consumes**: core/domain types
- **Error handling**: ports คืน `Result` หรือ throw `DependencyUnavailableError` (map โดย interface layer)

### 3. Auth & RBAC Adapter (`core/infrastructure/auth`)
- **Purpose**: ยืนยันตัวตน OIDC + ออก/ตรวจ JWT + บังคับ role
- **Technology**: NestJS Passport (OIDC strategy), JWT
- **Exposes**: `AuthGuard`, `RolesGuard`, `@Roles()` decorator, `JwtService`
- **Consumes**: SecretsProvider (signing key), OIDC issuer (ThaiD/NDID)
- **Key decisions**: 1) ผู้ลงคะแนนใช้ OIDC session, เจ้าหน้าที่/observer ใช้ UserAccount role; 2) RBAC enforced ที่ interface layer ก่อนเข้า use case

### 4. Error & Response Handling (`core/interface`)
- **Purpose**: global exception filter + response envelope + correlation id
- **Technology**: NestJS filters/interceptors/middleware
- **Exposes**: `GlobalExceptionFilter`, `ResponseEnvelopeInterceptor`, `CorrelationIdMiddleware`, `ZodValidationPipe`
- **Consumes**: Logger port
- **Error handling**: map AppError → HTTP (ตาม api-spec.md), แนบ requestId

### 5. Logging Adapter (`core/infrastructure`)
- **Purpose**: structured logging ด้วย correlation id
- **Technology**: Pino
- **Exposes**: `PinoLogger implements Logger`
- **Consumes**: —

### 6. Event Bus + Outbox (`core/infrastructure/messaging`)
- **Purpose**: domain event dispatch ภายใน process แบบเชื่อถือได้
- **Technology**: EventEmitter2 + transactional Outbox (Postgres) + background dispatcher
- **Exposes**: `EventBus implements` port (`publish`, `subscribe`)
- **Consumes**: UnitOfWork (เขียน outbox atomic กับ business write), Logger
- **Key decisions**: 1) ใช้ outbox pattern กัน event หาย; 2) event name = `[domain].[entity].[action]`

### 7. Persistence & UnitOfWork (`core/infrastructure/persistence`)
- **Purpose**: Prisma client provider + transaction boundary
- **Technology**: Prisma, PostgreSQL
- **Exposes**: `PrismaService`, `PrismaUnitOfWork implements UnitOfWork`
- **Consumes**: config (DATABASE_URL)
- **Key decisions**: 1) repository adapters ของแต่ละ unit implement domain ports และใช้ UnitOfWork นี้

### 8. Audit Writer (`core/infrastructure`)
- **Purpose**: เขียน AuditEntry แบบ append-only + integrity hash chain
- **Technology**: Prisma (table AuditEntry)
- **Exposes**: `AuditWriter implements` port (`record`)
- **Consumes**: UnitOfWork, Clock
- **Key decisions**: 1) คำนวณ `entryHash = hash(prevHash + payload)`; 2) ไม่บันทึกข้อมูลที่ละเมิด unlinkability

### 9. Crypto & Secrets Adapter (`core/infrastructure` + `packages/crypto`)
- **Purpose**: scaffolding สำหรับ encryption at rest/in transit + KMS + secret retrieval (E2E ballot crypto ทำใน unit vote-crypto)
- **Technology**: AWS KMS, Secrets Manager/Parameter Store
- **Exposes**: `CryptoService`, `SecretsProvider` (implementations)
- **Consumes**: AWS SDK
- **Error handling**: throw `DependencyUnavailableError` เมื่อ KMS/Secrets ไม่พร้อม

### 10. Cache Adapter (`core/infrastructure`)
- **Purpose**: cache + rate-limit + session store
- **Technology**: Redis (ioredis)
- **Exposes**: `CacheStore implements` port
- **Consumes**: config (REDIS_URL)

### 11. Web Foundation (apps/web)
- **Purpose**: accessible UI shell + API client adapter + design tokens
- **Technology**: Next.js (SSR), Radix/React Aria, Tailwind
- **Exposes**: layout/shell, accessible primitives, typed API client, i18n (th)
- **Key decisions**: 1) WCAG 2.1 AA เป็น baseline ของทุก component; 2) feature folder แยก ui/application/api ตาม Clean Architecture ฝั่ง frontend

## Interactions
```
[interface: controllers/filters/interceptors]
        │ calls
        ▼
[application: use cases] ──uses──> [ports: Logger/EventBus/AuditWriter/UoW/Crypto/Cache]
        │ uses                                   ▲ implemented by
        ▼                                        │
[domain: entities/VO/domain events]      [infrastructure adapters]
```
Data flow (ตัวอย่าง request): CorrelationIdMiddleware → AuthGuard/RolesGuard → Controller → UseCase (application) → domain logic + ports → infrastructure adapters (Prisma/Redis/KMS) → ResponseEnvelopeInterceptor → client. ทุก side-effect สำคัญ → EventBus (outbox) → AuditWriter
