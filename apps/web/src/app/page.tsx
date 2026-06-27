import { Button } from "@/components/ui";
import { HealthStatusCard } from "@/features/health";
import { DEFAULT_LOCALE, createTranslator } from "@/lib/i18n";

const t = createTranslator(DEFAULT_LOCALE);

/**
 * Accessible landing page. A single <h1>, descriptive intro, and clearly
 * labelled call-to-action links (rendered as buttons via Radix Slot while
 * keeping anchor semantics).
 */
export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight">{t("landing.heading")}</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">{t("landing.intro")}</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="primary">
            <a href="/login">{t("landing.cta.login")}</a>
          </Button>
          <Button asChild variant="secondary">
            <a href="/about">{t("landing.cta.learnMore")}</a>
          </Button>
        </div>
      </section>

      {/* Demonstrates the feature-folder / API-client wiring. */}
      <HealthStatusCard />
    </div>
  );
}
