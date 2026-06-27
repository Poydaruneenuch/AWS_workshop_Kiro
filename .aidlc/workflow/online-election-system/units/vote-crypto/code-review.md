# Code Review — Unit: vote-crypto

## Review Summary
- **Date**: 2026-06-26
- **Scope**: vote-crypto unit (packages/crypto ballot primitives + apps/api/src/modules/vote-crypto/** + cross-unit wiring) vs design specs (US-011, US-012)
- **Files reviewed**: ~40 (crypto primitives, domain, application, infrastructure, interface, module wiring, tests)
- **Findings**: 🔴 Critical 0 · 🟡 Major 4 · 🟢 Minor 2 · 💡 Suggestion 2
- **Design compliance**: ✅ Strong — Clean Architecture boundaries held (domain/application pure, infra adapters), no identity column (verified by schema gate), append-only enforced at DB, idempotent submission, fail-closed verify-before-append, event/audit carry no identity/ciphertext
- **Test coverage**: ✅ Excellent — crypto 95 (PBT P-VC2/3/4), api unit 60, PBT P-VC1/P-VC2/P-VC4, integration 6 (Testcontainers, incl. append-only + no-identity gate), e2e 3
- **Overall**: Solid, secure, well-tested implementation of the in-scope stories. All Major findings are scalability / forward-compatibility concerns (counting-results integration, 500k NFR) rather than in-scope bugs — most tie to the documented interim-encryption Risk #2.

---

## 🟡 Major

### CODE-MJ-1 — Domain event publish is not atomic with the log append (event-loss window)
- **File**: `apps/api/src/modules/vote-crypto/application/use-cases/submit-encrypted-vote.ts` (steps 4→6a)
- **Category**: Correctness / reliability (transactional outbox)
- **Description**: `appendAtomic(vote)` commits in its own `$transaction`; `eventBus.publish(crypto.vote.submitted)` runs AFTER that commit, outside the transaction. A crash between commit and publish loses the event → voter-registration never marks "ใช้สิทธิ์แล้ว" while the encrypted vote IS in the log. The foundation mandate is a transactional outbox (outbox row written atomically with the business write).
- **Fix**: Write the outbox event inside the same transaction as the vote+log insert (pass an outbox writer into `appendAtomic`, or wrap append+publish in the foundation `UnitOfWork`). 
- **Impact**: At-least-once delivery guarantee is weakened on the vote hot path.
- **Note**: This mirrors the existing sibling pattern (ballot-voting `ConfirmBallot` publishes post-save too) — consider a codebase-wide fix rather than vote-crypto-only.

### CODE-MJ-2 — Single global advisory lock serializes every vote submission (throughput bottleneck)
- **File**: `apps/api/src/modules/vote-crypto/infrastructure/persistence/prisma-encrypted-vote-log.repository.ts` (`VOTE_LOG_LOCK_KEY`, `appendAtomic`)
- **Category**: Performance / scalability
- **Description**: All appends contend on one fixed `pg_advisory_xact_lock(0x766f7465)` to keep the single global hash chain gap-free. Every encrypted-vote write is therefore fully serialized system-wide — directly at odds with the NFR (500k+ concurrent, voting transaction < 5s).
- **Fix**: Shard the immutable log (e.g. per-election or per-district chains, each with its own lock + Merkle tree), or use an append-friendly sequencing strategy (DB sequence + periodic Merkle checkpointing) instead of a global serializing lock.
- **Impact**: Vote submission throughput is capped by a single serialization point under election-day load.

### CODE-MJ-3 — Interim encoding stores candidate numbers, not per-candidate 0/1 — breaks the homomorphic tally ElGamal was chosen for
- **File**: `apps/api/src/modules/vote-crypto/infrastructure/ballot-handoff/vote-crypto-ballot-confirmation-consumer.ts` (`encodeGovernor`/`encodeCouncil`/`encodeCandidate`)
- **Category**: Design compliance / forward-compat (counting-results)
- **Description**: D3-1 chose exponential ElGamal specifically to enable homomorphic tally + threshold decryption at counting-results. The interim encoding encrypts a candidate *number* (1..255) in the exponent; homomorphically adding candidate-number ciphertexts is meaningless for counting. counting-results will be unable to tally homomorphically from this encoding.
- **Fix**: When client-side E2E lands (Risk #2), encode each candidate option as a separate 0/1 ciphertext (an indicator vector) with a sum proof ≤ maxSelections; counting then homomorphically sums per-option. Document this contract for counting-results now.
- **Impact**: Downstream tally design depends on an encoding this interim path does not provide. Documented as Risk #2, but the specific incompatibility should be explicit before counting-results design.

### CODE-MJ-4 — US-015 individual verifiability not wired: receipt trackingId ≠ voteToken
- **Files**: `vote-crypto-ballot-confirmation-consumer.ts` (`deriveVoteToken`) + ballot-voting `domain/value-objects/tracking-identifier.ts` (`generate()`)
- **Category**: Correctness / forward-compat
- **Description**: The voter's receipt `trackingId` is an independent random value (ballot-voting `TrackingIdentifier.generate()`), while vote-crypto's bulletin locator is `voteToken = HMAC(pepper, ballotSessionId)`. They are unrelated and no mapping is stored (correct for unlinkability), so a voter holding only the receipt `trackingId` cannot locate their encrypted vote. `GetInclusionProof` keys on `voteToken`, which voters never receive → US-015 is not actually reachable end-to-end.
- **Fix**: Make the receipt locator and the bulletin locator the same opaque value: have vote-crypto return its `voteToken` through the confirm hand-off and have ballot-voting use it as the receipt `trackingId` (the design's stated intent). Preserve unlinkability by keeping it derived/anonymous and storing no token↔voter map.
- **Impact**: The "enables US-015" claim in design.md/components.md is not satisfied by the current wiring.

---

## 🟢 Minor

### CODE-MN-1 — Per-election reads are unbounded (load-all tokens + `IN (...)`, full in-memory Merkle)
- **File**: `prisma-encrypted-vote-log.repository.ts` (`electionVoteTokens`, `listEntries`, `getMerkleRoot`)
- **Category**: Performance
- **Description**: `listEntries(electionId)` loads every voteToken for the election then issues `immutableLogEntry.findMany({ voteToken: { in: tokens } })`; `getMerkleRoot` loads ALL entries into memory to rebuild the root. For millions of votes this is an unbounded query + large memory build.
- **Fix**: Add `electionId` to `ImmutableLogEntry` (or a join table) for indexed range reads; build/persist Merkle roots incrementally via `LogCheckpoint` rather than recomputing from the full set. (Counting is offline/post-close, so lower urgency than MJ-2.)

### CODE-MN-2 — `encodeCandidate` collisions in `[1,255]`
- **File**: `vote-crypto-ballot-confirmation-consumer.ts` (`encodeCandidate`)
- **Category**: Correctness (interim)
- **Description**: `sha256(id) mod 255 + 1` maps candidates into 255 values; collisions become likely beyond ~19 candidates (birthday bound), so distinct candidates can encode to the same plaintext. Interim only, but undermines per-candidate distinguishability.
- **Fix**: Use the indicator-vector encoding from MJ-3 (no candidate→integer hashing), or map candidate ids to a contiguous registry index when real candidate data is available.

---

## 💡 Suggestions

### CODE-SG-1 — Validate `sealed.sealedAt` before `new Date(...)`
- **File**: `vote-crypto-ballot-confirmation-consumer.ts` (step 4)
- A malformed `sealedAt` yields an `Invalid Date` silently propagated as `submittedAt`. Guard and fall back to `clock.now()` (the use case already defaults when undefined).

### CODE-SG-2 — Make `ALLOWED_MAX`/scheme params part of the published key contract
- The `allowed` set (`[0..255]`) is hard-coded in the consumer while the client/E2E path will need the same parameters. Expose encoding params via `GET /votes/encryption-key` so client and server agree (prepares for Risk #2 client-side E2E).

---

## Design Compliance Summary
| Design artifact | Status | Notes |
|---|---|---|
| components.md | ✅ | 5 components present, layering correct; EncryptedVoteReaderPort + BallotConfirmationConsumer provided as specified |
| data-model.md | ✅ | 3 entities; EncryptedVote has NO identity column (gate-tested); append-only triggers on ImmutableLogEntry + LogCheckpoint |
| api-spec.md | ✅ | GET /votes/encryption-key implemented; submission via confirm hand-off (no public POST), per spec; `crypto.vote.submitted { voteToken, occurredAt }` |
| correctness.md | ✅ | P-VC1/P-VC2/P-VC3/P-VC4 all implemented and passing |
| Unlinkability (US-012) | ✅ | No identity stored; one-way anonymous token; event/audit identity-free |
| Homomorphic/verifiability (forward) | ⚠️ | MJ-3 (encoding) + MJ-4 (receipt locator) affect counting-results/US-015 integration |

## Test Coverage Summary
| Area | Coverage |
|---|---|
| crypto primitives | ✅ 95 tests, ≥95% (PBT P-VC2/3/4) |
| domain | ✅ unit + PBT P-VC1/P-VC2/P-VC4 |
| application | ✅ 14 unit (verify-reject, idempotent replay, key-unavailable) |
| infrastructure | ✅ unit (key-provider, consumer, cache) + integration 6 (idempotency, atomic append, append-only enforced, no-identity gate) |
| interface/e2e | ✅ encryption-key 200/401, full confirm→log path, unlinkability assertion |

## Missing Tests
- A test asserting the outbox event is persisted atomically with the append (would surface MJ-1).
- A concurrency/throughput test exercising the global lock under parallel appends (would surface MJ-2).

## Recommendations
- **Must fix (before counting-results design)**: CODE-MJ-3, CODE-MJ-4 — these define the contract counting-results + US-015 depend on; resolve the encoding + receipt-locator now to avoid rework.
- **Should fix (before production / load)**: CODE-MJ-1 (outbox atomicity, ideally codebase-wide), CODE-MJ-2 (log sharding for the 500k NFR), CODE-MN-1.
- **Consider**: CODE-MN-2, CODE-SG-1, CODE-SG-2 — most resolve naturally when the client-side E2E indicator-vector encoding (Risk #2) replaces the interim server-side scheme.
