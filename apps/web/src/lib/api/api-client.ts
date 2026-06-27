import { ApiError } from "./api-error";
import {
  isErrorEnvelope,
  isSuccessEnvelope,
  type ResponseMeta,
  type SuccessEnvelope,
} from "./types";

/** Query string values accepted by the client. */
export type QueryValue = string | number | boolean | undefined | null;

export interface RequestOptions {
  /** HTTP method (defaults to GET). */
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON-serializable request body. */
  readonly body?: unknown;
  /** Query parameters appended to the URL. */
  readonly query?: Record<string, QueryValue>;
  /** Additional headers (merged over defaults). */
  readonly headers?: Record<string, string>;
  /** Bearer token for authenticated requests. */
  readonly token?: string;
  /** Abort signal for cancellation/timeouts. */
  readonly signal?: AbortSignal;
  /** Forwarded to fetch for Next.js caching control. */
  readonly cache?: RequestCache;
  /** Next.js fetch revalidation options. */
  readonly next?: { revalidate?: number | false; tags?: string[] };
}

export interface ApiClientConfig {
  /** API base URL, e.g. "https://host/api/v1". */
  readonly baseUrl: string;
  /** Default headers applied to every request. */
  readonly defaultHeaders?: Record<string, string>;
  /** Static token or resolver invoked per request (e.g. read from session). */
  readonly getToken?: () => string | undefined | Promise<string | undefined>;
  /** Injectable fetch (defaults to global fetch) — eases testing. */
  readonly fetchImpl?: typeof fetch;
}

function buildUrl(baseUrl: string, path: string, query?: Record<string, QueryValue>): string {
  const normalizedBase = baseUrl.replace(/\/$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  let url = `${normalizedBase}${normalizedPath}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        params.append(key, String(value));
      }
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }
  return url;
}

/**
 * Typed API client (frontend infrastructure adapter).
 *
 * Responsibilities:
 *  - call the backend with sensible defaults (JSON, bearer auth, query string)
 *  - unwrap the `{ data, meta }` success envelope so callers get plain `data`
 *  - throw a typed {@link ApiError} from the `{ error: {...} }` shape, mapping
 *    HTTP status + semantic code (api-spec.md)
 *
 * It is intentionally framework-agnostic; feature `api/` adapters wrap it to
 * expose domain-shaped functions to the application layer.
 */
export class ApiClient {
  private readonly baseUrl: string;
  private readonly defaultHeaders: Record<string, string>;
  private readonly getToken?: ApiClientConfig["getToken"];
  private readonly fetchImpl: typeof fetch;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl;
    this.defaultHeaders = config.defaultHeaders ?? {};
    this.getToken = config.getToken;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  /** Performs a request and returns the full `{ data, meta }` envelope. */
  async request<TData>(path: string, options: RequestOptions = {}): Promise<SuccessEnvelope<TData>> {
    const { method = "GET", body, query, headers, token, signal, cache, next } = options;

    const resolvedToken = token ?? (this.getToken ? await this.getToken() : undefined);
    const mergedHeaders: Record<string, string> = {
      Accept: "application/json",
      ...this.defaultHeaders,
      ...headers,
    };
    if (body !== undefined) {
      mergedHeaders["Content-Type"] = "application/json";
    }
    if (resolvedToken) {
      mergedHeaders.Authorization = `Bearer ${resolvedToken}`;
    }

    const url = buildUrl(this.baseUrl, path, query);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: mergedHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        cache,
        // `next` is a Next.js extension to RequestInit.
        ...(next ? { next } : {}),
      } as RequestInit);
    } catch (cause) {
      // Network/transport failure or abort — surface as a typed error.
      throw new ApiError({
        code: "NETWORK_ERROR",
        message: cause instanceof Error ? cause.message : "Network request failed",
        status: 0,
      });
    }

    return this.parse<TData>(response);
  }

  private async parse<TData>(response: Response): Promise<SuccessEnvelope<TData>> {
    const requestIdHeader = response.headers.get("x-request-id") ?? undefined;

    // 204 No Content — synthesize an empty success envelope.
    if (response.status === 204) {
      if (!response.ok) {
        throw ApiError.fromStatus(response.status, response.statusText, requestIdHeader);
      }
      return { data: undefined as TData, meta: { requestId: requestIdHeader ?? "" } };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (!response.ok) {
        throw ApiError.fromStatus(response.status, response.statusText, requestIdHeader);
      }
      throw new ApiError({
        code: "INVALID_RESPONSE",
        message: "Response body was not valid JSON",
        status: response.status,
        requestId: requestIdHeader,
      });
    }

    if (!response.ok) {
      if (isErrorEnvelope(payload)) {
        throw ApiError.fromEnvelope(payload, response.status);
      }
      throw ApiError.fromStatus(response.status, response.statusText, requestIdHeader);
    }

    // Defensive: an OK response that still carries an error envelope.
    if (isErrorEnvelope(payload)) {
      throw ApiError.fromEnvelope(payload, response.status);
    }

    if (isSuccessEnvelope<TData>(payload)) {
      const meta = (payload.meta ?? { requestId: requestIdHeader ?? "" }) as ResponseMeta;
      return { data: payload.data, meta };
    }

    throw new ApiError({
      code: "INVALID_RESPONSE",
      message: "Response did not match the expected { data, meta } envelope",
      status: response.status,
      requestId: requestIdHeader,
    });
  }

  /** GET request, returning unwrapped `data`. */
  async get<TData>(path: string, options?: Omit<RequestOptions, "method" | "body">): Promise<TData> {
    return (await this.request<TData>(path, { ...options, method: "GET" })).data;
  }

  /** POST request, returning unwrapped `data`. */
  async post<TData>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<TData> {
    return (await this.request<TData>(path, { ...options, method: "POST", body })).data;
  }

  /** PUT request, returning unwrapped `data`. */
  async put<TData>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<TData> {
    return (await this.request<TData>(path, { ...options, method: "PUT", body })).data;
  }

  /** PATCH request, returning unwrapped `data`. */
  async patch<TData>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<TData> {
    return (await this.request<TData>(path, { ...options, method: "PATCH", body })).data;
  }

  /** DELETE request, returning unwrapped `data`. */
  async delete<TData>(
    path: string,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<TData> {
    return (await this.request<TData>(path, { ...options, method: "DELETE" })).data;
  }
}

/** Default base URL — public env var with an in-app proxy fallback. */
export const DEFAULT_API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";

/** Shared client instance using environment defaults. */
export const apiClient = new ApiClient({ baseUrl: DEFAULT_API_BASE_URL });
