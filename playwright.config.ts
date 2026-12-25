import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

const bundle = process.env.FM_BUNDLE_DIR;
const hosted = process.env.FM_TEST_HOSTED === "1";

export default defineConfig({
  testDir: "./tests/browser",
  ...(hosted ? { testMatch: "hosted.spec.ts" } : { testIgnore: "hosted.spec.ts" }),
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    serviceWorkers: "block",
  },
  webServer: {
    cwd: bundle,
    command: bundle
      ? "node server.js"
      : "npm start -- --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: false,
    env: {
      HOSTNAME: "127.0.0.1",
      PORT: "3100",
      OPENAI_API_KEY: "",
      FM_PUBLIC_ORIGIN: "",
      POSTGRES_URL: "",
      FM_HOSTED: hosted ? "1" : "",
      FM_HOSTED_KEY: "",
      FM_DAILY_LIMIT: "",
      FM_WEEKLY_LIMIT: "",
      FM_APPROVED_LIMITS: "",
      VERCEL_ENV: "preview",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
