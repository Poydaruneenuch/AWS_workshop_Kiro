# Integration — Unit: foundation

## Overview
Foundation นิยาม **กลยุทธ์และ pattern** ของการเชื่อมต่อระบบภายนอกและการสื่อสารระหว่าง units โดยทุก external integration ต้องผ่าน **Anti-Corruption Layer (ACL)** ที่อยู่ในชั้น infrastructure (implement domain port) — domain/application ไม่รู้จัก protocol ภายนอก

## External Integrations

### 1. ทะเบียนราษฎร์ (Civil Registry)
- **Purpose**: ตรวจสอบสิทธิเลือกตั้ง (อายุ, ทะเบียนบ้าน กทม., สถานะสิทธิ์) — ใช้โดย unit voter-registration
- **Type**: REST (ผ่าน ACL adapter)
- **Auth**: mTLS / API key (จาก Secrets Manager)
- **Error handling**: timeout + retry (exponential backoff, จำกัดครั้ง); ถ้าไม่พร้อม → `DependencyUnavailableError` (503). ไม่ cache ข้อมูลส่วนบุคคลเกินจำเป็น (PDPA)

### 2. Digital ID — ThaiD / NDID
- **Purpose**: ยืนยันตัวตน (OIDC) + OTP — ใช้โดย unit identity-auth
- **Type**: OAuth 2.0 / OIDC
- **Auth**: client credentials + OIDC flow
- **Error handling**: จัดการ token expiry/refresh; ถ้า provider ล่ม → ปฏิเสธ login พร้อมข้อความชัดเจน + log audit

### 3. ระบบคูหากลาง (Central Polling System)
- **Purpose**: real-time double-vote check + แจ้งสถานะใช้สิทธิ์ — ใช้โดย unit voter-registration
- **Type**: REST (ผ่าน ACL adapter), idempotent calls
- **Auth**: mTLS (จาก Secrets Manager)
- **Error handling**: **timeout → resilience/fallback mode** (US-004) — บันทึก "pending reconciliation" แทนการปฏิเสธผู้ใช้; reconcile เมื่อ provider กลับมา; ตรวจซ้ำ → audit + alert

## Inter-Unit Communication
- **Pattern**: Mixed — synchronous service call (ผ่าน port interface ใน `shared-types`) สำหรับ query/command ที่ต้องการผลทันที + **domain events** (async, in-process ผ่าน EventBus + outbox) สำหรับ side-effect
- **Transport**: in-process (modular monolith) — EventEmitter2 + transactional outbox

### Sync Contracts (ผ่าน port interfaces)
| Source → Target | Port (interface) | ใช้ทำอะไร |
|-----------------|------------------|-----------|
| ballot-voting → election-admin | `ElectionConfigQueryPort` | ดึงผู้สมัคร/เขต/ช่วงเวลาเปิดหีบ |
| counting-results → vote-crypto | `EncryptedVoteReaderPort` | อ่าน encrypted votes จาก immutable log |

### Domain Events (foundation กำหนด schema base + naming)
| Event | Producer | Consumers | Trigger | Schema (payload) |
|-------|----------|-----------|---------|------------------|
| `voting.ballot.confirmed` | ballot-voting | vote-crypto | ผู้ใช้ยืนยันส่งบัตร | { ballotSessionId, districtCode, occurredAt } |
| `crypto.vote.submitted` | vote-crypto | voter-registration | บันทึก encrypted vote | { voteToken, occurredAt } (ไม่มี identity/เนื้อหา) |
| `admin.poll.closed` | election-admin | counting-results | ปิดหีบ | { electionId, closedAt } |
| `counting.results.published` | counting-results | public-dashboard | เผยแพร่ผล | { electionId, publishedAt } |
| `*` (ทุก event สำคัญ) | ทุก unit | foundation AuditWriter | side-effect | routed → AuditWriter (append-only) |

### Message Infrastructure
- **Outbox table**: `OutboxEvent` (เขียน atomic กับ business transaction)
- **Dispatcher**: background worker poll `publishedAt IS NULL` → publish ผ่าน EventBus → mark published
- **Retry**: dispatcher retry จนสำเร็จ; event ถือเป็น at-least-once → consumers ต้อง idempotent
- **Ordering**: per-aggregate ordering ผ่าน createdAt

## Integration Testing
- **Strategy**: contract test ต่อ ACL adapter (mock external provider ด้วย WireMock/nock); integration test ใช้ Testcontainers (Postgres + Redis)
- **Mocking**: external systems (ทะเบียนราษฎร์, ThaiD/NDID, คูหากลาง) ถูก mock ที่ขอบ ACL — domain/application tests ไม่แตะ network
- **Contract testing**: ตรวจ request/response shape ของแต่ละ ACL adapter
