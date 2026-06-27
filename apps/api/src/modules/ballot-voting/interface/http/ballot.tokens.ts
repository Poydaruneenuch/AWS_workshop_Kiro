/**
 * Dependency-injection tokens for the ballot-voting interface layer
 * (`modules/ballot-voting/interface/http`).
 *
 * Kept here (rather than in the module file) so the controller can `@Inject`
 * them without importing the composition root — avoiding a controller ↔ module
 * import cycle (mirrors election-admin / voter-registration token conventions).
 * The module (task 5.2) binds the symbol to its adapter:
 *   - {@link BALLOT_VOTER_CONTEXT} → PrismaBallotVoterContext (BallotVoterContextReader)
 *
 * Using a metadata-free `Symbol.for` token keeps DI robust under vitest/esbuild,
 * which do not emit the design-time type metadata Nest's class-token DI relies
 * on.
 */

/**
 * Token bound to a {@link BallotVoterContextReader} implementation
 * (PrismaBallotVoterContext) that resolves a voter's `districtCode` + COUNCIL
 * `seatCount` for LoadBallot (the cross-kernel read kept out of the pure layers).
 */
export const BALLOT_VOTER_CONTEXT = Symbol.for("election.ballotVoting.voterContext");
