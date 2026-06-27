/**
 * ElectionConfigQuery binding helper (decision D3-3) — the thin wiring artifact
 * that lets the ballot-voting module (Phase 5) consume the election-admin
 * `ElectionConfigQueryPort` as this unit's upstream config source, in-process
 * and synchronously, without ballot-voting ever reaching into another unit's DB.
 *
 * election-admin exports its provided port under the `ELECTION_CONFIG_QUERY`
 * token (`election-admin/interface/http/election-admin.tokens.ts`). This helper
 * produces an aliasing NestJS provider so the ballot-voting composition root can
 * bind its own {@link ELECTION_CONFIG_QUERY} token to that existing provider —
 * no logic, just the token pass-through.
 *
 * Outbound/composition adapter — framework imports are allowed here; the
 * application layer depends only on the abstract `ElectionConfigQueryPort`.
 */
import type { Provider } from "@nestjs/common";

import { ELECTION_CONFIG_QUERY as ELECTION_ADMIN_CONFIG_QUERY } from "../../../election-admin/interface/http/election-admin.tokens";
import { ELECTION_CONFIG_QUERY } from "./crypto-handoff.tokens";

/** Re-export the upstream election-admin token for explicit composition wiring. */
export { ELECTION_ADMIN_CONFIG_QUERY };

/**
 * Builds the aliasing provider that binds this unit's
 * {@link ELECTION_CONFIG_QUERY} token to the election-admin-provided
 * `ElectionConfigQueryPort` (sync, in-process). The election-admin module must
 * export `ELECTION_ADMIN_CONFIG_QUERY` and be imported by the ballot-voting
 * module for `useExisting` to resolve.
 */
export function electionConfigQueryBinding(): Provider {
  return {
    provide: ELECTION_CONFIG_QUERY,
    useExisting: ELECTION_ADMIN_CONFIG_QUERY,
  };
}
