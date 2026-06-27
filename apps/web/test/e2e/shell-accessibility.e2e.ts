/**
 * Web shell accessibility smoke (task 12.3).
 *
 * Critical path (testing-strategy.md): "accessibility smoke (axe) ของ shell".
 * Exercises the Next.js (SSR) shell rendered by `apps/web/src/app/layout.tsx`
 * against the WCAG 2.1 AA baseline the shell was built for:
 *   - no *critical* axe violations on the landing page,
 *   - the skip-to-content link is the FIRST focusable element (WCAG 2.4.1),
 *   - `<html lang="th">` so assistive tech announces the correct language
 *     (WCAG 3.1.1),
 *   - keyboard focus order reaches the <main> landmark via the skip link.
 *
 * Robustness (offline-safe): this suite needs the web dev server running at the
 * configured base URL. The root Playwright config cannot start it here (this
 * file may only live under test/e2e/**), so each test is *skipped* — never
 * hard-failed — when the base URL is unreachable. Start the server with
 * `pnpm --filter @election/web dev` (or set E2E_BASE_URL) to run for real.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Base URL of the running web shell (mirrors the root config default). */
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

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

test.describe("web shell — accessibility smoke", () => {
  let reachable = false;

  test.beforeAll(async () => {
    reachable = await isReachable(BASE_URL);
  });

  test.beforeEach(() => {
    test.skip(
      !reachable,
      `web shell not reachable at ${BASE_URL} — start it with \`pnpm --filter @election/web dev\``,
    );
  });

  test("landing page has no critical axe violations", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    const critical = results.violations.filter((v) => v.impact === "critical");
    expect(
      critical,
      `Critical axe violations:\n${critical
        .map((v) => `- ${v.id}: ${v.help} (${v.nodes.length} node[s])`)
        .join("\n")}`,
    ).toEqual([]);
  });

  test("document language is Thai (<html lang=\"th\">)", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "th");
  });

  test("skip link is the first focusable element", async ({ page }) => {
    await page.goto("/");

    // First Tab from the top of the document must land on the skip link.
    await page.keyboard.press("Tab");

    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      return el === null
        ? null
        : {
            tag: el.tagName.toLowerCase(),
            href: el.getAttribute("href"),
          };
    });

    expect(focused?.tag).toBe("a");
    expect(focused?.href).toBe("#main-content");
  });

  test("keyboard focus order reaches the main content landmark", async ({ page }) => {
    await page.goto("/");

    // Focus the skip link, then activate it; focus must move to <main>.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");

    const activeId = await page.evaluate(() => document.activeElement?.id ?? null);
    expect(activeId).toBe("main-content");

    await expect(page.locator("#main-content")).toBeFocused();
  });
});
