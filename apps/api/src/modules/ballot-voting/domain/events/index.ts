/**
 * Barrel for ballot-voting domain events. Pure TypeScript.
 *
 * Event names follow `[domain].[entity].[action]` (lower-kebab):
 *   - voting.ballot.confirmed  (payload carries NO ballot content)
 *   - voting.receipt.issued    (payload carries an opaque tracking id only)
 */
export { BallotConfirmedEvent } from "./ballot-confirmed.event";
export type { BallotConfirmedPayload, BallotConfirmedEnvelope } from "./ballot-confirmed.event";

export { ReceiptIssuedEvent } from "./receipt-issued.event";
export type { ReceiptIssuedPayload, ReceiptIssuedEnvelope } from "./receipt-issued.event";
