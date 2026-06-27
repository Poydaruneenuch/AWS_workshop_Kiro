import type { Metadata } from "next";

import { Button } from "@/components/ui";
import { DEFAULT_LOCALE, createTranslator } from "@/lib/i18n";

const t = createTranslator(DEFAULT_LOCALE);

export const metadata: Metadata = {
  title: t("about.heading"),
  description: t("about.intro"),
};

/**
 * About page — describes the system at a high level. Server component, single
 * <h1>, descriptive copy, and an accessible link back to the landing page.
 */
export default function AboutPage() {
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight">{t("about.heading")}</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">{t("about.intro")}</p>
        <p className="max-w-2xl text-muted-foreground">{t("about.body")}</p>
      </section>

      <Button asChild variant="secondary">
        <a href="/">{t("common.backToHome")}</a>
      </Button>
    </div>
  );
}
