import { describe, expect, it } from "vitest";

import {
  CiphertextIntegrityError,
  CryptoArgumentError,
  CryptoConfigurationError,
  CryptoError,
  MalformedEnvelopeError,
} from "./errors";

describe("crypto errors", () => {
  it("CryptoError carries message + optional cause and a stable name", () => {
    const cause = new Error("root");
    const err = new CryptoError("boom", cause);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("CryptoError");
    expect(err.message).toBe("boom");
    expect(err.cause).toBe(cause);
  });

  it("subclasses expose default messages and correct names", () => {
    expect(new CiphertextIntegrityError().message).toContain("integrity");
    expect(new CiphertextIntegrityError().name).toBe("CiphertextIntegrityError");
    expect(new MalformedEnvelopeError().message).toContain("envelope");
    expect(new MalformedEnvelopeError().name).toBe("MalformedEnvelopeError");
    expect(new CryptoArgumentError().message).toContain("argument");
    expect(new CryptoArgumentError().name).toBe("CryptoArgumentError");
    expect(new CryptoConfigurationError().message).toContain("capability");
    expect(new CryptoConfigurationError().name).toBe("CryptoConfigurationError");
  });

  it("subclasses are instanceof CryptoError", () => {
    expect(new CiphertextIntegrityError()).toBeInstanceOf(CryptoError);
    expect(new MalformedEnvelopeError()).toBeInstanceOf(CryptoError);
    expect(new CryptoArgumentError()).toBeInstanceOf(CryptoError);
    expect(new CryptoConfigurationError()).toBeInstanceOf(CryptoError);
  });
});
