import { expect, test } from "@playwright/test";

const DEMO = "workspace=demo&universe=demo";
const SCOPE = { workspace: "demo", universe: "demo" };

test("old Home, Portfolio and Lab links open the simpler Investment Desk", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const view of ["home", "portfolio", "lab"]) {
    await page.goto(`/?view=${view}&${DEMO}`);
    await expect(page.getByRole("heading", { level: 1, name: "Investment desk" })).toBeVisible();
  }
  const main = page.getByRole("navigation", { name: "Main" });
  await expect(main.getByRole("link")).toHaveText(["Invest", "News", "Analyse", "Evidence"]);
  for (const endpoint of ["paper/screen", "paper-preview", "portfolio"]) {
    const response = await request.post(`/api/research/${endpoint}`, { params: SCOPE, data: {} });
    expect(response.status()).toBe(404);
  }
  expect((await request.get("/api/portfolio/upstox")).status()).toBe(404);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("saved evidence links open and export the original analysis", async ({ page, request }) => {
  const workspace = await (await request.get("/api/research/workspace", { params: SCOPE })).json();
  const run = workspace.runs.find((record: { run_id: string; assessment: unknown }) => record.assessment);
  expect(run).toBeTruthy();
  await page.goto(`/?view=saved&${DEMO}&run=${encodeURIComponent(run.run_id)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Evidence" })).toBeVisible();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download snapshot" }).click();
  expect((await file).suggestedFilename()).toBe(`case-${run.run_id}.json`);
  await page.getByRole("link", { name: "Compare methods" }).click();
  await expect(page.getByRole("heading", { name: "Method usage" })).toBeVisible();
});

test("Analyse runs a recorded article and displays its verdict", async ({ page }) => {
  await page.goto(`/?${DEMO}`);
  await page.getByRole("link", { name: "Analyse", exact: true }).click();
  await page.getByRole("button", { name: "Run recorded replay", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Verdict", exact: true })).toBeVisible();
  await expect(page.getByText(/recorded replay/i).first()).toBeVisible();
});

test("settings expose imports, provider connections and appearance", async ({ page }) => {
  await page.goto(`/?${DEMO}`);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(sections.getByRole("link")).toHaveText(["Import data", "Connections", "Appearance"]);
  await sections.getByRole("link", { name: "Connections" }).click();
  await expect(page.getByRole("heading", { name: "Refresh recent prices and news" })).toBeVisible();
  await sections.getByRole("link", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: /Dark/ }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
