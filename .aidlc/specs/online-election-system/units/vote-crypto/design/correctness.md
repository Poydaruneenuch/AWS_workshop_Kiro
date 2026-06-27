# Correctness Properties — Unit: vote-crypto

## Overview
**PBT Framework**: fast-check (Vitest pbt project) — reuse จาก foundation. Properties ทดสอบ pure logic ใน `packages/crypto` + domain services (`BallotEncryptionVerifier`, `ImmutableLogChain`, projection ของ EncryptedVote/event) — ไม่แตะ DB/network. นี่คือ unit security-critical ที่สุด → ใช้ Hybrid **TDD** (เขียน property ก่อน implement crypto domain)

---

## P-VC1: Unlinkability (แยก identity ออกจาก vote)
**Validates**: US-012.1, US-012.2
**Property**: สำหรับการ submit ใด ๆ — persisted `EncryptedVote` / `ImmutableLogEntry` และ event payload `crypto.vote.submitted` ที่ออกมา ต้อง **ไม่มี** field/ค่าใดที่อ้างถึง voterId, nationalId(Hash), ballotSessionId หรือ identity อื่น; มีเพียง `voteToken` (random opaque), ciphertext, proof, เวลา

```javascript
fc.assert(fc.property(
  voterIdentityArb,        // { voterId, nationalIdHash, ballotSessionId }
  plaintextBallotArb,
  (identity, ballot) => {
    const { encryptedVote, logEntry, event } = submitPure(identity, ballot, pk);
    const blob = JSON.stringify({ encryptedVote, logEntry, event });
    for (const secret of [identity.voterId, identity.nationalIdHash, identity.ballotSessionId]) {
      expect(blob).not.toContain(secret);            // ไม่มี identity รั่ว
    }
    expect(Object.keys(event).sort()).toEqual(["occurredAt", "voteToken"]);
  }
));
```
**Generators**: identity สุ่ม (UUID/hash), บัตรสุ่ม
**Edge cases**: districtCode ที่บังเอิญตรงรูปแบบ id, voteToken ที่ derive จาก randomness ไม่ขึ้นกับ identity

## P-VC2: Immutable-log integrity (append-only + tamper-evident)
**Validates**: US-011.3
**Property**: สำหรับลำดับ append ใด ๆ chain ที่สร้าง (`entryHash = hash(prevHash + leafHash)`) ต้อง verify ผ่าน; และการ **แก้/แทรก/ลบ** entry ใด ๆ ต้องทำให้ chain verification ล้มเหลวเสมอ (ตรวจจับได้); Merkle inclusion proof ของทุก leaf ที่อยู่ใน log ต้อง verify กับ root ที่เผยแพร่

```javascript
fc.assert(fc.property(
  fc.array(leafArb, { minLength: 1, maxLength: 200 }),
  fc.nat(),
  (leaves, tamperSeed) => {
    const chain = ImmutableLogChain.build(leaves);
    expect(ImmutableLogChain.verify(chain)).toBe(true);
    const root = Merkle.buildRoot(leaves.map(l => l.leafHash));
    for (const l of leaves) {
      expect(Merkle.verifyInclusion(l.leafHash, Merkle.inclusionProof(l.leafHash, ...), root)).toBe(true);
    }
    const tampered = tamper(chain, tamperSeed);          // แก้/แทรก/ลบ 1 จุด
    if (tampered.changed) expect(ImmutableLogChain.verify(tampered.chain)).toBe(false);
  }
));
```
**Edge cases**: log ความยาว 1, แก้ไข entry แรก/สุดท้าย/กลาง, ลบ entry, สลับลำดับ

## P-VC3: Encryption round-trip & no-plaintext-leak
**Validates**: US-011.1, US-011.2
**Property**: (ก) `decrypt(encrypt(m, pk, r), sk) == m` สำหรับ message ในช่วงที่อนุญาตและ randomness ใด ๆ; (ข) **homomorphic**: `decrypt(combine(encrypt(m1), encrypt(m2))) == m1 + m2` (รากฐาน tally ที่ counting); (ค) serialized ciphertext **ไม่มี** plaintext selection ปรากฏ

```javascript
fc.assert(fc.property(
  fc.nat({ max: 1 }), fc.nat({ max: 1 }),       // exponential ElGamal: เข้ารหัสค่า 0/1 ต่อผู้สมัคร
  fc.bigInt({ min: 1n }), fc.bigInt({ min: 1n }),
  (m1, m2, r1, r2) => {
    const { pk, sk } = ElGamal.keygen(seed);
    const c1 = ElGamal.encrypt(pk, m1, r1);
    const c2 = ElGamal.encrypt(pk, m2, r2);
    expect(ElGamal.decrypt(sk, c1)).toBe(m1);                       // round-trip
    expect(ElGamal.decrypt(sk, ElGamal.combineHomomorphic([c1, c2]))).toBe(m1 + m2);  // homomorphic
    expect(JSON.stringify(c1)).not.toContain(String(m1));          // no plaintext leak
  }
));
```
**Edge cases**: m=0 (ไม่เลือก/noVote), รวมหลาย ciphertext (tally ทั้งเขต), randomness ขอบเขตล่าง/บน

## P-VC4: ZK proof soundness & completeness
**Validates**: US-011 (well-formedness), enable universal verifiability
**Property**: **completeness** — ciphertext ที่เข้ารหัสจากบัตร valid (plaintext อยู่ในเซตที่อนุญาต) + proof ที่สร้างถูกต้อง ต้อง `verify == true` เสมอ; **soundness** — ciphertext ที่ encode ค่านอกเซต (เช่น เลือกเกิน maxSelections / ค่า ≠ {0,1}) ต้อง `verify == false` (ถูก `BallotEncryptionVerifier` ปฏิเสธ) — ด้วยความน่าจะเป็นที่ผ่านได้ต่ำมาก

```javascript
fc.assert(fc.property(
  validBallotArb,           // plaintext ในเซตที่อนุญาต
  invalidBallotArb,         // plaintext นอกเซต (เกินจำนวน/ค่าไม่ใช่ 0/1)
  (valid, invalid) => {
    const okProof = ChaumPedersen.prove(valid, pk);
    expect(BallotEncryptionVerifier.verify(ElGamal.encrypt(pk, valid), okProof, pk).isOk()).toBe(true);   // completeness
    const badProof = ChaumPedersen.prove(invalid, pk);
    expect(BallotEncryptionVerifier.verify(ElGamal.encrypt(pk, invalid), badProof, pk).isOk()).toBe(false); // soundness
  }
));
```
**Edge cases**: เลือก 0 คน (noVote — valid), เลือกพอดี maxSelections, เลือกเกิน 1 คน, ค่า encode ที่ไม่ใช่ {0,1}, proof ที่ถูกแก้ไข (tampered)

---

## Test Configuration
- **Tests per property**: 300 (P-VC3/P-VC4 อาจลดเป็น 100 เพราะ crypto ops หนัก)
- **Shrinking**: เปิด — log failing input + บันทึก counterexample
- **Run**: `pnpm test:pbt`
- **Organization**:
  ```
  packages/crypto/__tests__/elgamal.properties.spec.ts          (P-VC3)
  packages/crypto/__tests__/chaum-pedersen.properties.spec.ts   (P-VC4)
  packages/crypto/__tests__/merkle-chain.properties.spec.ts     (P-VC2 — Merkle/HashChain util)
  apps/api/src/modules/vote-crypto/domain/__tests__/unlinkability.properties.spec.ts   (P-VC1)
  apps/api/src/modules/vote-crypto/domain/__tests__/immutable-log.properties.spec.ts   (P-VC2 — domain chain)
  ```
