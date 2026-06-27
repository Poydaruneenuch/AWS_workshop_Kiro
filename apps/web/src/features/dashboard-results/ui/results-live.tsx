"use client";

import { useTranslation } from "@/lib/i18n";

import type { PublicResultsView } from "../application/results.types";
import { useResultsStream } from "../application/use-results-stream";
import { ResultsView } from "./results-view";

interface ResultsLiveProps {
  readonly electionId: string;
  /** SSR-fetched snapshot; the stream updates it in place. */
  readonly initialView: PublicResultsView;
}

/**
 * Client wrapper that makes the SSR-rendered results live (US-022.3).
 *
 * It seeds {@link useResultsStream} with the server snapshot, then re-renders
 * {@link ResultsView} as fresh SSE snapshots arrive. A polite, visually-hidden
 * live region announces "results updated" to screen-reader users without
 * stealing focus, and a small status pill reflects the connection phase using
 * text (not colour alone). If the stream is unavailable the SSR data simply
 * stays on screen (graceful degradation).
 */
export function ResultsLive({ electionId, initialView }: ResultsLiveProps) {
  const t = useTranslation();
  const { view, phase, updateCount } = useResultsStream(electionId, initialView);

  return (
    <div className="space-y-4">
      <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <span aria-hidden="true">{phase === "live" ? "●" : "○"}</span>
        <span>
          {phase === "live"
            ? t("results.live.connected")
            : phase === "connecting"
              ? t("results.live.connecting")
              : t("results.live.offline")}
        </span>
      </p>

      {/* Polite live region: announces refreshes; visually hidden. */}
      <p role="status" aria-live="polite" className="sr-only">
        {updateCount > 0 ? t("results.live.updated") : ""}
      </p>

      <ResultsView view={view} t={t} />
    </div>
  );
}
