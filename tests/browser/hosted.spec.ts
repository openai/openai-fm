import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { expect, test } from "@playwright/test";

test("hosted default and download denial on a narrow screen", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/generate", async route => {
    const form = new URLSearchParams(route.request().postData() ?? "");
    expect(form.get("intent")).toBe("download");
    expect(form.get("voice")).toBe("marin");
    await route.fulfill({ status: 429, headers: { "X-Demo-Error": "download" } });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Marin" })).toHaveAttribute("data-selected", "");
  await page.getByRole("button", { name: "Download" }).click();
  const footer = page.locator("footer");
  await expect(footer.getByRole("alert")).toContainText("weekly download limit");
  await expect(footer.getByRole("link")).toHaveAttribute("href", /guides\/realtime/);
  await footer.screenshot({ path: info.outputPath("quota.png") });
});

test("Japanese quota notice fits the mobile editor", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/generate", async route => {
    const form = new URLSearchParams(route.request().postData() ?? "");
    expect(form.get("input")).toMatch(/[ぁ-ん]/);
    expect(form.get("voice")).toBe("marin");
    await route.fulfill({ status: 429, headers: { "X-Demo-Error": "generation" } });
  });
  await page.goto("/");
  await page.getByLabel("Display language").selectOption("ja");
  await page.getByRole("button", { name: "再生" }).click();
  await expect(page.locator("footer").getByRole("alert")).toContainText("本日生成できる音声の上限");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("quota.png") });
});

test("saved voices win over the hosted default for both link formats", async ({ page }) => {
  await page.goto("/#input=Hello&prompt=&voice=cedar");
  await expect(page.getByRole("button", { name: "Cedar" })).toHaveAttribute("data-selected", "");
  const pending = Promise.withResolvers<void>();
  await page.route("**/api/share?*", async route => {
    await pending.promise;
    await route.fulfill({ json: { input: "Hi", prompt: "", voice: "nova" } });
  });
  await page.goto(`/?saved#${crypto.randomUUID()}`);
  await expect(page.getByRole("button", { name: "Marin" })).toHaveAttribute("data-selected", "");
  pending.resolve();
  await expect(page.getByText(/shared voice nova is unavailable/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Coral" })).toHaveAttribute("data-selected", "");
});

test.describe("legacy worker", () => {
  test.use({ serviceWorkers: "allow" });
  test("an active hosted worker upgrades and unregisters", async ({ page, request }) => {
    const path = "/worker-20260303-rate-limit.js";
    const retirement = await request.get(path);
    expect(retirement.ok()).toBe(true);
    // An isolated origin lets Chrome update the same worker URL across releases.
    const fixture = new URL("./fixtures/active-worker.ts", import.meta.url);
    let script = stripTypeScriptTypes(await readFile(fixture, "utf8"));
    const server = createServer((req, res) => {
      res.setHeader("cache-control", "no-store");
      if (req.url === path) {
        res.setHeader("content-type", "text/javascript");
        res.end(script);
      } else {
        res.setHeader("content-type", "text/html");
        res.end("<!doctype html><title>Worker upgrade</title>");
      }
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw Error("Missing worker test address");
      await page.goto(`http://127.0.0.1:${address.port}`);
      await page.evaluate(async url => {
        await navigator.serviceWorker.register(url);
        await navigator.serviceWorker.ready;
      }, path);
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
      script = await retirement.text();
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update().then(() => {}));
      await expect.poll(() => page.evaluate(async () =>
        (await navigator.serviceWorker.getRegistrations()).length
      )).toBe(0);
    } finally {
      server.close();
    }
  });
});
