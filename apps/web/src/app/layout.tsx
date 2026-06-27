import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SkipLink } from "@/components/ui";
import { DEFAULT_LOCALE, I18nProvider, createTranslator } from "@/lib/i18n";

import "./globals.css";

const t = createTranslator(DEFAULT_LOCALE);

export const metadata: Metadata = {
  title: t("app.title"),
  description: t("app.description"),
};

/** Disable user-scalable=no anti-pattern; allow zoom up to 5x (WCAG 1.4.4). */
export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

/**
 * Root layout (App Router, SSR). Establishes the accessible shell:
 *  - `<html lang="th">` for correct language announcement (WCAG 3.1.1)
 *  - a skip-to-content link as the first focusable element (WCAG 2.4.1)
 *  - semantic landmarks: <header>/<nav>, <main id="main-content">, <footer>
 *  - I18nProvider exposes the Thai translator to client components
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={DEFAULT_LOCALE}>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <I18nProvider locale={DEFAULT_LOCALE}>
          <SkipLink>{t("a11y.skipToContent")}</SkipLink>

          <header className="border-b border-border bg-surface">
            <nav
              aria-label={t("nav.label")}
              className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3"
            >
              <a href="/" className="font-semibold">
                {t("app.title")}
              </a>
            </nav>
          </header>

          {/* tabIndex={-1} lets the skip link move focus here programmatically. */}
          <main id="main-content" tabIndex={-1} className="mx-auto max-w-5xl px-4 py-8">
            {children}
          </main>

          <footer className="border-t border-border bg-surface">
            <div className="mx-auto max-w-5xl px-4 py-6 text-sm text-muted-foreground">
              © {new Date().getFullYear()} {t("footer.copyright")}
            </div>
          </footer>
        </I18nProvider>
      </body>
    </html>
  );
}
