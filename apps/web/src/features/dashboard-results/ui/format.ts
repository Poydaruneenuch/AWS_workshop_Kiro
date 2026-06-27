/**
 * Presentation formatting helpers. Locale + timezone are pinned so server (SSR)
 * and client renders agree — avoiding React hydration mismatches.
 */

const numberFormatter = new Intl.NumberFormat("th-TH");

/** Format an integer vote count with Thai digit grouping (e.g. 1,234,567). */
export function formatCount(value: number): string {
  return numberFormatter.format(value);
}

const dateTimeFormatter = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});

/**
 * Format an ISO-8601 timestamp for display. Returns the raw input unchanged if
 * it cannot be parsed, so a malformed value never throws in render.
 */
export function formatDateTime(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return dateTimeFormatter.format(date);
}
