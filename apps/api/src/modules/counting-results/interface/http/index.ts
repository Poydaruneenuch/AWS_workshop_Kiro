/**
 * counting-results/interface/http — inbound HTTP adapters (NestJS) for the
 * counting-results surface (api-spec.md, base `/api/v1/counting`).
 *
 * Exposes the {@link CountingResultsController} (key-shares / tally / publish /
 * results / verify), its request DTO schemas, and the interface-layer error
 * mapping. The controller depends only on the application use cases + the
 * foundation building blocks; port → adapter wiring happens in the
 * counting-results NestJS module composition root.
 */
export { CountingResultsController } from "./counting-results.controller";
export { toCountingHttpError } from "./counting-error.mapping";
export {
  ElectionIdParamSchema,
  SubmitKeySharesBodySchema,
  KeySharePartialSchema,
  VerifyQuerySchema,
  type ElectionIdParamDto,
  type SubmitKeySharesBodyDto,
  type KeySharePartialDto,
  type VerifyQueryDto,
} from "./dto/counting.dto";
