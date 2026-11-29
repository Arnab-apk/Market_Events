import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { latestBar, mockLiveDesk } from "./fixtures/live-desk";

test("the desk opens an exact saved case and exports its evidence", async ({ page }) => {
  await mockLiveDesk(page);
  await page.goto("/?workspace=demo&universe=demo");
  await expect(page.getByRole("heading", { level: 1, name: /What could be known at/ })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveCount(4);
  for (const name of ["Invest", "News", "Analyse", "Evidence"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(page.getByText(/Demo mode|Load synthetic demo/)).toHaveCount(0);
  const ranking = page.getByRole("listbox", { name: "Shortlist", exact: true });
  await ranking.getByRole("option", { name: /Pidilite Industries/ }).click();
  const selected = page.getByRole("region", { name: "Evidence for Pidilite Industries" });
  await expect(selected.getByText("Rank #2 · Shortlisted")).toBeVisible();
  await selected.getByRole("button", { name: "Inspect this pipeline" }).click();
  const inspector = page.getByRole("region", { name: "Pipeline inspector" });
  await expect(inspector).toBeFocused();
  await inspector.getByRole("button", { name: /Source article/ }).click();
  await expect(inspector.getByRole("blockquote")).toContainText("new supply contract");
  await inspector.getByRole("button", { name: /Market inputs/ }).click();
  await inspector.getByRole("button", { name: "Load referenced observations" }).click();
  await expect(inspector.getByRole("status")).toContainText("1 observations resolved · 0 missing");
  await inspector.getByRole("link", { name: /Open saved run/ }).click();
  await page.waitForURL(/[?&]run=case-pidilitind/);
  const caseUrl = new URL(page.url());
  expect(caseUrl.searchParams.get("run")).toBe("case-pidilitind");
  expect(caseUrl.searchParams.get("workspace")).toBe("local");
  await page.reload();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download snapshot" }).click();
  const download = await file;
  expect(download.suggestedFilename()).toBe("case-case-pidilitind.json");
  const snapshot = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(snapshot.run.run_id).toBe("case-pidilitind");
  expect(snapshot.observations[0].observation_id).toBe("obs-PIDILITIND");
});

test("keyboard navigation and the cutoff work at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("market-events-theme", "dark"));
  await mockLiveDesk(page);
  await page.goto("/");
  const ranking = page.getByRole("listbox", { name: "Shortlist", exact: true });
  await ranking.focus();
  await page.keyboard.press("ArrowDown");
  await expect(ranking.getByRole("option", { name: /Pidilite Industries/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("canvas")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByLabel("Evidence cutoff (IST)").fill("2026-11-26T17:30");
  await page.getByRole("button", { name: "Run screen" }).click();
  await expect(page.getByRole("heading", { name: "No eligible assessments" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What could be known at 17:30 IST?" })).toBeVisible();
});

test("freshness uses the returned timestamp and turns amber after 26 hours", async ({ page }) => {
  await mockLiveDesk(page);
  await page.goto("/");
  const banner = page.getByRole("complementary", { name: "Data freshness" });
  await expect(banner).toHaveAttribute("data-state", "current");
  await expect(banner).toContainText("Data as of 27 Nov 2026");
  await expect(banner.locator("time")).toHaveAttribute("datetime", new Date(latestBar).toISOString());
  await page.unroute("**/api/research/**");
  await mockLiveDesk(page, { stale: true });
  await page.reload();
  await expect(banner).toHaveAttribute("data-state", "stale");
  await expect(banner).toContainText("More than 26 hours old");
  await expect(banner).toHaveCSS("background-color", "rgb(255, 240, 215)");
});

test("an exact saved run can be retried after a temporary failure", async ({ page }) => {
  await mockLiveDesk(page, { failCase: true });
  await page.goto("/?view=saved&run=case-pidilitind");
  await expect(page.getByRole("alert").filter({ hasText: "Case temporarily unavailable" })).toBeVisible();
  await page.getByRole("button", { name: "Retry saved run" }).click();
  await expect(page.getByRole("heading", { name: "Verdict" })).toBeVisible();
});

test("public views hide ledger actions and keep the saved case readable", async ({ page }) => {
  test.skip(!process.env.PLAYWRIGHT_PUBLIC, "Run against a local Next server with VERCEL=1");
  await mockLiveDesk(page);
  await page.goto("/?view=settings&tab=connections");
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();
  await expect(page.getByText("Data refreshes automatically each evening after NSE close.").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Import data|Connections/ })).toHaveCount(0);
  await page.goto("/?view=analyse");
  await expect(page.getByRole("heading", { name: "Verdict" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Analyse with configured models|Run all three methods/ })).toHaveCount(0);
  await page.goto("/?view=saved&run=case-pidilitind");
  await expect(page.getByRole("button", { name: "Download snapshot" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Request model explanation|Evaluate later outcomes/ })).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Run screen" })).toBeEnabled();
});

test("local refresh displays a partial provider report and its cutoff", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_PUBLIC), "Refresh controls are local only");
  await mockLiveDesk(page, { refresh: true });
  await page.goto("/?view=settings&tab=connections&company=NSE%3APIDILITIND");
  await page.getByRole("button", { name: "Refresh selected recent evidence" }).click();
  await expect(page.getByRole("heading", { name: "Provider report" })).toBeVisible();
  await expect(page.getByText(/Refresh cutoff/)).toContainText("27 Nov 2026");
  await expect(page.getByText("NSE:PIDILITIND · HTTP 429 while fetching daily candles")).toBeVisible();
});
