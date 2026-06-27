/**
 * TrustedDealerKeyLifecycle — infrastructure adapter that OWNS an election's
 * threshold key (D3-3, interim trusted-dealer; components.md — Infrastructure,
 * design.md Risk #3). It implements BOTH consumed/provided key ports:
 *
 *   - {@link ElectionKeyLifecyclePort} — `getThresholdKey` returns the published,
 *     non-secret threshold material (public key, k-of-n, and each share's PUBLIC
 *     point `s_i·G`) that counting-results uses to verify + combine partials.
 *   - {@link ElectionKeyProviderPort}  — `getElectionPublicKey` returns the
 *     published public key counting-results PROVIDES to vote-crypto, replacing
 *     its dev `StubElectionKeyProvider` (the composition root binds this adapter
 *     to vote-crypto's key-provider token in Wave 6).
 *
 * KEY GENERATION ({@link generateThresholdKey}) — the admin / wiring ceremony:
 * Shamir-splits the election secret key with the pure `@election/crypto`
 * threshold primitives ({@link thresholdKeyPair}), publishes the public key
 * (`publicKeyHex`) and each share's public point, and stores the per-trustee
 * SECRET shares ENCRYPTED AT REST via the foundation {@link CryptoService} (KMS
 * envelope). The full secret `sk` is never persisted — only the `n` encrypted
 * shares are kept (any `k` of which reconstruct it).
 *
 * ⚠️ INTERIM TRUSTED-DEALER (documented risk, design.md Risk #3): the dealer
 * (this process) briefly holds `sk` at split time. A future DKG removes the
 * single point of trust. The at-rest encryption + no-full-secret-persistence
 * here bound the exposure.
 *
 * Outbound adapter — framework / IO (CryptoService/KMS, Prisma via the store)
 * is allowed; the application layer depends only on the abstract ports.
 */
import { Injectable } from "@nestjs/common";

import {
  bytesToScalar,
  pointFromHex,
  pointToHex,
  scalarToBytes,
  thresholdKeyPair,
  type ECPoint,
  type Share,
} from "@election/crypto";
import type { CryptoService } from "@election/shared-types";

import { ConflictError } from "../../../../core/domain";
import type {
  ElectionKeyLifecyclePort,
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
  ThresholdKeyView,
} from "../../application/ports";

import type {
  ElectionThresholdKeyRecord,
  ElectionThresholdKeyStore,
} from "./election-threshold-key.store";

/** Encryption scheme identifier published for the threshold public key. */
export const THRESHOLD_SCHEME = "exponential-elgamal";

/** Elliptic curve identifier published for the threshold public key. */
export const THRESHOLD_CURVE = "secp256k1";

/** Request to generate + persist a threshold key for an election. */
export interface GenerateThresholdKeyRequest {
  /** Election the key belongs to. */
  readonly electionId: string;
  /** Reconstruction threshold `k` (minimum partials required, `1 <= k <= n`). */
  readonly threshold: number;
  /** Total number of trustees `n`. */
  readonly trusteeCount: number;
  /**
   * Optional secret key to split (deterministic ceremonies / tests). When
   * omitted a fresh random ElGamal secret is generated and split.
   */
  readonly secretKey?: bigint;
  /** Optional KMS key id used to wrap the shares at rest (defaults to the service default). */
  readonly keyId?: string;
  /** Generation timestamp (defaults to now). */
  readonly createdAt?: Date;
}

/** Collaborators required by {@link TrustedDealerKeyLifecycle}. */
export interface TrustedDealerKeyLifecycleDeps {
  /** Persistence seam for the threshold-key row. */
  readonly store: ElectionThresholdKeyStore;
  /** Encryption-at-rest for the per-trustee shares (KMS envelope). */
  readonly crypto: CryptoService;
}

@Injectable()
export class TrustedDealerKeyLifecycle
  implements ElectionKeyLifecyclePort, ElectionKeyProviderPort
{
  private readonly store: ElectionThresholdKeyStore;
  private readonly crypto: CryptoService;

  constructor(deps: TrustedDealerKeyLifecycleDeps) {
    this.store = deps.store;
    this.crypto = deps.crypto;
  }

  /**
   * Generates a `k`-of-`n` threshold key for `electionId`, persisting the public
   * key + share public points and the shares ENCRYPTED AT REST. Fails closed
   * with {@link ConflictError} if a key already exists for the election (one
   * ceremony per election). Returns the published {@link ThresholdKeyView}.
   */
  async generateThresholdKey(request: GenerateThresholdKeyRequest): Promise<ThresholdKeyView> {
    const existing = await this.store.findByElection(request.electionId);
    if (existing !== null) {
      throw new ConflictError("มี threshold key สำหรับการเลือกตั้งนี้อยู่แล้ว", {
        details: { electionId: request.electionId },
      });
    }

    const kp = thresholdKeyPair(request.secretKey, request.threshold, request.trusteeCount);

    const sharePublics: Record<string, string> = {};
    const encryptedShares: Record<string, string> = {};
    for (let i = 0; i < kp.shares.length; i += 1) {
      const share = kp.shares[i]!;
      sharePublics[String(share.index)] = pointToHex(kp.sharePublics[i]!);
      const sealed = await this.crypto.encrypt(scalarToBytes(share.value), request.keyId);
      encryptedShares[String(share.index)] = Buffer.from(sealed).toString("base64");
    }

    const record: ElectionThresholdKeyRecord = {
      electionId: request.electionId,
      publicKeyHex: pointToHex(kp.pk),
      threshold: request.threshold,
      trusteeCount: request.trusteeCount,
      sharePublics,
      encryptedShares,
      createdAt: request.createdAt ?? new Date(),
    };
    await this.store.insert(record);

    return this.toThresholdKeyView(record);
  }

  /**
   * {@inheritDoc ElectionKeyLifecyclePort.getThresholdKey}
   *
   * Returns the published threshold material (public key, k-of-n, share public
   * points), or `null` when no key has been generated yet (fail closed).
   */
  async getThresholdKey(electionId: string): Promise<ThresholdKeyView | null> {
    const record = await this.store.findByElection(electionId);
    return record === null ? null : this.toThresholdKeyView(record);
  }

  /**
   * {@inheritDoc ElectionKeyProviderPort.getElectionPublicKey}
   *
   * Returns the published threshold public key + group parameters for vote-crypto,
   * or `null` when no key is available yet (vote-crypto fails closed on `null`).
   */
  async getElectionPublicKey(electionId: string): Promise<ElectionPublicKeyView | null> {
    const record = await this.store.findByElection(electionId);
    if (record === null) {
      return null;
    }
    return {
      electionId: record.electionId,
      publicKeyHex: record.publicKeyHex,
      scheme: THRESHOLD_SCHEME,
      curve: THRESHOLD_CURVE,
    };
  }

  /**
   * Decrypts the stored per-trustee shares for an election (admin / ceremony
   * use). Round-trips the at-rest envelope encryption back into Shamir
   * {@link Share}s; returns `null` when no key exists. Handle the result with
   * care — these are secret key material.
   */
  async loadShares(electionId: string, keyId?: string): Promise<readonly Share[] | null> {
    const record = await this.store.findByElection(electionId);
    if (record === null) {
      return null;
    }
    const shares: Share[] = [];
    for (const [indexStr, sealedB64] of Object.entries(record.encryptedShares)) {
      const sealed = new Uint8Array(Buffer.from(sealedB64, "base64"));
      const plaintext = await this.crypto.decrypt(sealed, keyId);
      shares.push({ index: Number(indexStr), value: bytesToScalar(plaintext) });
    }
    shares.sort((a, b) => a.index - b.index);
    return shares;
  }

  /** Builds the published {@link ThresholdKeyView} from a persisted record. */
  private toThresholdKeyView(record: ElectionThresholdKeyRecord): ThresholdKeyView {
    const sharePublics = new Map<number, ECPoint>();
    for (const [indexStr, hex] of Object.entries(record.sharePublics)) {
      sharePublics.set(Number(indexStr), pointFromHex(hex));
    }
    return {
      electionId: record.electionId,
      publicKeyHex: record.publicKeyHex,
      threshold: record.threshold,
      trusteeCount: record.trusteeCount,
      sharePublics,
    };
  }
}
