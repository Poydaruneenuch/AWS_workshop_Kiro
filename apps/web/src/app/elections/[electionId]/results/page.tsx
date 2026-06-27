import type { Metadata } from "next";

import {
  ResultsLive,
  ResultsPending,
  serverResultsGateway,
} from "@/features/dashboard-results";
import { DEFAULT_LOCALE, createTranslator } from "@/lib/i18n";

const t = createTranslator(DEFAULT_LOCALE);

export const metadata: Metadata = {
  title: t("results.metaTitle"),
  description: t("results.intro"),
};

/**
 * Always render fresh on the server: public results change as the count is
 * refreshed, and an unpublished election must keep returning the pending state
 * (fail-closed) rather than a cached 200.
 */
export const dynamic = "force-dynamic";

interface ResultsPageProps {
  readonly params: { readonly electionId: string };
}

/**
 * PUBLIC election results page (no login) — US-022.
 *
 * SSR: server-fetches `GET /api/v1/dashboard/{electionId}/results` via the
 * server-bound gateway. On success it hands the snapshot to the client
 * {@link ResultsLive} wrapper, which subscribes to the SSE stream and updates
 * the totals in real time. A 404 (results not published) is mapped to a calm
 * "ยังไม่ประกาศผล" pending state — never an error crash (fail-closed, D3-8).
 *
 * Accessibility: a single page `<h1>`, descriptive intro, and section-level
 * headings/landmarks supplied by `ResultsView`. The shell (`app/layout.tsx`)
 * provides `<main>`, the skip link, and `<html lang="th">`.
 */
export default async function ResultsPage({ params }: ResultsPageProps) {
  const { electionId } = params;
  const state = await serverResultsGateway.getResults(electionId);

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">{t("results.heading")}</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">{t("results.intro")}</p>
      </header>

      {state.status === "published" ? (
        <ResultsLive electionId={electionId} initialView={state.view} />
      ) : (
        <ResultsPending t={t} />
      )}
    </div>
  );
}
