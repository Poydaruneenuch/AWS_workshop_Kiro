"use client";

import { Button } from "@/components/ui";
import { useTranslation } from "@/lib/i18n";

import { useHealthStatus } from "../application/use-health-status";

/**
 * UI layer for the health feature. Renders the system health snapshot with
 * accessible status semantics:
 *  - `role="status"` + `aria-live="polite"` announces updates to screen readers
 *  - status is conveyed by text + symbol, not colour alone (WCAG 1.4.1)
 */
export function HealthStatusCard() {
  const t = useTranslation();
  const { phase, data, error, refetch } = useHealthStatus();

  return (
    <section
      aria-labelledby="health-heading"
      className="rounded border border-border bg-surface p-4"
    >
      <h2 id="health-heading" className="text-lg font-semibold">
        System status
      </h2>

      <div role="status" aria-live="polite" className="mt-2">
        {phase === "loading" && <p>{t("common.loading")}</p>}

        {phase === "error" && (
          <div className="text-danger">
            <p>
              {t("common.error")}
              {error?.requestId ? ` (request: ${error.requestId})` : ""}
            </p>
          </div>
        )}

        {phase === "success" && data && (
          <ul className="space-y-1">
            {(["status", "db", "redis"] as const).map((key) => {
              const value = data[key];
              const ok = value === "ok";
              return (
                <li key={key} className="flex items-center gap-2">
                  {/* Symbol + text — not colour alone. */}
                  <span aria-hidden="true">{ok ? "✓" : "✗"}</span>
                  <span className="font-medium">{key}</span>
                  <span className={ok ? "text-muted-foreground" : "text-danger"}>
                    {value}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {phase === "error" && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={refetch}>
          {t("common.retry")}
        </Button>
      )}
    </section>
  );
}
