# Data Model — Unit: public-dashboard

## Overview
- **Database**: PostgreSQL (Prisma 5.x) — สืบทอดจาก foundation
- **Scope**: **read model (projection) เท่านั้น** — denormalized snapshot ของผลคะแนนสาธารณะที่ identity-free. ไม่เป็นเจ้าของผลจริง (counting-results เป็นเจ้าของ); ไม่เก็บ PII/เนื้อหาบัตร/voteToken
- **Cache**: Redis (foundation CacheStore) cache-aside ของ snapshot เดียวกัน

## Entities (new — public-dashboard)

### DashboardResults (projection / read model)
- **Purpose**: snapshot ผลสาธารณะต่อ election ที่ build จาก `counting.results.published` + `ResultsQueryPort` (US-022)
- **Fields**:
  | Field | Type | Required | Constraints |
  |-------|------|----------|-------------|
  | id | UUID | yes | PK |
  | electionId | UUID | yes | unique |
  | snapshot | Json | yes | public view ที่ proj. แล้ว (governor + districts[] + turnout + noVote + verification.merkleRoot) — **identity-free** |
  | publishedAt | DateTime | yes | เวลา counting-results ประกาศผล (จาก source/event) |
  | lastUpdatedAt | DateTime | yes | เวลา projection ถูก refresh ล่าสุด (D3-8 expose) |
  | sourceVersion | String | no | tag/hash ของ source snapshot (กัน apply ย้อนหลัง/รองรับ idempotency) |
- **Indexes**: unique(electionId)
- **Business rules**: upsert ต่อ electionId (idempotent — P-PD3); snapshot ต้องผ่าน `PublicResultsProjector` whitelist เท่านั้น; ไม่มี row จนกว่าผล publish (fail-closed, D3-8)

## Redis (cache-aside)
| Key | Value | TTL | Invalidate |
|-----|-------|-----|------------|
| `dashboard:results:{electionId}` | projected snapshot (JSON) | ~กลาง (เช่น 5 นาที, safety net) | refresh/warm เมื่อ `counting.results.published` |

## Referenced (ไม่สร้างใหม่)
- counting-results `PublishedResultsView` (ผ่าน provided `ResultsQueryPort` — sync in-process; identity-free อยู่แล้ว)
- foundation `OutboxEvent`/EventBus (`counting.results.published`), `CacheStore`, `ProcessedEventRegistry` pattern

## Access Patterns
| Query | Frequency | Index / Path |
|-------|-----------|--------------|
| read snapshot ต่อ election (public) | **สูงมาก** วันประกาศผล | Redis cache → unique(electionId); + Cache-Control/CDN |
| upsert snapshot เมื่อ publish event | ต่ำ (ครั้ง/อัปเดตผล) | unique(electionId) |
| stream snapshot (SSE) | สูง (เปิดค้าง) | in-memory broadcast ต่อ instance |

## Migration Strategy
- Prisma Migrate: เพิ่ม `DashboardResults` (1 entity) + unique(electionId)
- ไม่มี trigger พิเศษ — เป็น read model ที่ refresh ได้ (ไม่ใช่ append-only evidence; evidence จริงอยู่ที่ counting-results)

## Privacy / PDPA (D3-9)
- snapshot เก็บเฉพาะ aggregate identity-free (per-candidate totals + turnout + noVote + merkleRoot) — **ไม่มี** PII, เนื้อหาบัตร, voteToken หรือ field ที่โยง identity
- บังคับด้วย `PublicResultsProjector` whitelist + property test P-PD2
