---
inclusion: always
---

# Corrections & Standing Rules

Rules ที่ผู้ใช้กำหนดและต้องใช้ตลอดทั้ง workflow (ทุก unit, ทุกเฟส).

## Architecture
- **Clean Architecture (บังคับ)**: ทุก module/unit ต้องแบ่งเป็น 4 ชั้น — `domain` → `application` → `infrastructure` + `interface` โดยใช้ Dependency Rule (dependency ชี้เข้าด้านในเสมอ).
  - `domain` และ `application` ต้องเป็น pure TypeScript — ห้าม import framework (NestJS), ORM (Prisma), HTTP client, หรือ IO ใด ๆ.
  - `domain` ประกาศ **ports** (repository/gateway interfaces); `infrastructure` เป็นที่เดียวที่ implement ports และแตะ framework/IO.
  - `interface` (controllers/presenters) เรียก use cases ใน `application`; การ wiring port → adapter ทำที่ composition root (NestJS module) เท่านั้น.
  - บังคับ boundary ด้วย ESLint `import/no-restricted-paths` — ละเมิด = build fail.
