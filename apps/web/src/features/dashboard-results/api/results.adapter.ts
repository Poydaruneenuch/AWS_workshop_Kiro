import { ApiClient, ApiError, apiClient } from "@/lib/api";

import type {
  PublicResultsView,
  ResultsGateway,
  ResultsState,
} from "../application/results.types";

/**
 * Infrastructure adapter (frontend): implements the application `ResultsGateway`
 * port using the typed API client. This is the only place in the feature that
 * knows the transport detail (`GET /dashboard/{electionId}/results` + envelope
 * unwrapping) and the fail-closed mapping.
 *
 * Fail-closed (D3-8): a 404 (`NOT_FOUND` — results not published yet) is NOT an
 * error from the UI's perspective — it is mapped to `{ status: "pending" }` so
 * the page can render the "ยังไม่ประกาศผล" state instead of crashing.
 */
export function createResultsGateway(client: ApiClient = apiClient): ResultsGateway {
  return {
    async getResults(electionId: string, signal?: AbortSignal): Promise<ResultsState> {
      try {
        // The client unwraps `{ data, meta }` and throws ApiError on failure.
        const view = await client.get<PublicResultsView>(
          `/dashboard/${encodeURIComponent(electionId)}/results`,
          {
            signal,
            // Short edge cache mirrors the API Cache-Control (D3-6) while letting
            // SSR pick up freshly published results quickly.
            next: { revalidate: 5 },
          },
        );
        return { status: "published", view };
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          // Not published yet — fail closed to the pending state.
          return { status: "pending" };
        }
        throw error;
      }
    },
  };
}

/**
 * Server-side base URL for SSR fetches. The shared `apiClient` defaults to the
 * same-origin proxy path (`/api/v1`), which only resolves in the browser. On the
 * server we need an absolute origin: prefer an explicit absolute
 * `NEXT_PUBLIC_API_BASE_URL`, else the proxy target used by next.config.mjs.
 */
function resolveServerBaseUrl(): string {
  const publicBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (publicBase && /^https?:\/\//i.test(publicBase)) {
    return publicBase;
  }
  const proxyTarget = process.env.API_PROXY_TARGET ?? "http://localhost:3001";
  return `${proxyTarget.replace(/\/$/, "")}/api/v1`;
}

/** Gateway bound to an absolute base URL for use during SSR (server components). */
export const serverResultsGateway: ResultsGateway = createResultsGateway(
  new ApiClient({ baseUrl: resolveServerBaseUrl() }),
);

/** Default gateway wired to the shared (browser/same-origin) API client. */
export const resultsGateway: ResultsGateway = createResultsGateway();
