import { describe, it, expect } from "vitest";

import { DistrictCode } from "../value-objects/district-code";
import { NationalId } from "../value-objects/national-id";
import { RegistrationWindow } from "../value-objects/registration-window";

describe("NationalId", () => {
  const salt = "pepper-salt-v1";

  it("accepts a 13-digit id and exposes only the salted hash (never the raw value)", () => {
    const r = NationalId.create("1000000000001", salt);
    expect(r.isOk()).toBe(true);
    const id = r.unwrap();
    expect(id.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(id.hash).not.toContain("1000000000001");
    expect(id.toString()).not.toContain("1000000000001");
  });

  it("is deterministic: same raw + salt → same hash", () => {
    const a = NationalId.create("1000000000001", salt).unwrap();
    const b = NationalId.create("1000000000001", salt).unwrap();
    expect(a.hash).toBe(b.hash);
    expect(a.equals(b)).toBe(true);
  });

  it("is salted: different salt → different hash", () => {
    const a = NationalId.create("1000000000001", "salt-A").unwrap();
    const b = NationalId.create("1000000000001", "salt-B").unwrap();
    expect(a.hash).not.toBe(b.hash);
  });

  it("distinct ids hash differently under the same salt", () => {
    const a = NationalId.create("1000000000001", salt).unwrap();
    const b = NationalId.create("1000000000002", salt).unwrap();
    expect(a.hash).not.toBe(b.hash);
  });

  it("rejects non-13-digit ids and empty salt", () => {
    expect(NationalId.create("123", salt).isErr()).toBe(true);
    expect(NationalId.create("abcdefghijklm", salt).isErr()).toBe(true);
    expect(NationalId.create("10000000000012", salt).isErr()).toBe(true);
    expect(NationalId.create("1000000000001", "").isErr()).toBe(true);
  });

  it("fromHash rebuilds an equal id", () => {
    const original = NationalId.create("1000000000001", salt).unwrap();
    const rebuilt = NationalId.fromHash(original.hash).unwrap();
    expect(rebuilt.equals(original)).toBe(true);
  });
});

describe("DistrictCode", () => {
  it("accepts the BKK-NN format", () => {
    expect(DistrictCode.create("BKK-01").unwrap().value).toBe("BKK-01");
    expect(DistrictCode.create("BKK-50").unwrap().value).toBe("BKK-50");
  });

  it("rejects malformed codes", () => {
    expect(DistrictCode.create("BKK-1").isErr()).toBe(true);
    expect(DistrictCode.create("bkk-01").isErr()).toBe(true);
    expect(DistrictCode.create("CNX-01").isErr()).toBe(true);
    expect(DistrictCode.create("").isErr()).toBe(true);
  });

  it("compares structurally", () => {
    expect(DistrictCode.create("BKK-01").unwrap().equals(DistrictCode.create("BKK-01").unwrap())).toBe(true);
    expect(DistrictCode.create("BKK-01").unwrap().equals(DistrictCode.create("BKK-02").unwrap())).toBe(false);
  });
});

describe("RegistrationWindow", () => {
  const opens = new Date("2026-05-01T00:00:00.000Z");
  const closes = new Date("2026-05-10T00:00:00.000Z");

  it("creates when opensAt < closesAt", () => {
    const r = RegistrationWindow.create(opens, closes);
    expect(r.isOk()).toBe(true);
  });

  it("rejects opensAt >= closesAt and invalid dates", () => {
    expect(RegistrationWindow.create(closes, opens).isErr()).toBe(true);
    expect(RegistrationWindow.create(opens, opens).isErr()).toBe(true);
    expect(RegistrationWindow.create(new Date("nope"), closes).isErr()).toBe(true);
  });

  it("isOpen is half-open: opensAt inclusive, closesAt exclusive", () => {
    const w = RegistrationWindow.create(opens, closes).unwrap();
    expect(w.isOpen(opens)).toBe(true); // boundary open: included
    expect(w.isOpen(new Date(opens.getTime() - 1))).toBe(false); // before open
    expect(w.isOpen(new Date(closes.getTime() - 1))).toBe(true); // just before close
    expect(w.isOpen(closes)).toBe(false); // boundary close: excluded
    expect(w.isOpen(new Date(closes.getTime() + 1))).toBe(false); // after close
  });
});
