# API Specification — Unit: counting-results

## Overview
- **Style**: REST (foundation envelope `{ data, meta }`, error `{ error: { code, message, details, requestId } }`)
- **Base**: `/api/v1/counting`
- **Auth**: EC_ADMIN/TRUSTEE สำหรับ key-share/tally/publish; `results` + `verify` เป็น public read-only (ไม่ต้อง login — สอดคล้อง observer/สื่อ)

## Endpoints

### POST /api/v1/counting/{electionId}/key-shares  (RBAC: EC_ADMIN | TRUSTEE)
- **Description**: trustee ส่ง partial decryption + DLEQ proof (US-013)
- **Request**: `{ trusteeId, partials: [{ aggregateRef, partial: <hex>, dleq: {...} }] }`
- **Response 200**: `{ data: { received: true, collected: <k_so_far>, threshold: <k> } }`
- **Errors**: 422 INVALID_DLEQ_PROOF, 409 CONFLICT (trustee ส่งซ้ำ — idempotent), 422 POLL_OPEN (ยังไม่ปิดหีบ)

### POST /api/v1/counting/{electionId}/tally  (RBAC: EC_ADMIN)
- **Description**: เริ่มถอดรหัส + นับเมื่อครบ threshold (US-013/US-014). Guard: poll ต้องปิด
- **Response 200**: `{ data: { state: "DECRYPTED", governor: {...}, districtsTallied: 50 } }`
- **Errors**:
  - 422 POLL_OPEN (`ClosedPollRequiredError` — US-013.1, fail-closed)
  - 422 THRESHOLD_NOT_MET (`ThresholdNotMetError` — partials < k, US-013.3)
  - 409 ALREADY_DECRYPTED

### POST /api/v1/counting/{electionId}/publish  (RBAC: EC_ADMIN)
- **Description**: เผยแพร่ผล + transcript (universal verifiability) → publish `counting.results.published`
- **Response 200**: `{ data: { state: "PUBLISHED", publishedAt } }`

### GET /api/v1/counting/{electionId}/results  (public read-only)
- **Description**: ผลผู้ว่าฯ รวม กทม. + สก. แยก 50 เขต + turnout + no-vote (US-014)
- **Response 200**: `{ data: { governor: { candidates: [{candidateId, number, name, count}], noVote, turnout }, districts: [{ districtCode, candidates: [...], noVote }], verification: { merkleRoot, transcriptRef } } }`
- **Errors**: 404 NOT_FOUND (ยังไม่เผยแพร่)

### GET /api/v1/counting/{electionId}/verify?trackingId={token}  (public)
- **Description**: individual verifiability (US-015) — trackingId = vote-crypto voteToken (D3-8/MJ-4)
- **Response 200**: `{ data: { recorded: true, included: true, counted: true, inclusionProof: {...} } }` *(ไม่มีเนื้อหาบัตร — US-015.3)*
- **Errors**: 404 NOT_FOUND (ไม่พบ tracking id ใน bulletin board)

## Domain Events
| Event | Direction | Payload | Notes |
|-------|-----------|---------|-------|
| `admin.poll.closed` | consume (election-admin) | `{ electionId, closedAt }` | idempotent → TallySession READY |
| `counting.votes.tallied` | publish | `{ electionId, talliedAt }` | ภายใน/observability |
| `counting.results.published` | publish | `{ electionId, publishedAt }` | consumed โดย public-dashboard (foundation integration.md) |

## Provided Ports (cross-unit, ไม่ใช่ HTTP)
| Port | Consumer | ใช้ทำอะไร |
|------|----------|-----------|
| `ElectionKeyProviderPort` (impl) | vote-crypto | เผยแพร่ election public key (threshold) — **แทน StubElectionKeyProvider** (D3-3) |
| `ResultsQueryPort` | public-dashboard | อ่านผลที่เผยแพร่ |

## Error Mapping (unit-specific)
| Error | HTTP | code |
|-------|------|------|
| ClosedPollRequiredError | 422 | POLL_OPEN |
| ThresholdNotMetError | 422 | THRESHOLD_NOT_MET |
| InvalidDleqProofError | 422 | INVALID_DLEQ_PROOF |
| ResultsNotPublishedError | 404 | NOT_FOUND |

> mapping พื้นฐานใช้ตาม foundation GlobalExceptionFilter (additive code→status เหมือน sibling units)
