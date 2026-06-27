/**
 * ValueObject — base class for domain value objects.
 *
 * Value objects are immutable and compared structurally (by their props), not
 * by identity. Pure TypeScript — no framework / IO imports.
 */

/** Props bag for a value object — a plain readonly record. */
export type ValueObjectProps = Record<string, unknown>;

/** Base class for immutable, structurally-compared value objects. */
export abstract class ValueObject<TProps extends ValueObjectProps> {
  /** Frozen props captured at construction. */
  protected readonly props: Readonly<TProps>;

  protected constructor(props: TProps) {
    this.props = Object.freeze({ ...props });
  }

  /** Structural equality: deep-compares serialized props. */
  equals(other?: ValueObject<TProps>): boolean {
    if (other === null || other === undefined) {
      return false;
    }
    if (this === other) {
      return true;
    }
    if (!(other instanceof ValueObject)) {
      return false;
    }
    return JSON.stringify(this.props) === JSON.stringify(other.props);
  }
}
