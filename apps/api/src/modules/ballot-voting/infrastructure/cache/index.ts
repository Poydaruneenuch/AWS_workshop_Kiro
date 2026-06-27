/**
 * ballot-voting cache infrastructure
 * (`modules/ballot-voting/infrastructure/cache`).
 *
 * Short-TTL (~15 min) Redis store of a voter's draft selections (US-008, D3-2),
 * backed by the foundation `CacheStore`. Wire at the composition root via the
 * {@link BALLOT_DRAFT_STORE} token.
 */
export {
  RedisBallotDraftStore,
  DEFAULT_DRAFT_TTL_SECONDS,
  DRAFT_KEY_PREFIX,
  type RedisBallotDraftStoreOptions,
} from "./redis-ballot-draft-store";
export { BALLOT_DRAFT_STORE } from "./cache.tokens";
