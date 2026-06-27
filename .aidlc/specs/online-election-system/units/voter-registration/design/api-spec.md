# API Specification — Unit: voter-registration

## Overview
- **Style**: REST (สืบทอด convention จาก foundation: envelope `{ data, meta }`, error `{ error: { code, message, details, requestId } }`)
- **Base**: `/api/v1/voter`
- **Auth**: eligibility/registration ต้องผ่าน session ของผู้ลงคะแนน (Digital ID จาก identity-auth); admin reconcile ต้องเป็น `EC_ADMIN`

## Endpoints

### POST /api/v1/voter/eligibility/check
- **Description**: ตรวจสอบสิทธิเลือกตั้งจากทะเบียนราษฎร์ (US-001)
- **Auth**: authenticated voter (หรือ pre-registration session)
- **Request**: `{ nationalId }` *(ใช้คำนวณ hash; ไม่ถูกเก็บดิบ)*
- **Response 200**: `{ data: { eligible: true, districtCode }, meta }`
- **Response 200 (ไม่ผ่าน)**: `{ data: { eligible: false, reasons: ["UNDER_AGE" | "NOT_IN_BKK" | "REVOKED"] }, meta }` *(ไม่เปิดเผย PII เกินจำเป็น — AC US-001.2)*
- **Errors**: 503 DEPENDENCY_UNAVAILABLE (ทะเบียนราษฎร์ไม่พร้อม)

### POST /api/v1/voter/registrations
- **Description**: ลงทะเบียนใช้สิทธิ์แบบ online ล่วงหน้า (US-002)
- **Auth**: authenticated voter (Digital ID verified)
- **Request**: `{ electionId }`
- **Response 201**: `{ data: { registrationId, status: "REGISTERED", confirmationRef, districtCode }, meta }`
- **Errors**:
  - 403 FORBIDDEN — ไม่ผ่าน eligibility (`NotEligibleError`)
  - 409 CONFLICT — ลงทะเบียนซ้ำ (`AlreadyRegisteredError`)
  - 422 REGISTRATION_CLOSED — พ้นกำหนดช่วงลงทะเบียน (`RegistrationClosedError`, AC US-002.2)

### GET /api/v1/voter/registrations/me
- **Description**: ดูสถานะการลงทะเบียน/การใช้สิทธิ์ของตน
- **Auth**: authenticated voter
- **Response 200**: `{ data: { registration: { status, districtCode } | null, voteCast: { state, channel } | null }, meta }`

### POST /api/v1/voter/admin/reconcile
- **Description**: สั่ง reconcile รายการ PENDING_RECONCILIATION แบบ manual (US-004, D3-5)
- **Auth**: `EC_ADMIN` (RolesGuard)
- **Request**: `{ electionId? }` *(ไม่ระบุ = ทุก election)*
- **Response 200**: `{ data: { scanned, reconciled, duplicatesDetected }, meta }`
- **Side-effect**: DUPLICATE_DETECTED → AuditWriter + alert

## Internal Contract (ไม่ใช่ HTTP — sync port สำหรับ ballot-voting ภายหลัง)
| Port | Method | ใช้ทำอะไร |
|------|--------|-----------|
| `DoubleVoteCheckPort` | `checkAllowed(voterId, electionId)` | ตรวจ real-time กับคูหากลาง (timeout 2s) → `ALLOWED` / `REJECTED_BOOTH` / `FALLBACK_PENDING` (US-003/004) |

## Error Mapping เพิ่มเติม (unit-specific)
| Error | HTTP | code |
|-------|------|------|
| NotEligibleError | 403 | NOT_ELIGIBLE |
| AlreadyRegisteredError | 409 | ALREADY_REGISTERED |
| RegistrationClosedError | 422 | REGISTRATION_CLOSED |
| AlreadyVotedError | 409 | ALREADY_VOTED |

> mapping พื้นฐานอื่น ๆ (validation/unauthorized/dependency/forbidden) ใช้ตาม foundation GlobalExceptionFilter. การ timeout ของคูหากลาง **ไม่** ถูก map เป็น error ให้ผู้ใช้ — เข้าสู่ fallback (pending) ตาม US-004
