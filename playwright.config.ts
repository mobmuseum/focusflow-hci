import { defineConfig, devices } from "@playwright/test";
// Apply isolation to the runner and its researcher CLI subprocesses as well as the server.
process.env.DATABASE_URL = "";
process.env.VERCEL = "";
process.env.AUTH_COOKIE_SECURE = "false";
const testDatabase =
  process.env.PLAYWRIGHT_TEST_DB ?? `.data/e2e-${Date.now()}.sqlite`;
process.env.PLAYWRIGHT_TEST_DB = testDatabase;
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
    reducedMotion: "reduce",
    actionTimeout: 15000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.PLAYWRIGHT_CHANNEL || "msedge",
      },
    },
  ],
  webServer:
    process.env.PLAYWRIGHT_EXTERNAL_SERVER === "true"
      ? undefined
      : {
          command:
            "node --experimental-strip-types scripts/playwright-server.mjs",
          url: "http://127.0.0.1:3100/login",
          reuseExistingServer: false,
          timeout: 120000,
          env: {
            FOCUSFLOW_DB_PATH: testDatabase,
            ALLOW_CONDITION_SWITCH: "true",
          },
        },
});
