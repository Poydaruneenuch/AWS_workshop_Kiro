# Non-Functional Requirements & Infrastructure — Unit: foundation

> Foundation กำหนด baseline NFR ระดับระบบ. NFR เฉพาะ flow (เช่น voting transaction < 5s) จะถูกตรวจในเฟส design ของ unit ที่เกี่ยวข้อง

---

## Performance
- **Response Time**: API ทั่วไป < 300ms p95; voting transaction < 5s (เป้าระบบ)
- **Throughput**: ออกแบบรองรับ peak วันเลือกตั้ง (burst สูง)
- **Concurrent Users**: เป้า > 500,000 concurrent

## Scalability
- **Horizontal Scaling**: stateless API containers (ECS/EKS) auto-scale ตาม CPU/req; session/cache อยู่ Redis
- **Database Scaling**: read replicas + connection pooling (PgBouncer); partition ตารางปริมาณสูง (encrypted vote log, audit)
- **Data Growth**: vote log + audit เป็น append-only ปริมาณสูงช่วงวันเลือกตั้ง — วางแผน partition/archival

## Security
- **Authentication**: OAuth 2.0 / OIDC (ThaiD/NDID) + internal JWT
- **Authorization**: RBAC (VOTER, EC_ADMIN, OBSERVER, PUBLIC)
- **Encryption**: at rest (KMS-managed keys) + in transit (TLS 1.2+); E2E ballot encryption (ออกแบบใน vote-crypto)
- **Compliance**: PDPA; กรอบ พ.ร.บ. เลือกตั้ง + การรับรอง กกต.
- **Secret Management**: AWS Secrets Manager + Parameter Store
- **อื่น ๆ**: ballot secrecy/unlinkability, DDoS protection (rate limit + WAF), security audit โดยหน่วยงานอิสระ

**Roles & Permissions**:
| Role | Permissions |
|------|-------------|
| VOTER | ลงทะเบียน, ยืนยันตัวตน, ลงคะแนน, verify vote ตน |
| EC_ADMIN | จัดการ election, เปิด-ปิดหีบ, monitor, emergency, trigger นับคะแนน |
| OBSERVER | read-only: bulletin board, audit trail, verify tally |
| PUBLIC | ดู public dashboard (ผล real-time) |

## Availability & Reliability
- **Uptime SLA**: 99.99% (วันเลือกตั้ง)
- **RPO**: ~0 (zero vote loss) — synchronous durable write + replication
- **RTO**: failover < 30s
- **Backup**: snapshot สม่ำเสมอ + PITR; geographic redundancy (multi-AZ/region)
- **Health Check**: `/api/v1/health` (liveness/readiness) ทุก ~10s

## Infrastructure

### Compute
| Component | Service | Configuration |
|-----------|---------|---------------|
| API (NestJS) | ECS/EKS | stateless, auto-scale, multi-AZ |
| Web (Next.js SSR) | ECS/EKS หรือ edge | auto-scale |
| Outbox dispatcher | ECS task | background worker |

### Storage
| Data Type | Service | Configuration |
|-----------|---------|---------------|
| Relational | RDS PostgreSQL | Multi-AZ, read replicas |
| Cache/session/rate-limit | ElastiCache Redis | cluster mode |
| Secrets/keys | Secrets Manager + KMS | rotation |

### Networking
| Component | Service | Configuration |
|-----------|---------|---------------|
| Ingress | ALB + WAF | TLS termination, rate limit |
| CDN | CloudFront | static + public dashboard cache |

## Caching
| Data | Technology | TTL | Invalidation |
|------|-----------|-----|--------------|
| Session/role | Redis | session lifetime | logout/expiry |
| Public results | Redis/CDN | สั้น (real-time) | on results update event |
| Rate-limit counters | Redis | window-based | TTL |

## Data Management
- **Migration Tool**: Prisma Migrate
- **Retention**: audit/vote log เก็บตามกรอบกฎหมายเลือกตั้ง
- **Archival**: ย้าย partition เก่าหลังรับรองผล
- **Deletion**: append-only สำหรับ audit/vote (ห้ามลบ); ข้อมูลส่วนบุคคลตาม PDPA

## Observability
| Concern | Tool | Configuration |
|---------|------|---------------|
| Logging | CloudWatch (Pino JSON) | correlation id, retention ตามนโยบาย |
| Metrics | CloudWatch Metrics | turnout, latency, error rate, saturation |
| Tracing | AWS X-Ray | sampling ปรับตามโหลด |
| Alerting | CloudWatch Alarms | error rate, latency, dependency health |

## CI/CD & Deployment
- **Deploy Strategy**: [Deferred — D3-12] เริ่มแบบ manual; เพิ่ม Blue-Green/Rolling + AWS CDK ในเฟส deploy
- **Rollback**: manual ในช่วงแรก (กำหนดเป็นอัตโนมัติภายหลัง)

| Environment | Trigger | URL |
|-------------|---------|-----|
| Development | manual | placeholder |
| Staging | manual | placeholder |
| Production | manual approval | placeholder |
