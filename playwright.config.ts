import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./tests/browser",
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    serviceWorkers: "block",
  },
  webServer: {
    command: "npm start -- --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: false,
    env: {
      OPENAI_API_KEY: "",
      POSTGRES_URL: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
