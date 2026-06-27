import { describe, it, expect } from "vitest";

import { ok, err, isOk, isErr, Ok, Err, type Result } from "../result";

describe("Result", () => {
  describe("ok", () => {
    it("creates an Ok carrying the value", () => {
      const r = ok(42);
      expect(r).toBeInstanceOf(Ok);
      expect(r.isOk()).toBe(true);
      expect(r.isErr()).toBe(false);
      expect(isOk(r)).toBe(true);
      expect(r.unwrap()).toBe(42);
    });
  });

  describe("err", () => {
    it("creates an Err carrying the error", () => {
      const r = err<string, number>("boom");
      expect(r).toBeInstanceOf(Err);
      expect(r.isErr()).toBe(true);
      expect(r.isOk()).toBe(false);
      expect(isErr(r)).toBe(true);
      expect(r.unwrapErr()).toBe("boom");
    });
  });

  describe("map", () => {
    it("transforms an Ok value", () => {
      const r = ok(2).map((x) => x * 10);
      expect(r.unwrap()).toBe(20);
    });

    it("leaves an Err untouched", () => {
      const r: Result<number, string> = err("nope");
      const mapped = r.map((x) => x * 10);
      expect(mapped.isErr()).toBe(true);
      expect(mapped.unwrapErr()).toBe("nope");
    });
  });

  describe("mapErr", () => {
    it("transforms an Err value", () => {
      const r = err<string, number>("e").mapErr((e) => `${e}!`);
      expect(r.unwrapErr()).toBe("e!");
    });

    it("leaves an Ok untouched", () => {
      const r = ok<number, string>(5).mapErr((e) => `${e}!`);
      expect(r.unwrap()).toBe(5);
    });
  });

  describe("andThen", () => {
    it("chains on Ok", () => {
      const r = ok(4).andThen((x) => ok(x + 1));
      expect(r.unwrap()).toBe(5);
    });

    it("short-circuits on Err", () => {
      const r: Result<number, string> = err("stop");
      const chained = r.andThen((x) => ok(x + 1));
      expect(chained.unwrapErr()).toBe("stop");
    });
  });

  describe("unwrap", () => {
    it("returns the value for Ok", () => {
      expect(ok("v").unwrap()).toBe("v");
    });

    it("throws for Err", () => {
      expect(() => err("e").unwrap()).toThrow();
    });
  });

  describe("unwrapOr", () => {
    it("returns the value for Ok", () => {
      expect(ok(1).unwrapOr(99)).toBe(1);
    });

    it("returns the fallback for Err", () => {
      expect(err<string, number>("e").unwrapOr(99)).toBe(99);
    });
  });

  describe("unwrapErr", () => {
    it("throws for Ok", () => {
      expect(() => ok(1).unwrapErr()).toThrow();
    });
  });

  describe("match", () => {
    it("invokes the ok branch for Ok", () => {
      const out = ok(3).match({ ok: (v) => `ok:${v}`, err: (e) => `err:${String(e)}` });
      expect(out).toBe("ok:3");
    });

    it("invokes the err branch for Err", () => {
      const out = err<string, number>("x").match({ ok: (v) => `ok:${v}`, err: (e) => `err:${e}` });
      expect(out).toBe("err:x");
    });
  });
});
