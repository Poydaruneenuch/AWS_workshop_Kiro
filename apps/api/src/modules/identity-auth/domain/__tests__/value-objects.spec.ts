import { describe, expect, it } from "vitest";

import { AttemptCount } from "../value-objects/attempt-count";
import { LockState } from "../value-objects/lock-state";
import { OtpChallengeRef } from "../value-objects/otp-challenge-ref";
import { Subject } from "../value-objects/subject";

describe("Subject", () => {
  it("creates from a non-empty value (trimmed)", () => {
    const r = Subject.create("  oidc-sub-123  ");
    expect(r.isOk()).toBe(true);
    expect(r.unwrap().value).toBe("oidc-sub-123");
  });

  it("rejects empty / blank values", () => {
    expect(Subject.create("").isErr()).toBe(true);
    expect(Subject.create("   ").isErr()).toBe(true);
  });

  it("compares structurally", () => {
    const a = Subject.create("s").unwrap();
    const b = Subject.create("s").unwrap();
    expect(a.equals(b)).toBe(true);
  });
});

describe("OtpChallengeRef", () => {
  it("creates from a non-empty reference", () => {
    expect(OtpChallengeRef.create("otp-ref-1").unwrap().value).toBe("otp-ref-1");
  });

  it("rejects blank references", () => {
    expect(OtpChallengeRef.create("   ").isErr()).toBe(true);
  });
});

describe("AttemptCount", () => {
  it("starts at zero and increments immutably", () => {
    const zero = AttemptCount.zero();
    const one = zero.increment();
    expect(zero.value).toBe(0);
    expect(one.value).toBe(1);
  });

  it("rejects negative or non-integer counts", () => {
    expect(AttemptCount.create(-1).isErr()).toBe(true);
    expect(AttemptCount.create(1.5).isErr()).toBe(true);
    expect(AttemptCount.create(3).unwrap().value).toBe(3);
  });

  it("hasReached compares against a threshold", () => {
    expect(AttemptCount.create(5).unwrap().hasReached(5)).toBe(true);
    expect(AttemptCount.create(4).unwrap().hasReached(5)).toBe(false);
  });
});

describe("LockState", () => {
  const now = new Date("2026-06-25T10:00:00.000Z");

  it("unlocked() is never locked", () => {
    expect(LockState.unlocked().isLocked(now)).toBe(false);
    expect(LockState.unlocked().lockedUntil).toBeNull();
  });

  it("is locked strictly before lockedUntil", () => {
    const until = new Date(now.getTime() + 60_000);
    const locked = LockState.lockedUntil(until);
    expect(locked.isLocked(now)).toBe(true);
    expect(locked.isLocked(until)).toBe(false); // expiry is exclusive
    expect(locked.isLocked(new Date(until.getTime() + 1))).toBe(false);
  });

  it("reports remaining milliseconds", () => {
    const until = new Date(now.getTime() + 5_000);
    expect(LockState.lockedUntil(until).remainingMs(now)).toBe(5_000);
    expect(LockState.unlocked().remainingMs(now)).toBe(0);
  });
});
