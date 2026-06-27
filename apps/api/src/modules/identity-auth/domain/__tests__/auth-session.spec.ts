import { describe, it, expect } from "vitest";

import {
  AuthSession,
  AuthSessionState,
  Subject,
  OtpChallengeRef,
  VoterIdentityVerifiedEvent,
  VoterOtpVerifiedEvent,
  VoterAccountLockedEvent,
} from "../index";

const NOW = new Date("2026-06-25T10:00:00.000Z");

function subject(value = "oidc-sub-123"): Subject {
  const r = Subject.create(value);
  if (r.isErr()) throw r.error;
  return r.value;
}

function otpRef(value = "otp-ref-abc"): OtpChallengeRef {
  const r = OtpChallengeRef.create(value);
  if (r.isErr()) throw r.error;
  return r.value;
}

describe("AuthSession — start", () => {
  it("starts in PENDING_IDENTITY with zero attempts and unlocked", () => {
    const session = AuthSession.start("sess-1", subject());
    expect(session.id).toBe("sess-1");
    expect(session.state).toBe(AuthSessionState.PENDING_IDENTITY);
    expect(session.attemptCount.value).toBe(0);
    expect(session.otpRef).toBeNull();
    expect(session.isLocked(NOW)).toBe(false);
    expect(session.domainEvents).toHaveLength(0);
  });
});

describe("AuthSession — happy path transitions", () => {
  it("PENDING_IDENTITY → IDENTITY_VERIFIED emits voter.identity.verified", () => {
    const session = AuthSession.start("sess-1", subject());

    const result = session.verifyIdentity(NOW);

    expect(result.isOk()).toBe(true);
    expect(session.state).toBe(AuthSessionState.IDENTITY_VERIFIED);
    const events = session.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(VoterIdentityVerifiedEvent);
    expect(events[0].eventName).toBe("voter.identity.verified");
    expect(events[0].aggregateId).toBe("sess-1");
    expect((events[0] as VoterIdentityVerifiedEvent).subject).toBe("oidc-sub-123");
  });

  it("IDENTITY_VERIFIED → OTP_SENT stores the otp reference (no event)", () => {
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);
    session.clearDomainEvents();

    const result = session.markOtpSent(otpRef());

    expect(result.isOk()).toBe(true);
    expect(session.state).toBe(AuthSessionState.OTP_SENT);
    expect(session.otpRef?.value).toBe("otp-ref-abc");
    expect(session.domainEvents).toHaveLength(0);
  });

  it("OTP_SENT → AUTHENTICATED emits voter.otp.verified", () => {
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);
    session.markOtpSent(otpRef());
    session.clearDomainEvents();

    const result = session.completeAuthentication(NOW);

    expect(result.isOk()).toBe(true);
    expect(session.state).toBe(AuthSessionState.AUTHENTICATED);
    const events = session.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(VoterOtpVerifiedEvent);
    expect(events[0].eventName).toBe("voter.otp.verified");
  });
});

describe("AuthSession — failed attempts and lockout", () => {
  it("records failed attempts only in OTP_SENT", () => {
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);
    session.markOtpSent(otpRef());

    const r1 = session.recordFailedAttempt();
    const r2 = session.recordFailedAttempt();

    expect(r1.isOk()).toBe(true);
    expect(r2.isOk()).toBe(true);
    expect(session.attemptCount.value).toBe(2);
  });

  it("OTP_SENT → LOCKED emits voter.account.locked with expiry + attempt count", () => {
    const lockedUntil = new Date(NOW.getTime() + 15 * 60 * 1000);
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);
    session.markOtpSent(otpRef());
    session.recordFailedAttempt();
    session.clearDomainEvents();

    const result = session.lock(lockedUntil, NOW);

    expect(result.isOk()).toBe(true);
    expect(session.state).toBe(AuthSessionState.LOCKED);
    expect(session.isLocked(NOW)).toBe(true);
    expect(session.isLocked(new Date(lockedUntil.getTime() + 1))).toBe(false);

    const events = session.pullDomainEvents();
    expect(events).toHaveLength(1);
    const locked = events[0] as VoterAccountLockedEvent;
    expect(locked).toBeInstanceOf(VoterAccountLockedEvent);
    expect(locked.eventName).toBe("voter.account.locked");
    expect(locked.attemptCount).toBe(1);
    expect(locked.payload.lockedUntil).toBe(lockedUntil.toISOString());
  });
});

describe("AuthSession — invalid transitions return ConflictError (no throw)", () => {
  it("cannot verifyIdentity twice", () => {
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);
    session.clearDomainEvents();

    const result = session.verifyIdentity(NOW);

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.code).toBe("CONFLICT");
    }
    expect(session.state).toBe(AuthSessionState.IDENTITY_VERIFIED);
    expect(session.domainEvents).toHaveLength(0);
  });

  it("cannot send OTP before identity verification", () => {
    const session = AuthSession.start("sess-1", subject());

    const result = session.markOtpSent(otpRef());

    expect(result.isErr()).toBe(true);
    expect(session.state).toBe(AuthSessionState.PENDING_IDENTITY);
  });

  it("cannot complete authentication before OTP is sent", () => {
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);

    const result = session.completeAuthentication(NOW);

    expect(result.isErr()).toBe(true);
    expect(session.state).toBe(AuthSessionState.IDENTITY_VERIFIED);
  });

  it("cannot record failed attempt outside OTP_SENT", () => {
    const session = AuthSession.start("sess-1", subject());

    const result = session.recordFailedAttempt();

    expect(result.isErr()).toBe(true);
    expect(session.attemptCount.value).toBe(0);
  });

  it("cannot transition after AUTHENTICATED (terminal)", () => {
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);
    session.markOtpSent(otpRef());
    session.completeAuthentication(NOW);

    const lockResult = session.lock(new Date(NOW.getTime() + 1000), NOW);

    expect(lockResult.isErr()).toBe(true);
    expect(session.state).toBe(AuthSessionState.AUTHENTICATED);
  });

  it("cannot re-lock after LOCKED (terminal)", () => {
    const session = AuthSession.start("sess-1", subject());
    session.verifyIdentity(NOW);
    session.markOtpSent(otpRef());
    session.lock(new Date(NOW.getTime() + 1000), NOW);
    session.clearDomainEvents();

    const result = session.lock(new Date(NOW.getTime() + 2000), NOW);

    expect(result.isErr()).toBe(true);
    expect(session.domainEvents).toHaveLength(0);
  });
});
