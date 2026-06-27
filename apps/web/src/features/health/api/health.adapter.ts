import { apiClient, ApiError, type ApiClient } from "@/lib/api";

import type { HealthGateway, HealthStatus } from "../application/health.types";

/**
 * Infrastructure adapter (frontend): implements the application `HealthGateway`
 * port using the typed API client. This is the only place in the feature that
 * knows the transport detail (`GET /health` + envelope unwrapping). It maps
 * transport errors to the application's expectations and re-throws typed errors.
 */
export function createHealthGateway(client: ApiClient = apiClient): HealthGateway {
  return {
    async getHealth(signal?: AbortSignal): Promise<HealthStatus> {
      try {
        // The client unwraps `{ data, meta }` and throws ApiError on failure.
        return await client.get<HealthStatus>("/health", { signal });
      } catch (error) {
        if (error instanceof ApiError && error.code === "DEPENDENCY_UNAVAILABLE") {
          // 503 carries a partial health snapshot in some deployments; the
          // caller still treats this as an error, but we keep the typed code.
          throw error;
        }
        throw error;
      }
    },
  };
}

/** Default gateway wired to the shared API client. */
export const healthGateway: HealthGateway = createHealthGateway();
