/**
 * i18n configuration. Thai (`th`) is the default and only fully-populated
 * locale for Phase 1; the structure is kept minimal but ready to grow (e.g.
 * adding `en`) without changing call sites.
 */
export const LOCALES = ["th", "en"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "th";

/** Type guard for a supported locale. */
export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}
