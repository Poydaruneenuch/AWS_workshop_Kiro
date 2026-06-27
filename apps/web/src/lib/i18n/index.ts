/** Thai-first i18n scaffolding (minimal, next-intl-style provider). */
export { DEFAULT_LOCALE, LOCALES, isLocale, type Locale } from "./config";
export { getDictionary, type Dictionary, type TranslationKey } from "./dictionaries";
export { createTranslator, type Translator, type TranslationParams } from "./translator";
export { I18nProvider, useI18n, useTranslation } from "./i18n-provider";
