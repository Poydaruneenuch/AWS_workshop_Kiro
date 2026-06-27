# API Specification — Unit: foundation

## Overview
- **API Style**: REST + OpenAPI 3.1
- **Base URL**: `/api/v1`
- **Auth Method**: OAuth 2.0 / OIDC (ThaiD/NDID) → internal JWT (Bearer) ; RBAC ตาม role claim
- **Scope ของ foundation**: นิยาม **convention กลาง** ที่ทุก unit ต้องใช้ (envelope, error, auth, pagination, versioning). Endpoint เชิง business จะถูกนิยามในเฟส design ของแต่ละ unit

## Conventions

### Response Envelope (interface layer interceptor)
```json
{
  "data": { },
  "meta": { "requestId": "uuid", "timestamp": "ISO-8601" }
}
```
รายการแบบแบ่งหน้า:
```json
{
  "data": [ ],
  "meta": { "requestId": "uuid", "page": 1, "pageSize": 20, "total": 134 }
}
```

### Pagination / Filtering / Sorting
- Pagination: `?page=1&pageSize=20` (pageSize สูงสุด 100)
- Filtering: `?filter[field]=value`
- Sorting: `?sort=field` หรือ `?sort=-field` (นำหน้าด้วย `-` = desc)

### Versioning
- URI versioning: `/api/v1/...`

### Rate Limiting
- ต่อ IP และต่อ user (token bucket ใน Redis). ส่งคืน `429` พร้อม header `Retry-After`

### Error Format (global exception filter)
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "ข้อความอ่านได้สำหรับผู้ใช้",
    "details": [ { "field": "districtCode", "issue": "required" } ],
    "requestId": "uuid"
  }
}
```
- มาตรฐาน HTTP status: 400 (validation), 401 (unauthenticated), 403 (forbidden/role), 404, 409 (conflict เช่น ลงคะแนนซ้ำ), 422, 429, 500, 503 (external dependency unavailable)
- `code` มาจาก AppError hierarchy (domain layer กำหนด semantic code; interface layer map เป็น HTTP)

### AppError → HTTP mapping (foundation)
| AppError | HTTP | code |
|----------|------|------|
| ValidationError | 400 | VALIDATION_ERROR |
| UnauthorizedError | 401 | UNAUTHENTICATED |
| ForbiddenError | 403 | FORBIDDEN |
| NotFoundError | 404 | NOT_FOUND |
| ConflictError | 409 | CONFLICT |
| DependencyUnavailableError | 503 | DEPENDENCY_UNAVAILABLE |
| (uncaught) | 500 | INTERNAL_ERROR |

## Foundation Endpoints (cross-cutting only)

### GET /api/v1/health
- **Description**: health check (liveness/readiness) — ใช้โดย load balancer/observability
- **Auth**: none (public)
- **Response 200**:
```json
{ "data": { "status": "ok", "db": "ok", "redis": "ok" }, "meta": { "requestId": "uuid", "timestamp": "..." } }
```
- **Errors**: 503 DEPENDENCY_UNAVAILABLE (เมื่อ db/redis ไม่พร้อม)

### GET /api/v1/auth/me
- **Description**: คืนข้อมูล session/role ปัจจุบันจาก JWT
- **Auth**: Bearer JWT
- **Response 200**:
```json
{ "data": { "subject": "oidc-sub", "role": "EC_ADMIN" }, "meta": { } }
```
- **Errors**: 401 UNAUTHENTICATED

> OIDC callback / token exchange endpoints จะถูกออกแบบรายละเอียดใน unit identity-auth โดยใช้ convention auth ที่ foundation กำหนดที่นี่
