import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ValidationError } from "../../domain/app-error";
import { ZodValidationPipe, toFieldIssues } from "../http/zod-validation.pipe";

const schema = z.object({
  districtCode: z.string().min(1),
  page: z.number().int().positive(),
});

describe("ZodValidationPipe", () => {
  it("returns the parsed value on success", () => {
    const pipe = new ZodValidationPipe(schema);
    expect(pipe.transform({ districtCode: "BKK-01", page: 1 })).toEqual({
      districtCode: "BKK-01",
      page: 1,
    });
  });

  it("throws a ValidationError with field issue details on failure", () => {
    const pipe = new ZodValidationPipe(schema);
    try {
      pipe.transform({ districtCode: "", page: -1 });
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      const details = (error as ValidationError).details as unknown as Array<{
        field: string;
        issue: string;
      }>;
      const fields = details.map((d) => d.field);
      expect(fields).toContain("districtCode");
      expect(fields).toContain("page");
    }
  });

  it("toFieldIssues labels the root path", () => {
    const result = z.string().safeParse(123);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(toFieldIssues(result.error)[0].field).toBe("(root)");
    }
  });
});
