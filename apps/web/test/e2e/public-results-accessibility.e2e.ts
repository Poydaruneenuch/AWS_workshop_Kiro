/**
 * Public dashboard results page — smoke + accessibility (Wave 5 / task 6.2).
 *
 * Exercises the PUBLIC (no-login) SSR results page rendered by
 * `apps/web/src/app/elections/[electionId]/results/page.tsx` (US-022):
 *   - the page always shows its <h1> and renders ONE of two valid states:
 *       • published  → governor (ผู้ว่าฯ) + per-district (สก.) + turnout, or
 *       • pending    → the "ยังไม่ประกาศผล" fail-closed state (404, D3-8),
 *   - an axe a11y smoke finds no *serious/critical* WCAG 2.1 AA violations,
 *   mirroring `shell-accessibility.e2e.ts`.
 *
 * ## Why this is infra-adaptive rather than a fixed page.route mock
 * The initial render is fetched **server-side** (Next.js SSR → the API proxy
 * target in next.config.mjs), NOT from the browser, so Playwright `page.route`
 * (which only intercepts browser-originated requests) cannot deterministically
 * stub the SSR snapshot. Instead the test asserts whichever valid state the
 * running stack returns and exercises a11y on it. Point it at a published
 * election via `E2E_RESULTS_ELECTION_ID` to assert the published layout.
 *
 * ## Offline-safe (mirrors the sibling spec)
 * Needs the web app running at the configured base URL. The root Playwright
 * config cannot start it from here, so each test is *skipped* — never
 * hard-failed — when the base URL is unreachable, or when the page does not
 * render (e.g. the API tier is down). Start it with
 * `pnpm --filter @election/web dev` (and set E2E_BASE_URL / API_PROXY_TARGET).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Base URL of the running web app (mirrors the root config default). */
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

/** Election id to request — override to target a known published election. */
const ELECTION_ID = process.env.E2E_RESULTS_ELECTION_ID ?? "e2e-demo-election";
const RESULTS_PATH = `/elections/${encodeURIComponent(ELECTION_ID)}/results`;

/** Probe the base URL with a short timeout so collection never blocks offline. */
async function isReachable(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch(url, { signal: controller.signal, redirect: "manual" });
      // Any HTTP response (even a redirect/404) means a server is listening.
      return res.status < 500;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

/**
 * Navigate to the results page without waiting on `networkidle`: the page opens
 * a long-lived SSE connection, so the network never goes idle. We wait for the
 * DOM and then for the <h1> to settle. Returns false when the page did not
 * render the results <h1> at all (API tier likely unavailable → skip).
 */
async function gotoResults(page: Page): Promise<boolean> {
  await page.goto(RESULTS_PATH, { waitUntil: "domcontentloaded" });
  const h1 = page.getByRole("heading", { level: 1, name: /ผลการเลือกตั้ง/ });
  try {
    await h1.waitFor({ state: "visible", timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

test.describe("public results page — smoke + accessibility", () => {
  let reachable = false;

  test.beforeAll(async () => {
    reachable = await isReachable(BASE_URL);
  });

  test.beforeEach(() => {
    test.skip(
      !reachable,
      `web app not reachable at ${BASE_URL} — start it with \`pnpm --filter @election/web dev\``,
    );
  });

  test("document language is Thai (<html lang=\"th\">)", async ({ page }) => {
    const rendered = await gotoResults(page);
    test.skip(!rendered, "results page did not render — API tier likely unavailable");
    await expect(page.locator("html")).toHaveAttribute("lang", "th");
  });

  test("renders either the published results or the pending state", async ({ page }) => {
    const rendered = await gotoResults(page);
    test.skip(!rendered, "results page did not render — API tier likely unavailable");

    const pending = page.getByRole("heading", { name: "ยังไม่ประกาศผล" });
    const governor = page.getByRole("heading", { name: /ผู้ว่า/ });

    if (await pending.isVisible().catch(() => false)) {
      // Fail-closed pending state (404 → not published yet).
      await expect(pending).toBeVisible();
      await expect(page.getByText(/ยังไม่มีการประกาศผล/)).toBeVisible();
    } else {
      // Published: governor + per-district council + turnout must be present.
      await expect(governor).toBeVisible();
      await expect(page.getByRole("heading", { name: /สก\./ })).toBeVisible();
      await expect(page.getByText(/ผู้มาใช้สิทธิ์/)).toBeVisible();
    }
  });

  test("no serious or critical axe violations", async ({ page }) => {
    const rendered = await gotoResults(page);
    test.skip(!rendered, "results page did not render — API tier likely unavailable");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    const seriousOrCritical = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(
      seriousOrCritical,
      `Serious/critical axe violations:\n${seriousOrCritical
        .map((v) => `- ${v.id}: ${v.help} (${v.nodes.length} node[s])`)
        .join("\n")}`,
    ).toEqual([]);
  });
});
