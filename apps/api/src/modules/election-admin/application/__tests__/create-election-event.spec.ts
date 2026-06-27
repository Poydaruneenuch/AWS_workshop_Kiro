/**
 * Unit tests — CreateElectionEvent use case. Runs in the `unit` Vitest project
 * (no IO). Uses in-memory port fakes.
 */

import { describe, expect, it } from "vitest";

import { ElectionStatus } from "../../domain";
import { CreateElectionEvent } from "../index";
import { FakeClock, InMemoryElectionRepository, RecordingAuditWriter } from "./fakes";

function makeHarness() {
  const repository = new InMemoryElectionRepository();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const useCase = new CreateElectionEvent({ repository, auditWriter, clock });
  return { useCase, repository, auditWriter, clock };
}

describe("CreateElectionEvent", () => {
  it("creates a DRAFT election, persists it, and audits the action", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ electionId: "el-1", name: "เลือกตั้งผู้ว่าฯ กทม." });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toEqual({ electionId: "el-1", status: ElectionStatus.DRAFT });

    const stored = await h.repository.loadElection("el-1");
    expect(stored).not.toBeNull();
    expect(stored?.status).toBe(ElectionStatus.DRAFT);
    expect(h.auditWriter.actions()).toContain("ElectionCreated");
  });

  it("generates an id when none is supplied", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ name: "Snap Election" });

    const { electionId } = result.unwrap();
    expect(electionId).toMatch(/[0-9a-f-]{36}/i);
    expect(await h.repository.loadElection(electionId)).not.toBeNull();
  });

  it("rejects a blank name with a validation error", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ electionId: "el-2", name: "   " });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("CONFLICT");
    expect(await h.repository.loadElection("el-2")).toBeNull();
  });
});
