/**
 * vote-crypto/interface/http — inbound HTTP adapters (NestJS) for the
 * authenticated-voter vote-crypto surface.
 *
 * Exposes the {@link VoteCryptoController} (encryption-key read) and its request
 * DTO schemas. The controller depends only on the application use cases + the
 * foundation building blocks; port → adapter wiring happens in the vote-crypto
 * NestJS module.
 */
export { VoteCryptoController } from "./vote-crypto.controller";
export {
  GetEncryptionKeyQuerySchema,
  type GetEncryptionKeyQueryDto,
} from "./dto/vote-crypto.dto";
