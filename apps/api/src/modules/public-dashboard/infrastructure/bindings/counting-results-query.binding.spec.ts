/**
 * Contract test — {@link CountingResultsQueryBinding}.
 *
 * Verifies the binding passes counting-results' published view through as the
 * structurally-compatible {@link PublishedResultsSource} (governor + districts +
 * turnout + noVote + merkleRoot + publishedAt), takes a defensive copy (a later
 * mutation of the upstream object never leaks into the returned source), and
 * passes a `null` (results not published yet) straight through (fail-closed).
 * Uses a framework-free fake of counting-results' provided port. Runs in the
 * `unit` project.
 */
import { describe, expect, it } from "vitest";

import {
  CountingResultsQueryBinding,
  type UpstreamPublishedResultsView,
  type UpstreamResultsQueryPort,
} from "./counting-results-query.binding";

/** Configurable fake of counting-results' provided ResultsQueryPort. */
class FakeUpstreamResultsQuery implements UpstreamResultsQueryPort {
  readonly calls: string[] = [];

  constructor(private view: UpstreamPublishedResultsView | null) {}

  setView(view: UpstreamPublishedResultsView | null): void {
    this.view = view;
  }

  async getPublishedResults(electionId: string): Promise<UpstreamPublishedResultsView | null> {
    this.calls.push(electionId);
    return this.view;
  }
}

const upstreamView = (): UpstreamPublishedResultsView => ({
  electionId: "election-1",
  governor: {
    candidates: [
      { candidateId: "G1", number: 1, name: "ก", count: 1200 },
      { candidateId: "G2", number: 2, name: "ข", count: 800 },
    ],
    noVote: 50,
    turnout: 2050,
  },
  districts: [
    {
      districtCode: "BKK-01",
      candidates: [{ candidateId: "C1", number: 1, name: "ค", count: 300 }],
      noVote: 10,
    },
  ],
  verification: { merkleRoot: "abc123", transcriptRef: "ref-1" },
  publishedAt: "2026-06-25T18:00:00.000Z",
});

describe("CountingResultsQueryBinding", () => {
  it("passes the upstream view through as the structural PublishedResultsSource", async () => {
    const upstream = new FakeUpstreamResultsQuery(upstreamView());
    const binding = new CountingResultsQueryBinding(upstream);

    const source = await binding.getPublishedResults("election-1");

    expect(upstream.calls).toEqual(["election-1"]);
    expect(source).toEqual({
      electionId: "election-1",
      governor: {
        candidates: [
          { candidateId: "G1", number: 1, name: "ก", count: 1200 },
          { candidateId: "G2", number: 2, name: "ข", count: 800 },
        ],
        noVote: 50,
        turnout: 2050,
      },
      districts: [
        {
          districtCode: "BKK-01",
          candidates: [{ candidateId: "C1", number: 1, name: "ค", count: 300 }],
          noVote: 10,
        },
      ],
      verification: { merkleRoot: "abc123", transcriptRef: "ref-1" },
      publishedAt: "2026-06-25T18:00:00.000Z",
    });
  });

  it("returns null when the tally is not published yet (fail-closed)", async () => {
    const binding = new CountingResultsQueryBinding(new FakeUpstreamResultsQuery(null));

    await expect(binding.getPublishedResults("election-1")).resolves.toBeNull();
  });

  it("omits optional fields (number/name/transcriptRef/publishedAt) when absent", async () => {
    const minimal: UpstreamPublishedResultsView = {
      electionId: "election-2",
      governor: { candidates: [{ candidateId: "G1", count: 5 }], noVote: 0, turnout: 5 },
      districts: [],
      verification: { merkleRoot: "root" },
    };
    const binding = new CountingResultsQueryBinding(new FakeUpstreamResultsQuery(minimal));

    const source = await binding.getPublishedResults("election-2");

    expect(source).toEqual({
      electionId: "election-2",
      governor: { candidates: [{ candidateId: "G1", count: 5 }], noVote: 0, turnout: 5 },
      districts: [],
      verification: { merkleRoot: "root" },
    });
    expect(source!.publishedAt).toBeUndefined();
    expect(Object.keys(source!.governor.candidates[0]!).sort()).toEqual(["candidateId", "count"]);
  });

  it("takes a defensive copy (upstream mutation does not leak into the source)", async () => {
    const mutable = upstreamView();
    const binding = new CountingResultsQueryBinding(new FakeUpstreamResultsQuery(mutable));

    const source = await binding.getPublishedResults("election-1");

    // Mutate the upstream object after the call.
    (mutable.governor as { noVote: number }).noVote = 9999;
    (mutable.districts as UpstreamPublishedResultsView["districts"][number][]).push({
      districtCode: "BKK-99",
      candidates: [],
      noVote: 0,
    });

    expect(source!.governor.noVote).toBe(50);
    expect(source!.districts).toHaveLength(1);
  });
});
