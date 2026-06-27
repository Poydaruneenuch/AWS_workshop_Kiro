# @election/crypto

Crypto primitives + envelope `CryptoService` + KEK provider scaffolding for the
online-election-system foundation (task 9.1).

> **Scope:** foundation-level scaffolding only — encryption at rest + a clean
> envelope-encryption surface. End-to-end ballot encryption and threshold
> decryption live in the **vote-crypto** unit. No ballot specifics here.

## Layering

This package performs cryptographic work and is an **infrastructure** concern.
Import it **only** from infrastructure adapters (e.g.
`apps/api/src/core/infrastructure/crypto`). Domain and application code depend
solely on the `CryptoService` port from `@election/shared-types`.

## What's inside

| Export | Purpose |
|--------|---------|
| `aesGcmEncrypt` / `aesGcmDecrypt` | Authenticated symmetric encryption (AES-256-GCM). Tampering fails decryption. |
| `sha256` / `sha256Hex` | Deterministic hashing. |
| `hmacSha256` / `constantTimeEqual` / `hkdfSha256` | Keyed MAC, timing-safe compare, key derivation. |
| `EnvelopeCryptoService` | Implements the `CryptoService` port via envelope encryption (data key wrapped by a KEK). |
| `KeyProvider` / `MacKeyProvider` | KEK envelope contracts implemented by KMS / local adapters. |
| `LocalKeyProvider` | Deterministic in-memory KEK for offline dev/test. |
| `createLocalCryptoService` | Convenience factory for an offline `CryptoService`. |

## Envelope encryption

Each `encrypt` generates a fresh 256-bit **data key**, encrypts the payload with
AES-256-GCM, then stores the data key **wrapped under a KEK** alongside the
ciphertext in a self-describing binary envelope:

```
magic(4) | version(1) | edkLen(2) | wrappedDataKey | iv(12) | authTag(16) | ciphertext
```

The KEK never leaves the provider. In production the KEK is an AWS KMS CMK
(`KmsKeyProvider`); offline it is a deterministic seed-derived key
(`LocalKeyProvider` / `LocalKmsAdapter`).

## Usage (offline)

```ts
import { createLocalCryptoService } from "@election/crypto";

const crypto = createLocalCryptoService();
const ciphertext = await crypto.encrypt(new TextEncoder().encode("payload"));
const plaintext = await crypto.decrypt(ciphertext);
```

## Security notes

- `LocalKeyProvider` / `LocalKmsAdapter` are **dev/test only** — the seed is a
  non-secret placeholder. Production wires `KmsKeyProvider` (AWS KMS).
- `sign`/`verify` use HMAC-SHA-256 over a stable MAC key. The KMS adapter is
  intentionally not a `MacKeyProvider` (KMS HMAC/signing lands in vote-crypto);
  calling `sign`/`verify` without a MAC provider throws `CryptoConfigurationError`.

## Tests

```bash
pnpm --filter @election/crypto test       # unit tests
pnpm --filter @election/crypto test:cov   # with coverage (target ≥ 95%)
```
