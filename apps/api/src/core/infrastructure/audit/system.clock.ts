/**
 * SystemClock — wall-clock {@link Clock} adapter (core/infrastructure/audit).
 *
 * Implements the `Clock` port from `@election/shared-types` over the system
 * clock. Injecting time through this port keeps the domain/application layers
 * deterministic and testable (a fixed/fake clock can be substituted in tests).
 * Framework/IO is allowed here.
 */
import { Injectable } from "@nestjs/common";
import type { Clock } from "@election/shared-types";

@Injectable()
export class SystemClock implements Clock {
  /** Current time as a `Date`. */
  now(): Date {
    return new Date();
  }

  /** Current time as epoch milliseconds. */
  nowMs(): number {
    return Date.now();
  }

  /** Current time as an ISO-8601 string. */
  nowIso(): string {
    return new Date().toISOString();
  }
}
