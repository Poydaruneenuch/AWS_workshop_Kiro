# Design Decisions (D3) — Unit: foundation

## Context Summary
- **Unit**: foundation (infrastructure) — โครงสร้างพื้นฐานร่วมที่ทุก unit ใช้ การตัดสินใจที่นี่จะเป็น convention ของทั้งระบบ
- **Architecture**: Modular Monolith (จาก D2), Domain-Driven, sync API + domain events
- **System**: e-Voting (web), 5 user types, 3 external integrations (ทะเบียนราษฎร์, ThaiD/NDID, คูหากลาง)
- **NFR**: security/ballot secrecy, end-to-end encryption, 500k+ concurrent, < 5s, 99.99% uptime, WCAG 2.1 AA, PDPA
- **Stack**: greenfield (ยังไม่กำหนด) — แสดงตัวเลือกเด่นข้าม ecosystem

> หมายเหตุ: การตัดสินใจของ unit foundation นี้จะถูกใช้ซ้ำเป็น convention ของ units อื่น ๆ (จะไม่ถามซ้ำ)

---

## Decision Questions

### D3-1: Backend Language & Runtime
**Question**: ภาษา/รันไทม์หลักของ backend?
- 1) TypeScript / Node.js (ecosystem กว้าง, แชร์ภาษากับ frontend) **(Recommended)**
- 2) Java / JVM (แข็งแรงด้าน enterprise, crypto library ครบ)
- 3) Go (performance, concurrency ดี เหมาะกับ high-load)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-2: Backend Framework
**Question**: framework ของ backend? (ตัวเลือกขึ้นกับ D3-1)
- 1) NestJS (TS — โครงสร้างชัด, DI, เหมาะ modular monolith) **(Recommended)**
- 2) Spring Boot (Java)
- 3) Gin/Echo (Go) หรือ FastAPI (Python)
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-3: API Design Pattern
**Question**: รูปแบบ API ระหว่าง frontend ↔ backend และ contract ภายใน?
- 1) REST + OpenAPI (มาตรฐาน, เครื่องมือครบ) **(Recommended)**
- 2) GraphQL
- 3) gRPC / tRPC
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-4: Database Technology
**Question**: ฐานข้อมูลหลัก?
- 1) PostgreSQL (relational แข็งแรง, รองรับ ACID, append-only/partition ได้ดี) **(Recommended)**
- 2) MySQL
- 3) PostgreSQL + ledger/append-only store แยกสำหรับ immutable vote log
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-5: ORM / Data Access
**Question**: วิธีเข้าถึงข้อมูล?
- 1) Prisma (TS — type-safe, migration ในตัว) **(Recommended)**
- 2) TypeORM / Drizzle (TS)
- 3) raw SQL + query builder
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-6: Caching & Scalability Strategy
**Question**: กลยุทธ์ cache/scale เพื่อรองรับ 500k+ concurrent?
- 1) Redis (cache + session/queue) + horizontal auto-scaling + read replicas **(Recommended)**
- 2) In-memory cache เท่านั้น (MVP)
- 3) CDN + edge cache เป็นหลัก
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-7: Authentication Method
**Question**: กลไก authentication หลัก (รวม integration Digital ID)?
- 1) OAuth 2.0 / OIDC กับ ThaiD/NDID + JWT session ภายใน **(Recommended)**
- 2) Session-based (server-side session store)
- 3) JWT ล้วน
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-8: Authorization Model
**Question**: โมเดลสิทธิ์การเข้าถึง (voter / กกต. / observer / public)?
- 1) RBAC (role-based) **(Recommended)**
- 2) ABAC (attribute-based)
- 3) Simple roles
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-9: Frontend Framework & Architecture
**Question**: frontend stack สำหรับ web voting (ต้อง WCAG 2.1 AA)?
- 1) React + SSR (Next.js) — ecosystem accessibility ครบ, SEO/perf ดี **(Recommended)**
- 2) Vue / Nuxt
- 3) Angular
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-10: UI Component & Accessibility Approach
**Question**: แนวทาง UI component + accessibility?
- 1) Headless accessible components (Radix/React Aria) + Tailwind, audit ตาม WCAG 2.1 AA **(Recommended)**
- 2) Material UI (มี a11y พื้นฐาน)
- 3) Custom component library
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-11: Cloud Provider & Compute
**Question**: cloud + compute platform?
- 1) AWS — Containers (ECS/EKS) + auto-scaling, multi-AZ (รองรับ geographic redundancy) **(Recommended)**
- 2) Azure
- 3) GCP
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-12: CI/CD & Infrastructure as Code
**Question**: เครื่องมือ CI/CD + IaC?
- 1) GitHub Actions + AWS CDK (TypeScript) **(Recommended)**
- 2) GitLab CI + Terraform
- 3) Jenkins + CloudFormation
- 4) Other (please specify): _______

**Answer**: 4, no ci/cd for now

---

### D3-13: Repository Strategy & Package Manager
**Question**: โครงสร้าง repo สำหรับ modular monolith?
- 1) Monorepo (pnpm workspaces / Turborepo) — backend + frontend + shared types ในที่เดียว **(Recommended)**
- 2) Single repo (ไม่แบ่ง workspace)
- 3) Multi-repo
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-14: Configuration & Secret Management
**Question**: การจัดการ config และ secrets (มีข้อมูลอ่อนไหว + crypto keys)?
- 1) AWS Secrets Manager + Parameter Store, env แยก Dev/Staging/Prod **(Recommended)**
- 2) HashiCorp Vault
- 3) Environment variables + config files
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-15: Data Encryption Strategy (cross-cutting)
**Question**: นโยบายการเข้ารหัสข้อมูลระดับระบบ (ส่วน E2E ของบัตรออกแบบใน unit vote-crypto)?
- 1) Encryption at rest + in transit (TLS) ทั่วทั้งระบบ + KMS จัดการ key **(Recommended)**
- 2) In transit เท่านั้น
- 3) At rest เท่านั้น
- 4) Other (please specify): _______

**Answer**: 1

---

### D3-16: Testing & Correctness Strategy (MANDATORY)
**Question**: แนวทางการทดสอบและการพิสูจน์ความถูกต้อง (สำคัญมากสำหรับระบบเลือกตั้ง)?
- 1) Unit (Jest/Vitest) + Integration (Testcontainers) + E2E (Playwright) + **property-based testing** (fast-check) สำหรับ invariant ด้าน crypto/counting **(Recommended)**
- 2) Unit + Integration เท่านั้น
- 3) Unit tests เท่านั้น (MVP)
- 4) Other (please specify): _______

**Answer**: 1

---

## Decisions Summary
<!-- Machine-readable compact summary. Downstream phases: read ONLY this section. -->
- D3-1 Backend Runtime: TypeScript / Node.js
- D3-2 Backend Framework: NestJS
- D3-3 API Pattern: REST + OpenAPI
- D3-4 Database: PostgreSQL
- D3-5 Data Access: Prisma
- D3-6 Caching/Scaling: Redis + horizontal auto-scaling + read replicas
- D3-7 Authentication: OAuth 2.0/OIDC (ThaiD/NDID) + JWT session
- D3-8 Authorization: RBAC
- D3-9 Frontend: React + SSR (Next.js)
- D3-10 UI/Accessibility: Headless accessible (Radix/React Aria) + Tailwind, WCAG 2.1 AA
- D3-11 Cloud/Compute: AWS — Containers (ECS/EKS) + auto-scaling, multi-AZ
- D3-12 CI/CD + IaC: Deferred — no CI/CD for now (IaC/AWS CDK ภายหลังในเฟส deploy)
- D3-13 Repo Strategy: Monorepo (pnpm workspaces / Turborepo)
- D3-14 Config/Secrets: AWS Secrets Manager + Parameter Store, env แยก Dev/Staging/Prod
- D3-15 Encryption: Encryption at rest + in transit (TLS) + KMS
- D3-16 Testing/Correctness: Unit (Vitest) + Integration (Testcontainers) + E2E (Playwright) + property-based (fast-check)

---

## Validation Notes
- ✅ Stack สอดคล้องกัน (TS ecosystem: NestJS + Prisma + Next.js + fast-check; AWS infra)
- ✅ Security: encryption at rest+in transit + KMS, RBAC, OAuth/OIDC ตรงกับ NFR + PDPA
- ✅ Scalability: Redis + auto-scaling + read replicas รองรับเป้า 500k concurrent
- 🟢 D3-12: เลื่อน CI/CD ออกไปตามคำขอผู้ใช้ — เฟส deploy จะเพิ่ม pipeline/IaC ภายหลัง (รับทราบและยอมรับความเสี่ยงต่อ release automation)

---

**Instructions**: กรอกคำตอบด้านบนแล้วตอบว่า "done"
