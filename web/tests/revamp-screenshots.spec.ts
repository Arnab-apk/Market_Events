import { expect, test } from "@playwright/test";
import { mockLiveDesk } from "./fixtures/live-desk";

test.describe("Investment Desk screenshot set", () => {
  test.skip(!process.env.PLAYWRIGHT_SCREENSHOTS, "Set PLAYWRIGHT_SCREENSHOTS=1 to write the four screenshots");
  for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    for (const theme of ["light", "dark"] as const) {
      const basename = `invest-${viewport.width}x${viewport.height}-${theme}`;
      test(basename, async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
        await page.addInitScript(theme => localStorage.setItem("market-events-theme", theme), theme);
        await mockLiveDesk(page);
        await page.goto("/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.getByRole("heading", { level: 1, name: "What could be known at 16:30 IST?" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Run screen" })).toBeEnabled();
        await expect(page.getByRole("option", { name: /Asian Paints/ })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
        await page.screenshot({ path: `tests/screenshots/revamp/${basename}.png`, animations: "disabled" });
        expect(errors).toEqual([]);
      });
    }
  }
});
