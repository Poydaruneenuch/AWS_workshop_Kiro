/**
 * Error mapping helper for the crypto infrastructure adapters.
 *
 * Translates low-level failures (AWS KMS SDK errors, transport faults) into the
 * domain `DependencyUnavailableError` so the interface layer maps them to a
 * 503 `DEPENDENCY_UNAVAILABLE` envelope (cf. components.md — Crypto & Secrets:
 * "throw DependencyUnavailableError when KMS/Secrets is not ready").
 *
 * Secret/key material is never included in error messages.
 */
import { DependencyUnavailableError } from "../../domain/app-error";

/** Wraps a KMS/transport failure as a domain {@link DependencyUnavailableError}. */
export function asKmsUnavailable(
  operation: string,
  cause: unknown,
): DependencyUnavailableError {
  return new DependencyUnavailableError(`KMS ${operation} failed`, { cause });
}
