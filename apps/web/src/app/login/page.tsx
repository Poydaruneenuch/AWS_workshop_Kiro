import type { Metadata } from "next";

import { Button } from "@/components/ui";
import { DevLoginPanel } from "@/features/auth/dev-login-panel";
import { DEFAULT_LOCALE, createTranslator } from "@/lib/i18n";

const t = createTranslator(DEFAULT_LOCALE);

export const metadata: Metadata = {
  title: t("login.heading"),
};

/**
 * Login page. Production identity verification is via Digital ID (ThaiD / NDID)
 * OIDC + OTP (identity-auth unit). In local development this page offers a
 * dev-only account picker ({@link DevLoginPanel}) that exchanges a seeded sample
 * account for a real session JWT through the gated `/auth/dev/*` endpoint, so the
 * full app can be exercised end-to-end without the external IdP.
 */
export default function LoginPage() {
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight">{t("login.heading")}</h1>
        <DevLoginPanel />
      </section>

      <Button asChild variant="secondary">
        <a href="/">{t("common.backToHome")}</a>
      </Button>
    </div>
  );
}
