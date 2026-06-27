import { describe, it, expect } from "vitest";

import {
  PublicResultsProjector,
  PUBLIC_WHITELIST,
  type PublishedResultsSource,
} from "../index";

/**
 * Unit tests for {@link PublicResultsProjector} — example-based companions to
 * the property suites (P-PD1 fidelity / P-PD2 secrecy). They pin the concrete
 * mapping and the identity-free whitelist behaviour (US-022).
 */

const LAST_UPDATED = "2026-06-25T19:30:00.000Z";

function baseSource(): PublishedResultsSource {
  return {
    electionId: "election-1",
    governor: {
      candidates: [
        { candidateId: "g1", number: 1, name: "ผู้สมัคร ก", count: 1200 },
        { candidateId: "g2", number: 2, name: "ผู้สมัคร ข", count: 980 },
      ],
      noVote: 50,
      turnout: 2230,
    },
    districts: [
      {
        districtCode: "BKK-01",
        candidates: [
          { candidateId: "c1", number: 1, name: "สก. ก", count: 300 },
          { candidateId: "c2", count: 220 },
        ],
        noVote: 10,
      },
    ],
    verification: { merkleRoot: "ab".repeat(32) },
    publishedAt: "2026-06-25T18:00:00.000Z",
  };
}

describe("PublicResultsProjector.project", () => {
  it("copies the public fields exactly (governor, districts, verification, timestamps)", () => {
    const source = baseSource();
    const view = PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED });

    expect(view.electionId).toBe("election-1");
    expect(view.governor.candidates).toEqual([
      { candidateId: "g1", number: 1, name: "ผู้สมัคร ก", count: 1200 },
      { candidateId: "g2", number: 2, name: "ผู้สมัคร ข", count: 980 },
    ]);
    expect(view.governor.noVote).toBe(50);
    expect(view.governor.turnout).toBe(2230);
    expect(view.districts).toEqual([
      {
        districtCode: "BKK-01",
        candidates: [
          { candidateId: "c1", number: 1, name: "สก. ก", count: 300 },
          { candidateId: "c2", count: 220 },
        ],
        noVote: 10,
      },
    ]);
    expect(view.verification).toEqual({ merkleRoot: "ab".repeat(32) });
    expect(view.publishedAt).toBe("2026-06-25T18:00:00.000Z");
    expect(view.lastUpdatedAt).toBe(LAST_UPDATED);
  });

  it("takes lastUpdatedAt from the caller, publishedAt from the source", () => {
    const source = baseSource();
    const view = PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED });
    expect(view.lastUpdatedAt).toBe(LAST_UPDATED);
    expect(view.publishedAt).toBe(source.publishedAt);
  });

  it("omits publishedAt when the source has none", () => {
    const { publishedAt: _omit, ...withoutPublished } = baseSource();
    const view = PublicResultsProjector.project(
      withoutPublished as PublishedResultsSource,
      { lastUpdatedAt: LAST_UPDATED },
    );
    expect("publishedAt" in view).toBe(false);
  });

  it("omits optional number/name when absent on a source candidate", () => {
    const source = baseSource();
    const view = PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED });
    const c2 = view.districts[0].candidates[1];
    expect(c2).toEqual({ candidateId: "c2", count: 220 });
    expect("number" in c2).toBe(false);
    expect("name" in c2).toBe(false);
  });

  it("never copies injected identity / PII / ballot-content fields", () => {
    const source = {
      ...baseSource(),
      voterId: "v-secret",
      nationalId: "1234567890123",
      governor: {
        ...baseSource().governor,
        candidates: [
          {
            candidateId: "g1",
            count: 10,
            voteToken: "tok-secret",
            choices: ["a", "b"],
            ciphertext: "deadbeef",
            trackingId: "trk-secret",
          },
        ],
      },
    } as unknown as PublishedResultsSource;

    const json = JSON.stringify(
      PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED }),
    );

    for (const banned of ["voterId", "nationalId", "voteToken", "choices", "ciphertext", "trackingId"]) {
      expect(json).not.toContain(banned);
    }
    expect(json).not.toContain("tok-secret");
    expect(json).not.toContain("1234567890123");
  });

  it("drops verification.transcriptRef (only merkleRoot is public)", () => {
    const source = {
      ...baseSource(),
      verification: { merkleRoot: "cd".repeat(32), transcriptRef: "s3://transcript/secret" },
    } as PublishedResultsSource;
    const view = PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED });
    expect(view.verification).toEqual({ merkleRoot: "cd".repeat(32) });
    expect(JSON.stringify(view)).not.toContain("transcriptRef");
  });

  it("handles zero districts and zero-count candidates", () => {
    const source: PublishedResultsSource = {
      electionId: "e-empty",
      governor: { candidates: [{ candidateId: "g1", count: 0 }], noVote: 0, turnout: 0 },
      districts: [],
      verification: { merkleRoot: "00".repeat(32) },
    };
    const view = PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED });
    expect(view.districts).toEqual([]);
    expect(view.governor.candidates).toEqual([{ candidateId: "g1", count: 0 }]);
    expect(view.governor.turnout).toBe(0);
  });

  it("every key in the output is a member of PUBLIC_WHITELIST", () => {
    const view = PublicResultsProjector.project(baseSource(), { lastUpdatedAt: LAST_UPDATED });
    const keys = new Set<string>();
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(walk);
      } else if (value !== null && typeof value === "object") {
        for (const [k, v] of Object.entries(value)) {
          keys.add(k);
          walk(v);
        }
      }
    };
    walk(JSON.parse(JSON.stringify(view)));
    for (const key of keys) {
      expect(PUBLIC_WHITELIST).toContain(key);
    }
  });
});
