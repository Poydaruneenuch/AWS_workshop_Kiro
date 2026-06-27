/**
 * ZodValidationPipe — validates inbound DTOs against a zod schema
 * (component #4 / tech.md: "Validation: zod schemas (validation pipe)").
 *
 * On failure it throws a domain {@link ValidationError} whose `details` is the
 * array of field issues `[{ field, issue }]` from api-spec.md; the
 * {@link GlobalExceptionFilter} renders it as a 400 VALIDATION_ERROR envelope.
 *
 * Usage: `@UsePipes(new ZodValidationPipe(MyDtoSchema))` or as a param pipe
 * `@Body(new ZodValidationPipe(MyDtoSchema))`.
 */
import { Injectable, type PipeTransform } from "@nestjs/common";
import { ZodError, type ZodSchema } from "zod";

import { ValidationError } from "../../domain/app-error";
import type { ErrorDetails } from "../../domain/app-error";

/** A single field-level validation issue (api-spec.md error `details` shape). */
export interface FieldIssue {
  field: string;
  issue: string;
}

@Injectable()
export class ZodValidationPipe<TOutput = unknown> implements PipeTransform {
  constructor(private readonly schema: ZodSchema<TOutput>) {}

  transform(value: unknown): TOutput {
    const result = this.schema.safeParse(value);
    if (result.success) {
      return result.data;
    }
    throw new ValidationError("Validation failed", {
      // api-spec.md renders details as an array of field issues; AppError stores
      // an arbitrary structured payload (cast is intentional and safe here).
      details: toFieldIssues(result.error) as unknown as ErrorDetails,
      cause: result.error,
    });
  }
}

/** Flatten a {@link ZodError} into the `[{ field, issue }]` envelope shape. */
export function toFieldIssues(error: ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : "(root)",
    issue: issue.message,
  }));
}
