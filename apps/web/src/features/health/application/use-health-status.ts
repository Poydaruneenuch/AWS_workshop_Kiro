"use client";

import { useCallback, useEffect, useState } from "react";

import { ApiError } from "@/lib/api";

import { healthGateway } from "../api/health.adapter";
import type { HealthGateway, HealthStatus } from "./health.types";

export type HealthPhase = "idle" | "loading" | "success" | "error";

export interface HealthState {
  readonly phase: HealthPhase;
  readonly data?: HealthStatus;
  readonly error?: ApiError;
}

/**
 * Application use-case hook: orchestrates loading the system health snapshot.
 *
 * It depends on the `HealthGateway` port (defaulting to the real adapter) rather
 * than the API client directly, so the UI stays decoupled from transport and the
 * hook is trivially testable with a fake gateway.
 */
export function useHealthStatus(gateway: HealthGateway = healthGateway): HealthState & {
  refetch: () => void;
} {
  const [state, setState] = useState<HealthState>({ phase: "idle" });

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setState({ phase: "loading" });
      try {
        const data = await gateway.getHealth(signal);
        if (!signal?.aborted) setState({ phase: "success", data });
      } catch (error) {
        if (signal?.aborted) return;
        const apiError =
          error instanceof ApiError
            ? error
            : new ApiError({ code: "UNKNOWN_ERROR", message: "Unexpected error", status: 0 });
        setState({ phase: "error", error: apiError });
      }
    },
    [gateway],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refetch = useCallback(() => void load(), [load]);

  return { ...state, refetch };
}
