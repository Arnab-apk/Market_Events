import { expect, test } from "@playwright/test";

test("the offline desk compares ranked evidence, traces its inputs and replays an earlier cutoff", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Investment desk" })).toBeVisible();
  await expect(page.getByText("Synthetic research data")).toBeVisible();
  const ranking = page.getByRole("region", { name: "Company rankings" });
  await expect(ranking).toBeVisible();
  const seedDemo = page.getByRole("button", { name: "Load synthetic demo" });
  if (await seedDemo.isVisible()) await seedDemo.click();
  await expect(ranking.getByRole("heading", { name: "Shortlist 2", exact: true })).toBeVisible();
  await expect(ranking.getByRole("button", { name: /Asian Paints/ })).toHaveAttribute("aria-pressed", "true");
  await ranking.getByRole("button", { name: /Pidilite Industries/ }).click();
  const evidence = page.getByRole("region", { name: "Evidence for Pidilite Industries" });
  await expect(evidence.getByText("Rank #2 · Shortlisted")).toBeVisible();
  await evidence.getByText("Compare two companies").click();
  await expect(evidence.getByRole("table")).toContainText("ASIANPAINT");
  await evidence.getByRole("combobox").selectOption("NSE:BERGEPAINT");
  await expect(evidence.getByRole("table")).toContainText("Filtered out");

  await page.getByRole("button", { name: "Inspect this pipeline" }).click();
  const inspector = page.getByRole("region", { name: "Pipeline inspector" });
  await expect(inspector).toBeFocused();
  const agentRun = inspector.getByRole("region", { name: "Multi-agent ranking" });
  await expect(agentRun.getByRole("listitem").locator("strong")).toHaveText([
    "Evidence agent", "Market data agent", "Global policy agent", "Ranking agent",
  ]);
  await expect(agentRun.getByRole("listitem").filter({ hasText: "Global policy agent" })).toContainText("skipped");
  const models = inspector.getByRole("region", { name: "Model statistics" });
  await expect(models).toContainText(/\d+ recorded calls? · .* ms summed call time/);
  await expect(models).toContainText("Input tokens");
  await inspector.getByText(/Model call records \(\d+\)/).click();
  await expect(inspector.getByText(/Tokens in .* · out /).first()).toBeVisible();
  await inspector.getByRole("button", { name: /Source article/ }).click();
  await expect(inspector.getByRole("blockquote")).toContainText("synthetic supply contract");
  await inspector.getByRole("button", { name: /Market inputs/ }).click();
  await inspector.getByRole("button", { name: "Load referenced observations" }).click();
  await expect(inspector.getByRole("status")).toContainText(/\d+ observations resolved · 0 missing/);

  const outlook = page.getByRole("region", { name: "Five-session price outlook" });
  await expect(outlook.getByText("Highest-ranked overlap · Asian Paints")).toBeVisible();
  await expect(outlook.getByRole("row", { name: /Pidilite Industries/ })).toContainText("Lower historical error");
  await outlook.getByText(/Pidilite Industries · \d+ historical test windows/).click();
  await expect(outlook.getByRole("table", { name: /Historical five-session/ })).toBeVisible();

  await page.getByLabel("Evidence cutoff (IST)").fill("2026-01-12T17:30");
  await page.getByRole("button", { name: "Run screen" }).click();
  await expect(ranking.getByText("No company met every rule at this cutoff.")).toBeVisible();
  await expect(outlook.getByText("No candidate passed both checks")).toBeVisible();
});

test("the investment desk fits a phone in dark mode", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("market-events-theme", "dark"));
  await page.goto("/");
  await expect(page.getByText("Synthetic research data")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { name: "Pipeline inspector" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("the real-company desk can inspect the official global policy signal at a past cutoff", async ({ page }) => {
  await page.goto("/?view=invest&workspace=local&universe=live");
  const option = page.getByLabel("Include global policy news");
  await expect(option).not.toBeChecked();
  await option.check();
  await page.getByLabel("Evidence cutoff (IST)").fill("2024-09-13T17:30");
  await page.getByRole("button", { name: "Run screen" }).click();
  const news = page.getByRole("complementary", { name: "Global policy news" });
  await expect(news.getByRole("link", { name: "European Central Bank rate cut" }))
    .toHaveAttribute("href", /www\.ecb\.europa\.eu.*ecb\.mp240912/);
});
