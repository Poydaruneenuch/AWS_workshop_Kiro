import type { Translator } from "@/lib/i18n";

import type {
  PublicCandidateView,
  PublicResultsView,
} from "../application/results.types";
import { formatCount, formatDateTime } from "./format";

interface ResultsViewProps {
  readonly view: PublicResultsView;
  readonly t: Translator;
}

/** Sort candidates by descending count, tie-broken by ballot number then id. */
function orderedCandidates(
  candidates: readonly PublicCandidateView[],
): PublicCandidateView[] {
  return [...candidates].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const an = a.number ?? Number.POSITIVE_INFINITY;
    const bn = b.number ?? Number.POSITIVE_INFINITY;
    if (an !== bn) return an - bn;
    return a.candidateId.localeCompare(b.candidateId);
  });
}

/**
 * Accessible results table for a single race. Real `<table>` semantics with a
 * `<caption>`, column headers (`scope="col"`) and a row header (`scope="row"`)
 * per candidate so screen-reader users get correct associations. Counts are
 * right-aligned numerals; rank is conveyed by text, never colour alone.
 */
function RaceTable({
  caption,
  candidates,
  noVote,
  t,
}: {
  caption: string;
  candidates: readonly PublicCandidateView[];
  noVote: number;
  t: Translator;
}) {
  const rows = orderedCandidates(candidates);
  return (
    <table className="w-full border-collapse text-left">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className="py-2 pr-3 font-semibold">
            {t("results.table.number")}
          </th>
          <th scope="col" className="py-2 pr-3 font-semibold">
            {t("results.table.candidate")}
          </th>
          <th scope="col" className="py-2 pl-3 text-right font-semibold">
            {t("results.table.votes")}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((candidate) => (
          <tr key={candidate.candidateId} className="border-b border-border">
            <td className="py-2 pr-3 tabular-nums">
              {candidate.number ?? "—"}
            </td>
            <th scope="row" className="py-2 pr-3 font-normal">
              {candidate.name ?? t("results.candidate.fallback")}
            </th>
            <td className="py-2 pl-3 text-right font-medium tabular-nums">
              {formatCount(candidate.count)}
            </td>
          </tr>
        ))}
        <tr className="border-b border-border text-muted-foreground">
          <td className="py-2 pr-3" aria-hidden="true">
            —
          </td>
          <th scope="row" className="py-2 pr-3 font-normal">
            {t("results.noVote")}
          </th>
          <td className="py-2 pl-3 text-right tabular-nums">{formatCount(noVote)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * Presentational public results view (governor + 50 districts + turnout +
 * verification). Server-renderable (no client-only APIs) so it works for the
 * SSR first paint and is reused inside the live client wrapper.
 *
 * Accessibility: heading hierarchy (h2 → h3), table semantics with captions,
 * a turnout figure surfaced as text, and a monospace, wrap-anywhere Merkle root
 * so the verification reference stays readable at large font sizes.
 */
export function ResultsView({ view, t }: ResultsViewProps) {
  const publishedAt = formatDateTime(view.publishedAt);
  const lastUpdatedAt = formatDateTime(view.lastUpdatedAt);

  return (
    <div className="space-y-8">
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-muted-foreground">
        {publishedAt && (
          <div className="flex gap-2">
            <dt className="font-medium">{t("results.publishedAt")}</dt>
            <dd>
              <time dateTime={view.publishedAt}>{publishedAt}</time>
            </dd>
          </div>
        )}
        <div className="flex gap-2">
          <dt className="font-medium">{t("results.lastUpdatedAt")}</dt>
          <dd>
            <time dateTime={view.lastUpdatedAt}>{lastUpdatedAt}</time>
          </dd>
        </div>
      </dl>

      {/* Governor (ผู้ว่าฯ) — citywide. */}
      <section aria-labelledby="governor-heading" className="space-y-3">
        <h2 id="governor-heading" className="text-2xl font-bold tracking-tight">
          {t("results.governor.heading")}
        </h2>
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">{t("results.turnout")}: </span>
          <span className="tabular-nums">{formatCount(view.governor.turnout)}</span>
        </p>
        <div className="overflow-x-auto rounded border border-border bg-surface p-4">
          <RaceTable
            caption={t("results.governor.heading")}
            candidates={view.governor.candidates}
            noVote={view.governor.noVote}
            t={t}
          />
        </div>
      </section>

      {/* Council (สก.) — per district. */}
      <section aria-labelledby="council-heading" className="space-y-4">
        <h2 id="council-heading" className="text-2xl font-bold tracking-tight">
          {t("results.council.heading")}
        </h2>
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {view.districts.map((district) => {
            const headingId = `district-${district.districtCode}`;
            return (
              <li
                key={district.districtCode}
                className="rounded border border-border bg-surface p-4"
              >
                <h3 id={headingId} className="mb-2 text-lg font-semibold">
                  {t("results.district", { code: district.districtCode })}
                </h3>
                <div className="overflow-x-auto">
                  <RaceTable
                    caption={t("results.district", { code: district.districtCode })}
                    candidates={district.candidates}
                    noVote={district.noVote}
                    t={t}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Verification reference (Merkle root). */}
      <section aria-labelledby="verification-heading" className="space-y-2">
        <h2 id="verification-heading" className="text-xl font-bold tracking-tight">
          {t("results.verification.heading")}
        </h2>
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">
            {t("results.verification.merkleRoot")}:{" "}
          </span>
          <code className="break-all font-mono text-sm">
            {view.verification.merkleRoot}
          </code>
        </p>
      </section>
    </div>
  );
}
