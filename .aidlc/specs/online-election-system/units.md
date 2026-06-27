# Units of Work

## Summary
- **Units**: 8 units — foundation, voter-registration, identity-auth, ballot-voting, vote-crypto, counting-results, election-admin, public-dashboard
- **Strategy**: Domain-Driven
- **Architecture**: Modular Monolith
- **Story Distribution**: voter-registration: 4, identity-auth: 2, ballot-voting: 4, vote-crypto: 2, counting-results: 3, election-admin: 3, public-dashboard: 3 (foundation: infra-only)
- **Key Dependencies**: ทุก unit → foundation; ballot-voting → identity-auth; vote-crypto → ballot-voting; counting-results → vote-crypto; public-dashboard → counting-results
- **Development Sequence**: Phase 1 = foundation → voter-registration/identity-auth → ballot-voting → vote-crypto → counting-results → admin → public-dashboard; Phase 2 = ส่วนขยาย admin + dashboard

## Overview
ระบบถูกแตกออกเป็น 8 units เพื่อการส่งมอบแบบ phased และแยกขอบเขตความรับผิดชอบให้ชัดเจน โดยเฉพาะส่วน security-critical (crypto, counting, audit)

**Strategy**: Domain-Driven
**Rationale**: แต่ละ functional area มี bounded context และ data ownership ชัดเจน ลดการ coupling และทำให้พัฒนา/ตรวจสอบส่วน critical ได้อิสระ ใช้ Modular Monolith เพื่อความง่ายในการ deploy และเหมาะกับทีมขนาดกลาง

---

## Unit 0: Foundation (Infrastructure)

**Purpose**: โครงสร้างพื้นฐานและ convention ที่ทุก domain unit ใช้ร่วมกัน
**Priority**: High
**Complexity**: High
**Stories**: None — infrastructure only
**Type**: Infrastructure

### Responsibilities
- Repository structure และ project scaffolding (modular monolith)
- Shared libraries: error handling, logging, validation, correlation ID
- RBAC/authentication scaffolding (voter / กกต. admin / observer / public)
- Communication contracts: API pattern, domain event schemas, event bus
- Database setup และ migration framework
- Cryptography primitives & key management scaffolding (สำหรับ vote-crypto, counting)
- Audit logging infrastructure (append-only) สำหรับ traceability ของทุก unit
- CI/CD base config, dev environment (Docker Compose)
- Shared kernel: domain entities ร่วม (Voter identity reference, District/เขต, Election reference)

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| (none) | — | Foundation ไม่มี upstream dependency |

---

## Unit 1: voter-registration

**Purpose**: ตรวจสอบสิทธิเลือกตั้ง, ลงทะเบียนใช้สิทธิ์ online ล่วงหน้า, และป้องกันการลงคะแนนซ้ำข้ามช่องทาง
**Priority**: High
**Complexity**: High
**Stories**: 4 stories — US-001, US-002, US-003, US-004

### Commands
| Command | Description | Actor |
|---------|-------------|-------|
| CheckEligibility | ตรวจสอบสิทธิ์จากทะเบียนราษฎร์ | User |
| RegisterOnlineVoting | ลงทะเบียนเลือกช่องทาง online | User |
| MarkVoteCast | บันทึกสถานะใช้สิทธิ์แล้ว + แจ้งคูหากลาง | System |
| ReconcilePendingVotes | กระทบยอดรายการ pending เมื่อคูหากลางกลับมา | System |

### Domain Model
**Aggregates**: VoterEligibility (root: EligibilityRecord), OnlineRegistration (root: Registration)
**Entities**: EligibilityRecord, Registration, VoteCastStatus
**Value Objects**: NationalID, DistrictCode(เขต), RegistrationWindow

### Domain Events
**Publishes**: VoterRegisteredOnline — เมื่อลงทะเบียน online สำเร็จ; VoteCastRecorded — เมื่อบันทึกว่าใช้สิทธิ์แล้ว
**Subscribes**: VoteSubmitted from vote-crypto — เพื่อบันทึกสถานะใช้สิทธิ์

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| foundation | API | shared infra, RBAC, event bus |
| (external) ทะเบียนราษฎร์ | API | ตรวจสอบสิทธิ์ |
| (external) ระบบคูหากลาง | API | real-time double-vote check + fallback |

---

## Unit 2: identity-auth

**Purpose**: ยืนยันตัวตนผู้ลงคะแนนด้วย Digital ID + OTP และจัดการ account lockout
**Priority**: High
**Complexity**: Medium
**Stories**: 2 stories — US-005, US-006

### Commands
| Command | Description | Actor |
|---------|-------------|-------|
| AuthenticateVoter | ยืนยันตัวตน Digital ID + OTP | User |
| LockAccount | ล็อกบัญชีเมื่อยืนยันผิดเกินกำหนด | System |

### Domain Model
**Aggregates**: AuthSession (root: Session)
**Entities**: Session, AuthAttempt, AccountLock
**Value Objects**: OTPChallenge, DigitalIdToken, AttemptCount

### Domain Events
**Publishes**: VoterAuthenticated — ยืนยันตัวตนสำเร็จ; AccountLocked — เมื่อล็อกบัญชี
**Subscribes**: (none)

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| foundation | API | RBAC/auth scaffolding, event bus |
| (external) ThaiD/NDID | API | Digital ID verification |

---

## Unit 3: ballot-voting

**Purpose**: แสดงบัตรเลือกผู้ว่าฯ/สก. ตามเขต, review & confirm, ออก receipt, รองรับ accessibility
**Priority**: High
**Complexity**: High
**Stories**: 4 stories — US-007, US-008, US-009, US-010

### Commands
| Command | Description | Actor |
|---------|-------------|-------|
| LoadBallot | โหลดบัตรตามเขตผู้ใช้ | System |
| SelectChoices | บันทึกตัวเลือกชั่วคราว | User |
| ReviewBallot | แสดงสรุปตัวเลือกก่อนยืนยัน | User |
| ConfirmBallot | ยืนยันส่งบัตร (ส่งต่อ vote-crypto) | User |
| IssueReceipt | ออก voting receipt | System |

### Domain Model
**Aggregates**: BallotSession (root: Ballot)
**Entities**: Ballot, BallotSelection, VotingReceipt
**Value Objects**: CandidateRef, NoVoteOption, TrackingIdentifier

### Domain Events
**Publishes**: BallotConfirmed — เมื่อผู้ใช้ยืนยันส่งบัตร; ReceiptIssued — เมื่อออก receipt
**Subscribes**: VoterAuthenticated from identity-auth — เพื่ออนุญาตเข้าหน้าลงคะแนน

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| foundation | API | shared infra, accessibility components |
| identity-auth | Event | ต้องยืนยันตัวตนก่อนลงคะแนน |
| election-admin | Data | ข้อมูลผู้สมัคร/เขต/ช่วงเวลาเปิดหีบ |

---

## Unit 4: vote-crypto

**Purpose**: เข้ารหัสบัตรแบบ end-to-end, รับประกัน unlinkability, จัดเก็บลง immutable append-only log
**Priority**: High
**Complexity**: High
**Stories**: 2 stories — US-011, US-012

### Commands
| Command | Description | Actor |
|---------|-------------|-------|
| EncryptVote | เข้ารหัสเนื้อหาบัตร (client-side) | User/System |
| SubmitEncryptedVote | บันทึก encrypted vote ลง immutable log | System |
| DecoupleIdentity | แยกสถานะใช้สิทธิ์ออกจากเนื้อหา vote | System |

### Domain Model
**Aggregates**: EncryptedVoteLog (root: EncryptedVote)
**Entities**: EncryptedVote, ImmutableLogEntry
**Value Objects**: Ciphertext, VoteToken (anonymous), CryptoProof

### Domain Events
**Publishes**: VoteSubmitted — เมื่อบันทึก encrypted vote สำเร็จ (consumed โดย voter-registration)
**Subscribes**: BallotConfirmed from ballot-voting — เพื่อรับบัตรที่ยืนยันแล้วมาเข้ารหัส/บันทึก

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| foundation | API | crypto primitives, key management, immutable log infra |
| ballot-voting | Event | รับ ballot ที่ยืนยันแล้ว |

---

## Unit 5: counting-results

**Purpose**: นับคะแนนด้วย threshold decryption หลังปิดหีบ, แสดงผลแยกตำแหน่ง/เขต, รองรับ individual + universal verifiability
**Priority**: High
**Complexity**: High
**Stories**: 3 stories — US-013, US-014, US-015

### Commands
| Command | Description | Actor |
|---------|-------------|-------|
| SubmitDecryptionKeyShare | ส่ง key share ของผู้ถือ key | กกต./Trustee |
| TallyVotes | ถอดรหัส + นับคะแนนเมื่อ key ครบ threshold | System |
| PublishResults | เผยแพร่ผลแยกตำแหน่ง/เขต | System |
| VerifyVoteInclusion | ให้ผู้ลงคะแนน verify vote ตนถูกนับ | User |

### Domain Model
**Aggregates**: TallySession (root: TallyResult)
**Entities**: TallyResult, KeyShare, DistrictResult(ผลรายเขต)
**Value Objects**: Threshold, VoteCount, VerificationProof

### Domain Events
**Publishes**: VotesTallied — เมื่อนับเสร็จ; ResultsPublished — เมื่อเผยแพร่ผล
**Subscribes**: PollClosed from election-admin — เพื่อเริ่มกระบวนการนับ

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| foundation | API | crypto/key management |
| vote-crypto | Data | อ่าน encrypted votes จาก immutable log |
| election-admin | Event | สัญญาณปิดหีบ |

---

## Unit 6: election-admin

**Purpose**: สร้าง/จัดการ election event, เขต, ผู้สมัคร, กำหนดเวลาเปิด-ปิดหีบ, monitor real-time + emergency controls
**Priority**: High
**Complexity**: High
**Stories**: 3 stories — US-019, US-020, US-021

### Commands
| Command | Description | Actor |
|---------|-------------|-------|
| CreateElectionEvent | สร้าง election + เขต + ผู้สมัคร | กกต. |
| ConfigurePollSchedule | ตั้งเวลาเปิด-ปิดหีบ | กกต. |
| OpenPoll / ClosePoll | เปิด/ปิดหีบ | System/กกต. |
| TriggerEmergencyControl | หยุดชั่วคราว/ขยายเวลา | กกต. |

### Domain Model
**Aggregates**: Election (root: Election), PollSchedule (root: Schedule)
**Entities**: Election, District(เขต), Candidate, Schedule, MonitorSnapshot
**Value Objects**: TimeWindow, SeatCount(จำนวน สก.), EmergencyAction

### Domain Events
**Publishes**: ElectionConfigured; PollOpened; PollClosed; EmergencyActionTaken
**Subscribes**: turnout/health metrics events (→ monitor dashboard)

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| foundation | API | RBAC (admin), monitoring infra |

---

## Unit 7: public-dashboard

**Purpose**: แสดงผลคะแนน real-time แก่สาธารณะ (Phase 1); แผนที่ กทม./เปรียบเทียบ/export (Phase 2)
**Priority**: Medium
**Complexity**: Medium
**Stories**: 3 stories — US-022, US-023, US-024

### Commands
| Command | Description | Actor |
|---------|-------------|-------|
| ViewLiveResults | ดูผล real-time (public, read-only) | Media/Public |
| ViewDistrictMap | ดูแผนที่แยกเขต (Phase 2) | Media |
| ExportResults | export ข้อมูล (Phase 2) | Media |

### Domain Model
**Aggregates**: DashboardView (root: ResultProjection)
**Entities**: ResultProjection, TurnoutStat, DistrictMapData
**Value Objects**: ExportFormat, ComparisonDataset

### Domain Events
**Publishes**: (none)
**Subscribes**: ResultsPublished from counting-results — เพื่ออัปเดต dashboard

### Dependencies
| Depends On | Type | Description |
|------------|------|-------------|
| foundation | API | public read-only access, caching |
| counting-results | Event/Data | ผลคะแนนสำหรับแสดง |

---

## Context Map

| Upstream | Downstream | Pattern |
|----------|------------|---------|
| foundation | ทุก unit | Shared Kernel |
| identity-auth | ballot-voting | Publisher/Subscriber |
| ballot-voting | vote-crypto | Customer/Supplier |
| vote-crypto | voter-registration | Publisher/Subscriber |
| vote-crypto | counting-results | Customer/Supplier |
| election-admin | counting-results | Publisher/Subscriber |
| election-admin | ballot-voting | Customer/Supplier |
| counting-results | public-dashboard | Publisher/Subscriber |
| (external) ทะเบียนราษฎร์ | voter-registration | Anti-Corruption Layer |
| (external) ThaiD/NDID | identity-auth | Anti-Corruption Layer |
| (external) ระบบคูหากลาง | voter-registration | Anti-Corruption Layer |

---

## Development Sequence

### Phase 1: Foundation
- [ ] Unit 0: foundation — โครงสร้างพื้นฐานร่วมที่ทุก unit ต้องใช้

### Phase 2: Identity & Registration
- [ ] Unit 1: voter-registration — เกตเข้าระบบ + กันลงคะแนนซ้ำ
- [ ] Unit 2: identity-auth — ยืนยันตัวตนก่อนลงคะแนน

### Phase 3: Voting & Cryptography
- [ ] Unit 3: ballot-voting — flow การลงคะแนน + receipt
- [ ] Unit 4: vote-crypto — เข้ารหัส + unlinkability + immutable log

### Phase 4: Counting
- [ ] Unit 5: counting-results — นับคะแนน + verifiability

### Phase 5: Administration
- [ ] Unit 6: election-admin — จัดการเลือกตั้ง + monitor + emergency

### Phase 6: Public Dashboard
- [ ] Unit 7: public-dashboard — ผล real-time (Phase 1); แผนที่/เปรียบเทียบ/export (Phase 2)
