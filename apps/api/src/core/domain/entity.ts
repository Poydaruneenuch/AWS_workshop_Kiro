/**
 * Entity — base class for domain entities.
 *
 * Entities have a stable identity; equality is identity-based (by id), not
 * structural. Pure TypeScript — no framework / IO imports.
 */

/** Base class for objects with a persistent identity. */
export abstract class Entity<TId> {
  /** The entity's stable identifier. */
  protected readonly _id: TId;

  protected constructor(id: TId) {
    this._id = id;
  }

  /** The entity's identifier. */
  get id(): TId {
    return this._id;
  }

  /** Identity-based equality: two entities are equal iff their ids are equal. */
  equals(other?: Entity<TId>): boolean {
    if (other === null || other === undefined) {
      return false;
    }
    if (this === other) {
      return true;
    }
    if (!(other instanceof Entity)) {
      return false;
    }
    return this._id === other._id;
  }
}
