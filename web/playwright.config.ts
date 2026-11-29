import { defineConfig } from "@playwright/test";

// Expects a running Next site. Browser fixtures provide the service responses.
export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts$/,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    // Uses the locally installed Chrome so no browser download is needed; set
    // PLAYWRIGHT_CHANNEL=chromium to use Playwright's bundled build instead.
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    launchOptions: process.env.PLAYWRIGHT_SCREENSHOTS ? { args: ["--enable-unsafe-swiftshader"] } : undefined,
    trace: "off",
  },
});
