/**
 * Dependency-injection tokens for the voter-registration cache infrastructure
 * (`modules/voter-registration/infrastructure/cache`).
 *
 * The composition root binds {@link ELIGIBILITY_CACHE} to the concrete
 * {@link RedisEligibilityCache} so the application layer (CheckEligibility)
 * depends only on the abstract `EligibilityCachePort` — preserving the Clean
 * Architecture dependency rule.
 */

/** Token bound to an `EligibilityCachePort` implementation (RedisEligibilityCache). */
export const ELIGIBILITY_CACHE = Symbol.for(
  "election.voterRegistration.eligibilityCache",
);
