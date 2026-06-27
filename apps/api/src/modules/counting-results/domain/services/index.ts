/**
 * Barrel for counting-results pure domain services. Pure TypeScript.
 */
export { HomomorphicTally } from "./homomorphic-tally";
export type { EncryptedBallot } from "./homomorphic-tally";

export { ThresholdCombiner } from "./threshold-combiner";
export type { RecoverOptions } from "./threshold-combiner";

export { canDecrypt } from "./decryption-guard";
export type { CanDecryptInput } from "./decryption-guard";
