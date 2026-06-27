# API Specification — Unit: vote-crypto

## Overview
- **Style**: REST (สืบทอด convention จาก foundation: envelope `{ data, meta }`, error `{ error: { code, message, details, requestId } }`)
- **Base**: `/api/v1/votes`
- **Auth**: session JWT (role `VOTER`) ผ่าน foundation `AuthGuard`

## Endpoints

### GET /api/v1/votes/encryption-key?electionId={id}
- **Description**: คืน election public key + group params เพื่อให้ client (apps/web) เข้ารหัสบัตรแบบ end-to-end ก่อนส่ง (US-011.1)
- **Auth**: VOTER
- **Response 200**:
  ```json
  {
    "data": {
      "electionId": "…",
      "scheme": "exponential-elgamal",
      "curve": "secp256k1",
      "publicKey": "<hex>",
      "ballotEncoding": { "governor": { "maxSelections": 1 }, "council": { "maxSelections": 3 } }
    },
    "meta": {}
  }
  ```
- **Errors**: 404 NOT_FOUND (ไม่มี election active), 503 KEY_UNAVAILABLE (ElectionKeyProvider ยังไม่พร้อม)

## Internal Submission Path (ไม่ใช่ public endpoint)
การส่ง encrypted vote **ไม่เปิด** เป็น public endpoint แยก — ไหลผ่าน flow ของ ballot-voting เพื่อรักษา single voter-facing flow และผูกกับ session ที่ยืนยันแล้ว (D3-9):

```
POST /api/v1/ballot/confirm   (ballot-voting endpoint — ขยาย body)
Request: { electionId, encryptedVote: { ciphertext, proof } }
   └─ ballot-voting: re-check poll open, create BallotSession CONFIRMED
   └─ เรียก BallotConfirmationConsumerPort (vote-crypto impl) → SubmitEncryptedVote
          → verify proof → append EncryptedVote + ImmutableLogEntry → publish crypto.vote.submitted
          → return voteToken
   └─ ballot-voting: ออก VotingReceipt (trackingId = voteToken, opaque)
Response 201 (ballot-voting): { ballotSessionId, status: "CONFIRMED", receipt: { trackingId, confirmedAt } }
```

**Provided ports (สำหรับ unit อื่น — ไม่ใช่ HTTP)**:
| Port | Consumer | ใช้ทำอะไร |
|------|----------|-----------|
| `BallotConfirmationConsumerPort` (implement ของ ballot-voting) | ballot-voting | รับ ciphertext+proof จาก confirm flow |
| `EncryptedVoteReaderPort` (provide) | counting-results | อ่าน encrypted votes + Merkle proof สำหรับ threshold decryption/tally |

## Domain Events
| Event | Direction | Payload | Notes |
|-------|-----------|---------|-------|
| `voting.ballot.confirmed` | consume (จาก ballot-voting) | `{ ballotSessionId, districtCode, occurredAt }` | audit/observability (การ submit จริงผ่าน port handoff) |
| `crypto.vote.submitted` | publish | `{ voteToken, occurredAt }` | **ไม่มี identity/เนื้อหา** — consumed โดย voter-registration (mark "ใช้สิทธิ์แล้ว", US-012.2) |

> event name ตรงตาม foundation `integration.md` (`crypto.vote.submitted`)

## Error Mapping (unit-specific)
| Error | HTTP | code |
|-------|------|------|
| InvalidBallotProofError | 422 | INVALID_BALLOT_PROOF |
| MalformedCiphertextError | 422 | MALFORMED_CIPHERTEXT |
| DuplicateVoteSubmissionError | 409 | DUPLICATE_VOTE (idempotent: คืนผลเดิม) |
| IdentityLinkageDeniedError | 403 | IDENTITY_LINKAGE_DENIED (US-012.3 + audit) |
| ElectionKeyUnavailableError | 503 | KEY_UNAVAILABLE |

> mapping พื้นฐาน (validation/unauthorized/forbidden/dependency) ใช้ตาม foundation `GlobalExceptionFilter` (additive code→status เหมือน sibling units). DUPLICATE_VOTE เป็น idempotent — คืน voteToken เดิมแทน error เมื่อเหมาะสม
