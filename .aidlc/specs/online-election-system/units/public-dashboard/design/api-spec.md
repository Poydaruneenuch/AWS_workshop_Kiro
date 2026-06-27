# API Specification — Unit: public-dashboard

## Overview
- **Style**: REST (foundation envelope `{ data, meta }`, error `{ error: { code, message, details, requestId } }`) + SSE สำหรับ stream
- **Base**: `/api/v1/dashboard`
- **Auth**: **public read-only ทั้งหมด — ไม่ต้อง login** (US-022 สำหรับสื่อ/ผู้สังเกตการณ์/ประชาชน)
- **Caching**: ตั้ง `Cache-Control` บน `results` ให้ CDN/edge cache ได้ (D3-6)

## Endpoints

### GET /api/v1/dashboard/{electionId}/results  (public)
- **Description**: snapshot ผลสาธารณะ — ผู้ว่าฯ รวม กทม. + สก. 50 เขต + turnout/no-vote + verification ref (US-022.1/US-022.2)
- **Response 200**:
  ```json
  {
    "data": {
      "electionId": "…",
      "governor": { "candidates": [ { "candidateId": "…", "number": 1, "name": "…", "count": 12345 } ], "noVote": 678, "turnout": 1000000 },
      "districts": [ { "districtCode": "BKK-01", "candidates": [ { "candidateId": "…", "number": 1, "name": "…", "count": 999 } ], "noVote": 12 } ],
      "verification": { "merkleRoot": "…" },
      "publishedAt": "…ISO…",
      "lastUpdatedAt": "…ISO…"
    },
    "meta": { "requestId": "…" }
  }
  ```
- **Headers**: `Cache-Control: public, max-age=<short>, stale-while-revalidate=<n>` (CDN/edge cacheable)
- **Errors**: 404 NOT_FOUND (ยังไม่ประกาศผล — fail-closed, `ResultsNotAvailableError`)

### GET /api/v1/dashboard/{electionId}/stream  (public, SSE)
- **Description**: real-time updates ของ snapshot (US-022.3) — `text/event-stream`
- **Behaviour**: เมื่อ connect ส่ง snapshot ปัจจุบันทันที (event `results`) แล้ว push ทุกครั้งที่ projection refresh (เมื่อ `counting.results.published`); ส่ง `heartbeat` เป็นระยะ (กัน idle timeout)
- **Events**:
  - `event: results` · `data: <PublicResultsView JSON>` (ก้อนเดียวกับ `results` endpoint)
  - `event: heartbeat` · `data: { "ts": "…ISO…" }`
- **Errors**: ถ้ายังไม่ประกาศผล → ส่ง snapshot ว่าง/สถานะ `pending` หรือเปิด stream ค้างจน publish (no content จนกว่าจะมีผล) — ไม่เปิดเผยข้อมูลก่อน publish (D3-8)

## Domain Events
| Event | Direction | Payload | Notes |
|-------|-----------|---------|-------|
| `counting.results.published` | consume (counting-results) | `{ electionId, publishedAt }` | idempotent → RefreshResultsProjection → invalidate cache + push SSE |

## Consumed Ports (cross-unit, ไม่ใช่ HTTP)
| Port | Provider | ใช้ทำอะไร |
|------|----------|-----------|
| `ResultsQueryPort` (`getPublishedResults`) | counting-results (`RESULTS_QUERY_PORT`) | ดึง `PublishedResultsView` (identity-free) มา build projection |

## Error Mapping (unit-specific)
| Error | HTTP | code |
|-------|------|------|
| ResultsNotAvailableError | 404 | NOT_FOUND |

> ใช้ตาม foundation GlobalExceptionFilter (NotFound → 404); ไม่มี code เพิ่มเติมที่ต้อง map พิเศษ

## Privacy / PDPA (D3-9)
- ทุก response/SSE payload เป็น **aggregate identity-free** — ไม่มี PII, เนื้อหาบัตร, หรือ voteToken; เผยเฉพาะ per-candidate totals + turnout/noVote + `merkleRoot` (universal-verify ref). บังคับโดย `PublicResultsProjector` whitelist + PBT P-PD2

## Out of scope (Phase 2)
- `GET .../map`, `GET .../compare` (US-023), `GET .../export?format=csv|json` (US-024) — ออกแบบ endpoint shape เผื่อ แต่ยังไม่ implement
