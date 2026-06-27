/**
 * core/application — application layer (use cases + ports).
 *
 * Depends only on `core/domain` and the shared kernel; never on framework / IO
 * (Clean Architecture dependency rule, enforced by ESLint import boundaries).
 *
 * Task 2.3 exposes the port interfaces; use cases are added by domain units.
 */
export * from "./ports";
