import type { Locale } from "../config";
import { en } from "./en";
import { th, type Dictionary } from "./th";

/** All dictionaries keyed by locale. */
export const dictionaries: Record<Locale, Dictionary> = { th, en };

export type { Dictionary, TranslationKey } from "./th";

/** Returns the dictionary for a locale (Thai is the default fallback). */
export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale] ?? th;
}
