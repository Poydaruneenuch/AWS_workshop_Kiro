/**
 * core/domain — domain primitives shared by every unit (Clean Architecture
 * innermost layer). Pure TypeScript: no framework / IO imports.
 *
 * Barrel re-export of the foundation building blocks (task 2.1).
 */
export { Entity } from "./entity";
export { ValueObject } from "./value-object";
export type { ValueObjectProps } from "./value-object";
export { AggregateRoot } from "./aggregate-root";
export { DomainEvent, DOMAIN_EVENT_NAME_PATTERN, isValidEventName } from "./domain-event";
export { Ok, Err, ok, err, isOk, isErr } from "./result";
export type { Result } from "./result";
export {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  DependencyUnavailableError,
  ErrorCode,
} from "./app-error";
export type { ErrorDetails, AppErrorOptions } from "./app-error";
export { Role, ALL_ROLES, isRole } from "./role";
