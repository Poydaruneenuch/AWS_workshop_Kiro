"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "./config";
import { createTranslator, type Translator } from "./translator";

interface I18nContextValue {
  readonly locale: Locale;
  readonly t: Translator;
}

const I18nContext = createContext<I18nContextValue | null>(null);

interface I18nProviderProps {
  readonly locale?: Locale;
  readonly children: ReactNode;
}

/**
 * Provides the active locale and a bound translator to the client tree. Thai is
 * the default. Keep this minimal — it mirrors a next-intl-style provider without
 * the extra dependency.
 */
export function I18nProvider({ locale = DEFAULT_LOCALE, children }: I18nProviderProps) {
  const value = useMemo<I18nContextValue>(
    () => ({ locale, t: createTranslator(locale) }),
    [locale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Access the active translator and locale from a client component. */
export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within an <I18nProvider>");
  }
  return ctx;
}

/** Convenience hook returning just the translation function. */
export function useTranslation(): Translator {
  return useI18n().t;
}
