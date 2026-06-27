/**
 * vote-crypto key-provider infrastructure
 * (`modules/vote-crypto/infrastructure/key-provider`).
 *
 * Supplies the election public key the client uses for end-to-end ballot
 * encryption (US-011) and the server uses to verify proofs before append
 * (P-VC4). For Wave 5 this is the deterministic dev {@link StubElectionKeyProvider}
 * (D3-8) — replaced later by the trustees' threshold key. Wire at the
 * composition root via the {@link ELECTION_KEY_PROVIDER} token.
 */
export {
  StubElectionKeyProvider,
  STUB_SCHEME,
  STUB_CURVE,
  STUB_KEY_SEED_PREFIX,
} from "./stub-election-key-provider";
export { ELECTION_KEY_PROVIDER } from "./key-provider.tokens";
