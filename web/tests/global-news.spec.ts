import { expect, test } from "@playwright/test";

test("global news filters headlines and explains the selected NSE channel on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const issued = "2026-11-28T09:30:00Z";
  await page.route("**/api/research/global-news?*", route => route.fulfill({
    json: {
      checked_at: issued,
      sources: [
        { name: "Business feed", region: "Asia", status: "current", latest: issued },
        { name: "Policy feed", region: "US", status: "unavailable", latest: null },
      ],
      stories: [
        { title: "Crude oil rises", source: "Business feed", topic: "energy", region: "Asia", url: "https://example.test/crude", published_at: issued },
        { title: "Interest rates rise", source: "Business feed", topic: "rates", region: "Asia", url: "https://example.test/rates", published_at: issued },
      ],
      channels: {
        energy: { name: "Energy and shipping", why: "Fuel costs can rise.", check: "Check Brent.", watch: ["INDIGO"] },
        rates: { name: "Rates and inflation", why: "Financing costs can rise.", check: "Check bond yields.", watch: ["NIFTYBANK"] },
      },
    },
  }));
  await page.goto("/?view=news&workspace=demo&universe=demo");
  await expect(page.getByRole("heading", { name: "Global news" })).toBeVisible();
  await expect(page.locator(".demo-ribbon")).toHaveCount(0);
  const interests = page.getByRole("group", { name: "What types of stocks interest you?" });
  await interests.getByRole("checkbox", { name: "Energy", exact: true }).check();
  await page.getByRole("button", { name: "Apply interests" }).click();
  await expect(page.getByRole("button", { name: /Crude oil rises/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Interest rates rise/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Edit stock interests" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Crude oil rises/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Interest rates rise/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit stock interests" }).click();
  await page.getByRole("button", { name: "Show all news" }).click();
  await page.getByLabel("Topic").selectOption("rates");
  const detail = page.getByRole("region", { name: "Potential NSE impact" });
  await expect(detail.getByText("Check bond yields.")).toBeVisible();
  await expect(detail.getByText("NIFTYBANK")).toBeVisible();
  await expect(detail.getByRole("link", { name: "Open original at Business feed" })).toHaveAttribute("href", "https://example.test/rates");
  await page.getByLabel("Source coverage").selectOption("US");
  await expect(page.getByText("No headlines match your selected interests and filters.")).toBeVisible();
  await page.getByText("Source status", { exact: true }).click();
  await expect(page.getByText("US · Unavailable")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
