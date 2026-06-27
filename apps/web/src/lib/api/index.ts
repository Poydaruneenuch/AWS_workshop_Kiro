/** Typed API client + wire contracts (unwraps `{ data, meta }`, throws ApiError). */
export {
  ApiClient,
  apiClient,
  DEFAULT_API_BASE_URL,
  type ApiClientConfig,
  type RequestOptions,
  type QueryValue,
} from "./api-client";
export { ApiError } from "./api-error";
export {
  isErrorEnvelope,
  isSuccessEnvelope,
  type SuccessEnvelope,
  type ErrorEnvelope,
  type ErrorDetail,
  type ResponseMeta,
  type ApiErrorCode,
} from "./types";
