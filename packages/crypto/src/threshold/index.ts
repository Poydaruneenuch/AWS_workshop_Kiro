/**
 * Threshold ElGamal primitives (trusted-dealer `k`-of-`n`):
 *   - Shamir secret sharing over `GF(n)` (`splitSecret`, `lagrangeCoefficient`,
 *     `recombineSecret`, `sharePublic`, `thresholdKeyPair`)
 *   - verifiable partial decryption + Lagrange combination (`partialDecrypt`,
 *     `verifyPartial`, `combinePartials`, `thresholdDecrypt`)
 *   - baby-step giant-step bounded discrete log for tally-scale totals
 *     (`discreteLog`, `MAX_TALLY`)
 *
 * Pure, isomorphic computation. Composes on top of the exponential-ElGamal and
 * Chaum-Pedersen (DLEQ) modules. The DLEQ proof itself lives in `../proof`
 * (`Dleq`) and is re-exported there.
 */
export {
  splitSecret,
  lagrangeCoefficient,
  recombineSecret,
  sharePublic,
  thresholdKeyPair,
  type Share,
  type ThresholdKeyPair,
} from "./shamir";

export {
  partialDecrypt,
  partialDecryptChecked,
  verifyPartial,
  combinePartials,
  thresholdDecrypt,
  type PartialDecryption,
  type PartialShare,
} from "./partial-decrypt";

export { discreteLog, liftToPoint, MAX_TALLY } from "./discrete-log";
