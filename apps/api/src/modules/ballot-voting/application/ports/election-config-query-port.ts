/**
 * ElectionConfigQueryPort (consumed) — ballot-voting reads election
 * configuration and poll status through this *upstream* contract owned by the
 * election-admin application layer (implemented there by `ElectionConfigQuery`,
 * exported for cross-unit, in-process use — D3-3).
 *
 * The canonical contract lives in election-admin; we re-export its type here so
 * this unit's port surface is complete and discoverable — mirroring how
 * voter-registration re-exports the shared-kernel ACL ports. ballot-voting
 * never reaches into another unit's DB; it depends only on this stable type.
 *
 * Pure TypeScript — no framework / IO imports.
 */

export type {
  ElectionConfigQueryPort,
  CandidateView,
  PollStatusView,
} from "../../../election-admin/application/ports";
