import { DEFAULT_LOCALE, type Locale } from "./config";
import { getDictionary, type TranslationKey } from "./dictionaries";

/** Values interpolated into a message via `{name}` placeholders. */
export type TranslationParams = Record<string, string | number>;

/** A bound translation function. */
export type Translator = (key: TranslationKey, params?: TranslationParams) => string;

/**
 * Creates a translator bound to a locale. Pure and framework-agnostic, so it
 * can be used on the server (RSC) or shared by the client provider.
 */
export function createTranslator(locale: Locale = DEFAULT_LOCALE): Translator {
  const dictionary = getDictionary(locale);
  return (key, params) => {
    const template = dictionary[key] ?? key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, token: string) =>
      token in params ? String(params[token]) : match,
    );
  };
}
