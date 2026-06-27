# API Specification — Unit: ballot-voting

## Overview
- **Style**: REST (สืบทอด convention จาก foundation: envelope `{ data, meta }`, error `{ error: { code, message, details, requestId } }`)
- **Base**: `/api/v1/ballot`
- **Auth**: ทุก endpoint ต้องมี session JWT (role `VOTER`) ที่ออกโดย identity-auth — foundation `AuthGuard` (D3-1)

## Endpoints

### GET /api/v1/ballot?electionId={id}
- **Description**: โหลดบัตรผู้ว่าฯ (citywide) + บัตร สก. ตามเขตของผู้ใช้ พร้อมตัวเลือก "ไม่ประสงค์ลงคะแนน" (US-007)
- **Response 200**: `{ data: { ballotSessionId, electionId, districtCode, pollOpen: true, ballots: [ { kind: "GOVERNOR", maxSelections: 1, candidates: [{candidateId, number, name, party, photoUrl}], noVoteOption: true }, { kind: "COUNCIL", maxSelections: <seatCount>, candidates: [...], noVoteOption: true } ], step: { current: 1, total: 4 } }, meta }`
- **Errors**: 422 POLL_CLOSED (หีบยังไม่เปิด/ปิดแล้ว), 404 NOT_FOUND (ไม่มี election active)

### POST /api/v1/ballot/selections
- **Description**: บันทึกตัวเลือกชั่วคราว (draft) — ตรวจกติกาเบื้องต้น (US-008)
- **Request**: `{ electionId, selections: [ { kind: "GOVERNOR"|"COUNCIL", candidateIds: string[], noVote: boolean } ] }`
- **Response 200**: `{ data: { ballotSessionId, saved: true, step: { current: 2, total: 4 } }, meta }`
- **Errors**: 422 INVALID_SELECTION (เกินจำนวน/เลือกพร้อม noVote), 409 BALLOT_ALREADY_CONFIRMED

### GET /api/v1/ballot/review?electionId={id}
- **Description**: สรุปตัวเลือกก่อนยืนยัน (US-008)
- **Response 200**: `{ data: { ballotSessionId, summary: [ { kind, chosen: [{candidateId, number, name}] | "NO_VOTE" } ], step: { current: 3, total: 4 } }, meta }`

### POST /api/v1/ballot/confirm
- **Description**: ยืนยันส่งบัตร — re-check หีบเปิด, validate, seal, publish `voting.ballot.confirmed`, ออก receipt (US-008/009)
- **Request**: `{ electionId }`
- **Response 201**: `{ data: { ballotSessionId, status: "CONFIRMED", receipt: { trackingId, confirmedAt }, step: { current: 4, total: 4 } }, meta }`
- **Errors**:
  - 422 POLL_CLOSED (หีบปิดระหว่างกรอก)
  - 422 INVALID_SELECTION
  - 409 BALLOT_ALREADY_CONFIRMED (ยืนยันแล้ว — idempotent: คืน receipt เดิม)
  - 422 NO_SELECTION_PENDING (ยังไม่มี draft)

### GET /api/v1/ballot/receipt?electionId={id}
- **Description**: ดู voting receipt ของตน (US-009)
- **Response 200**: `{ data: { trackingId, confirmedAt }, meta }` *(ไม่มีเนื้อหาบัตร — secrecy)*
- **Errors**: 404 NOT_FOUND (ยังไม่ได้ยืนยัน)

## Error Mapping เพิ่มเติม (unit-specific)
| Error | HTTP | code |
|-------|------|------|
| PollClosedError | 422 | POLL_CLOSED |
| InvalidSelectionError | 422 | INVALID_SELECTION |
| BallotAlreadyConfirmedError | 409 | BALLOT_ALREADY_CONFIRMED |
| NoSelectionPendingError | 422 | NO_SELECTION_PENDING |

> mapping พื้นฐาน (validation/unauthorized/forbidden/dependency) ใช้ตาม foundation GlobalExceptionFilter (additive code→status เหมือน identity-auth/voter-registration). BALLOT_ALREADY_CONFIRMED เป็น idempotent — คืน receipt เดิมแทนการ error เมื่อเหมาะสม
