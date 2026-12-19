// Browser tests (tests/e2e): the pages in real browsers (Chromium and WebKit, the engine of Safari), served by the
// local server (tools/dev-server.mjs), which never talks to the public server. Every test starts with empty
// storage (a new browser context).
//
//   npm ci && npx playwright install chromium webkit     # once
//   npm run test:e2e
//   PW_CHANNEL=chrome npm run test:e2e                   # the Google Chrome installed on this computer, in place of
//                                                        # the downloaded Chromium
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 8797);
const chromium = process.env.PW_CHANNEL ? { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL } : devices["Desktop Chrome"];

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${PORT}/`, locale: "ja-JP", trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: chromium },
    { name: "webkit", use: devices["Desktop Safari"] },
  ],
  webServer: {
    command: `node tools/dev-server.mjs ${PORT}`,
    env: { CREATE_PER_MIN: "1000" },     // the tests hand out many surveys, experiments and packs within a minute
    url: `http://127.0.0.1:${PORT}/survey/edit.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
