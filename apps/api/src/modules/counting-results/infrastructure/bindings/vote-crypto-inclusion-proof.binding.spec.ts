/**
 * Contract test — {@link VoteCryptoInclusionProofBinding}.
 *
 * Verifies the binding maps vote-crypto's `GetInclusionProof` result into
 * counting-results' inclusion-proof view, returns `null` on a `NotFoundError`
 * (the token is not on the bulletin board), and propagates any other error
 * (fail-closed). Uses a framework-free fake invoker. Runs in the `unit` project.
 */
import type { ProofPath } from "@election/crypto";
import { describe, expect, it } from "vitest";

import {
  AppError,
  ErrorCode,
  NotFoundError,
  ok,
  err,
  type Result,
} from "../../../../core/domain";
import type {
  GetInclusionProofRequest,
  GetInclusionProofResult,
} from "../../../vote-crypto/application";
import {
  VoteCryptoInclusionProofBinding,
  type InclusionProofInvoker,
} from "./vote-crypto-inclusion-proof.binding";

/** Fake invoker returning a fixed result. */
class FakeInclusionProof implements InclusionProofInvoker {
  readonly calls: GetInclusionProofRequest[] = [];

  constructor(private readonly result: Result<GetInclusionProofResult, AppError>) {}

  async execute(
    request: GetInclusionProofRequest,
  ): Promise<Result<GetInclusionProofResult, AppError>> {
    this.calls.push(request);
    return this.result;
  }
}

const sampleProofPath = { siblings: ["sib-1", "sib-2"] } as unknown as ProofPath;

describe("VoteCryptoInclusionProofBinding", () => {
  it("maps a found proof into the counting-results inclusion-proof view", async () => {
    const invoker = new FakeInclusionProof(
      ok({ root: "root-hex", proof: sampleProofPath, leafHash: "leaf-hex" }),
    );
    const binding = new VoteCryptoInclusionProofBinding(invoker);

    const view = await binding.getInclusionProof("election-1", "vt-1");

    expect(view).toEqual({ root: "root-hex", proof: sampleProofPath, leafHash: "leaf-hex" });
    expect(invoker.calls[0]).toEqual({ electionId: "election-1", voteToken: "vt-1" });
  });

  it("returns null when the token is not found (NotFoundError → null)", async () => {
    const invoker = new FakeInclusionProof(err(new NotFoundError("ไม่พบ")));
    const binding = new VoteCryptoInclusionProofBinding(invoker);

    expect(await binding.getInclusionProof("election-1", "missing")).toBeNull();
  });

  it("propagates a non-not-found error (fail-closed)", async () => {
    const invoker = new FakeInclusionProof(
      err(new AppError(ErrorCode.DEPENDENCY_UNAVAILABLE, "log unavailable")),
    );
    const binding = new VoteCryptoInclusionProofBinding(invoker);

    await expect(binding.getInclusionProof("election-1", "vt-1")).rejects.toThrow(
      /log unavailable/,
    );
  });
});
