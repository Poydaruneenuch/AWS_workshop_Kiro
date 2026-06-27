/**
 * Dependency-injection tokens for the counting-results key-lifecycle
 * infrastructure (`modules/counting-results/infrastructure/key-lifecycle`).
 *
 * The composition root (Wave 6 / Phase 6) binds these to the single
 * {@link TrustedDealerKeyLifecycle} instance:
 *   - {@link ELECTION_KEY_LIFECYCLE} — consumed by counting-results' use cases
 *     (SubmitDecryptionKeyShare / TallyVotes) via the `ElectionKeyLifecyclePort`.
 *   - {@link COUNTING_ELECTION_KEY_PROVIDER} — the `ElectionKeyProviderPort`
 *     counting-results PROVIDES; the app root aliases vote-crypto's
 *     `ELECTION_KEY_PROVIDER` token to it (`useExisting`), replacing the dev
 *     `StubElectionKeyProvider` (D3-3).
 *   - {@link ELECTION_THRESHOLD_KEY_STORE} — the persistence seam the lifecycle
 *     writes/reads threshold-key rows through (PrismaElectionThresholdKeyStore).
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the vote-crypto / ballot-voting / election-admin token convention).
 */

/** Token bound to the `ElectionKeyLifecyclePort` impl (TrustedDealerKeyLifecycle). */
export const ELECTION_KEY_LIFECYCLE = Symbol.for(
  "election.countingResults.electionKeyLifecycle",
);

/**
 * Token bound to counting-results' `ElectionKeyProviderPort` impl
 * (TrustedDealerKeyLifecycle). The app root aliases vote-crypto's
 * `ELECTION_KEY_PROVIDER` to this (replaces the dev stub, D3-3).
 */
export const COUNTING_ELECTION_KEY_PROVIDER = Symbol.for(
  "election.countingResults.electionKeyProvider",
);

/** Token bound to the `ElectionThresholdKeyStore` impl (PrismaElectionThresholdKeyStore). */
export const ELECTION_THRESHOLD_KEY_STORE = Symbol.for(
  "election.countingResults.electionThresholdKeyStore",
);
