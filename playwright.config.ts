import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

const bundle = process.env.FM_BUNDLE_DIR;

export default defineConfig({
  testDir: "./tests/browser",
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
      POSTGRES_URL: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
