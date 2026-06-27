/**
 * StubElectionKeyProvider — DEV / STUB ONLY implementation of
 * {@link ElectionKeyProviderPort} (Wave 5, decision D3-8).
 *
 * Deterministically derives an exponential-ElGamal keypair per `electionId` so
 * the SAME election always yields the SAME public key (and dev/tests can
 * reproduce the secret key to decrypt for counting / assertions). The seed is
 * `sha256("vote-crypto/dev-election-key/" + electionId)`, fed to the pure
 * `@election/crypto` {@link keygen}; the resulting public point is published as
 * compressed hex (`scheme = "exponential-elgamal"`, `curve = "secp256k1"`).
 *
 * ⚠️ DEV / STUB ONLY — NOT FOR PRODUCTION. The secret key is derivable by anyone
 * who knows `electionId`, which defeats ballot secrecy. This adapter exists only
 * so the vote-crypto flow is end-to-end runnable before the real key material is
 * available. It MUST be replaced by the threshold key published by
 * counting-results / the trustees' admin ceremony (D3-8), where no single party
 * ever holds the full secret. {@link deriveKeyPair} (the secret-bearing escape
 * hatch) exists ONLY for dev fixtures / contract tests.
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link ElectionKeyProviderPort} interface. (This stub is
 * in fact pure, but it lives in infrastructure because it is a swappable
 * adapter, not a domain rule.)
 */
import {
  type ElGamalKeyPair,
  keygen,
  serializePublicKey,
  sha256,
} from "@election/crypto";

import type {
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
} from "../../application";

/** Encryption scheme identifier published by this provider. */
export const STUB_SCHEME = "exponential-elgamal";

/** Elliptic curve identifier published by this provider. */
export const STUB_CURVE = "secp256k1";

/** Domain-separation prefix for the deterministic dev key seed. */
export const STUB_KEY_SEED_PREFIX = "vote-crypto/dev-election-key/";

export class StubElectionKeyProvider implements ElectionKeyProviderPort {
  /**
   * Deterministically derives the dev ElGamal keypair for `electionId`.
   *
   * ⚠️ DEV / STUB ONLY — exposes the SECRET key. Intended solely for dev
   * fixtures and contract tests (e.g. decrypting a vote to assert encoding).
   * Production key material comes from threshold trustees (D3-8), never here.
   */
  static deriveKeyPair(electionId: string): ElGamalKeyPair {
    const seed = sha256(
      new TextEncoder().encode(`${STUB_KEY_SEED_PREFIX}${electionId}`),
    );
    return keygen(seed);
  }

  /**
   * {@inheritDoc ElectionKeyProviderPort.getElectionPublicKey}
   *
   * Always resolves a (deterministic, dev) key — this stub has a key for every
   * election. The real provider returns `null` when no threshold key is
   * published yet.
   */
  async getElectionPublicKey(
    electionId: string,
  ): Promise<ElectionPublicKeyView | null> {
    const { pk } = StubElectionKeyProvider.deriveKeyPair(electionId);
    return {
      electionId,
      publicKeyHex: serializePublicKey(pk),
      scheme: STUB_SCHEME,
      curve: STUB_CURVE,
    };
  }
}
