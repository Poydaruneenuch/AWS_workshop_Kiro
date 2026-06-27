import { describe, expect, it, vi } from "vitest";

import type { Logger as PinoInstance } from "pino";

import { PinoLogger } from "./pino.logger";

/** Build a stub pino instance recording calls (no IO). */
function fakePino(): PinoInstance & { calls: Array<[string, unknown, string?]> } {
  const calls: Array<[string, unknown, string?]> = [];
  const record =
    (level: string) =>
    (obj: unknown, msg?: string): void => {
      calls.push([level, obj, msg]);
    };
  const instance = {
    calls,
    trace: record("trace"),
    debug: record("debug"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    fatal: record("fatal"),
    child: vi.fn(),
  } as unknown as PinoInstance & { calls: Array<[string, unknown, string?]> };
  return instance;
}

describe("PinoLogger", () => {
  it("forwards each level with context as the pino merge object", () => {
    const pino = fakePino();
    const logger = new PinoLogger(pino);

    logger.info("hello", { requestId: "r1" });
    logger.error("boom", { code: "X" });
    logger.trace("t");

    expect(pino.calls).toEqual([
      ["info", { requestId: "r1" }, "hello"],
      ["error", { code: "X" }, "boom"],
      ["trace", {}, "t"],
    ]);
  });

  it("wraps the underlying child logger and returns a PinoLogger", () => {
    const child = fakePino();
    const pino = fakePino();
    (pino.child as unknown as ReturnType<typeof vi.fn>).mockReturnValue(child);
    const logger = new PinoLogger(pino);

    const scoped = logger.child({ requestId: "r2" });
    scoped.info("scoped");

    expect(pino.child).toHaveBeenCalledWith({ requestId: "r2" });
    expect(scoped).toBeInstanceOf(PinoLogger);
    expect(child.calls).toEqual([["info", {}, "scoped"]]);
  });

  it("create() builds a working logger", () => {
    const logger = PinoLogger.create({ level: "silent" });
    expect(() => logger.info("noop")).not.toThrow();
  });
});
