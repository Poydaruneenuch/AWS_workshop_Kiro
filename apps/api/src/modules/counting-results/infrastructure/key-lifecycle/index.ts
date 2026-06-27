/**
 * counting-results/infrastructure/key-lifecycle — barrel.
 *
 * Exposes the interim trusted-dealer threshold-key adapter (implementing both
 * the `ElectionKeyLifecyclePort` consumed by counting-results AND the
 * `ElectionKeyProviderPort` provided to vote-crypto), its persistence seam, and
 * the DI tokens the composition root (Wave 6 / Phase 6) binds them to.
 *
 *   - TrustedDealerKeyLifecycle      → ElectionKeyLifecyclePort + ElectionKeyProviderPort
 *     (Shamir split; public key published; shares encrypted at rest via KMS)
 *   - PrismaElectionThresholdKeyStore → ElectionThresholdKeyStore (Prisma persistence seam)
 */
export {
  TrustedDealerKeyLifecycle,
  THRESHOLD_SCHEME,
  THRESHOLD_CURVE,
  type GenerateThresholdKeyRequest,
  type TrustedDealerKeyLifecycleDeps,
} from "./trusted-dealer-key-lifecycle";
export {
  PrismaElectionThresholdKeyStore,
  type ElectionThresholdKeyStore,
  type ElectionThresholdKeyRecord,
} from "./election-threshold-key.store";
export {
  ELECTION_KEY_LIFECYCLE,
  COUNTING_ELECTION_KEY_PROVIDER,
  ELECTION_THRESHOLD_KEY_STORE,
} from "./key-lifecycle.tokens";
