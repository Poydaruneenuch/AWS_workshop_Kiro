import { Button } from "@/components/ui";
import type { Translator } from "@/lib/i18n";

interface ResultsPendingProps {
  readonly t: Translator;
}

/**
 * Fail-closed empty state shown when results are not published yet (404 from the
 * API, D3-8). It is an informational state — NOT an error — so it uses
 * `role="status"` to announce calmly and conveys meaning with text, not colour.
 */
export function ResultsPending({ t }: ResultsPendingProps) {
  return (
    <section aria-labelledby="pending-heading" className="space-y-4">
      <h2 id="pending-heading" className="text-2xl font-bold tracking-tight">
        {t("results.pending.heading")}
      </h2>
      <p
        role="status"
        className="max-w-2xl rounded border border-border bg-surface p-4 text-muted-foreground"
      >
        {t("results.pending.body")}
      </p>
      <Button asChild variant="secondary">
        <a href="/">{t("common.backToHome")}</a>
      </Button>
    </section>
  );
}
