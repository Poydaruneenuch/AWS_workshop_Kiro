/**
 * Result<T, E> — explicit success/failure type for the domain layer.
 *
 * Clean Architecture (corrections.md): domain logic prefers returning `Result`
 * over throwing, so error flow is explicit and total. Pure TypeScript — no
 * framework / IO imports.
 *
 * Usage:
 *   const r = ok(42);
 *   const e = err(new ValidationError("bad input"));
 *   r.map(x => x + 1).unwrapOr(0);
 */

/** Shared surface implemented by both {@link Ok} and {@link Err}. */
interface ResultLike<T, E> {
  /** Narrows to {@link Ok}. */
  isOk(): this is Ok<T, E>;
  /** Narrows to {@link Err}. */
  isErr(): this is Err<T, E>;
  /** Transforms the success value, leaving an error untouched. */
  map<U>(fn: (value: T) => U): Result<U, E>;
  /** Transforms the error value, leaving a success untouched. */
  mapErr<F>(fn: (error: E) => F): Result<T, F>;
  /** Monadic bind: chains another fallible computation on success. */
  andThen<U>(fn: (value: T) => Result<U, E>): Result<U, E>;
  /** Returns the success value or throws if this is an error. */
  unwrap(): T;
  /** Returns the success value or the provided fallback. */
  unwrapOr(fallback: T): T;
  /** Returns the error value or throws if this is a success. */
  unwrapErr(): E;
  /** Exhaustive pattern match over both variants. */
  match<U>(branches: { ok: (value: T) => U; err: (error: E) => U }): U;
}

/** Success variant of {@link Result}. */
export class Ok<T, E> implements ResultLike<T, E> {
  readonly value: T;

  constructor(value: T) {
    this.value = value;
  }

  isOk(): this is Ok<T, E> {
    return true;
  }

  isErr(): this is Err<T, E> {
    return false;
  }

  map<U>(fn: (value: T) => U): Result<U, E> {
    return new Ok<U, E>(fn(this.value));
  }

  mapErr<F>(_fn: (error: E) => F): Result<T, F> {
    return new Ok<T, F>(this.value);
  }

  andThen<U>(fn: (value: T) => Result<U, E>): Result<U, E> {
    return fn(this.value);
  }

  unwrap(): T {
    return this.value;
  }

  unwrapOr(_fallback: T): T {
    return this.value;
  }

  unwrapErr(): E {
    throw new Error("Result.unwrapErr() called on an Ok value");
  }

  match<U>(branches: { ok: (value: T) => U; err: (error: E) => U }): U {
    return branches.ok(this.value);
  }
}

/** Failure variant of {@link Result}. */
export class Err<T, E> implements ResultLike<T, E> {
  readonly error: E;

  constructor(error: E) {
    this.error = error;
  }

  isOk(): this is Ok<T, E> {
    return false;
  }

  isErr(): this is Err<T, E> {
    return true;
  }

  map<U>(_fn: (value: T) => U): Result<U, E> {
    return new Err<U, E>(this.error);
  }

  mapErr<F>(fn: (error: E) => F): Result<T, F> {
    return new Err<T, F>(fn(this.error));
  }

  andThen<U>(_fn: (value: T) => Result<U, E>): Result<U, E> {
    return new Err<U, E>(this.error);
  }

  unwrap(): T {
    throw new Error("Result.unwrap() called on an Err value");
  }

  unwrapOr(fallback: T): T {
    return fallback;
  }

  unwrapErr(): E {
    return this.error;
  }

  match<U>(branches: { ok: (value: T) => U; err: (error: E) => U }): U {
    return branches.err(this.error);
  }
}

/**
 * Discriminated union of {@link Ok} and {@link Err}.
 * Defaults the error channel to `unknown` so callers pick their own error type.
 */
export type Result<T, E = unknown> = Ok<T, E> | Err<T, E>;

/** Constructs a success {@link Result}. */
export function ok<T, E = never>(value: T): Result<T, E> {
  return new Ok<T, E>(value);
}

/** Constructs a failure {@link Result}. */
export function err<E, T = never>(error: E): Result<T, E> {
  return new Err<T, E>(error);
}

/** Type guard: is the result a success? */
export function isOk<T, E>(result: Result<T, E>): result is Ok<T, E> {
  return result.isOk();
}

/** Type guard: is the result a failure? */
export function isErr<T, E>(result: Result<T, E>): result is Err<T, E> {
  return result.isErr();
}
