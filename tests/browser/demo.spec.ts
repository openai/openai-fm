import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { getCodeSnippet, languages, type Language } from "../../src/lib/codeSnippet";
import { LIBRARY, VOICES } from "../../src/lib/library";
import { snippetSources } from "../../src/lib/snippetSources";
import { wavHeader } from "../../src/lib/generateAudio";

const silence = Buffer.alloc(3 * 24000 * 2);
const body = Buffer.concat([wavHeader(silence.length), silence]);
const audio = { contentType: "audio/wav", body };

test.describe("legacy service workers", () => {
  test.use({ serviceWorkers: "allow" });

  for (const path of [
    "/worker-444eae9e2e1bdd6edd8969f319655e70.js",
    "/worker-fde83f8a10802a0aef280decffbc4f2c.js",
  ]) {
    test(`${path} installs and unregisters itself`, async ({ page }) => {
      await page.goto("/");
      await page.evaluate((url) => navigator.serviceWorker.register(url), path);
      await expect.poll(() => page.evaluate(async () =>
        (await navigator.serviceWorker.getRegistrations()).length
      )).toBe(0);
    });
  }
});

test("production server runs without API or database credentials", async ({
  request,
  page,
}) => {
  expect((await request.get("/api/generate")).status()).toBe(405);
  const share = await request.get(`/api/share?hash=${crypto.randomUUID()}`);
  expect(share.status()).toBe(404);
  expect((await request.get("/pressed.wav")).ok()).toBe(true);
  const response = await page.goto("/");
  const csp = response?.headers()["content-security-policy"];
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain("'unsafe-eval'");
  await expect(page.getByLabel("Script")).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.locator("footer").getByRole("alert")).toContainText(
    "API key"
  );
});

test("the packaged sample accepts local clients on both write routes", async ({ request, baseURL }) => {
  const options = { voice: "cedar", input: "Hello", prompt: "" };
  const headers = { origin: String(baseURL) };
  const other = { origin: "https://example.invalid" };
  const generate = (headers?: Record<string, string>) =>
    request.post("/api/generate", { headers, form: options });
  const share = (headers: Record<string, string>) =>
    request.post("/api/share", { headers, data: options });
  // This fixture has neither credentials nor storage.
  expect((await generate()).status()).toBe(503);
  expect((await generate(headers)).status()).toBe(503);
  expect((await share(headers)).status()).toBe(204);
  expect((await generate(other)).status()).toBe(403);
  expect((await share(other)).status()).toBe(403);
  expect((await share({ ...headers, "content-type": "text/plain" })).status()).toBe(415);
});

test("Play and pending Download share a single POST and edits invalidate it", async ({
  page,
}) => {
  const requests: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/generate*", async (route) => {
    const req = route.request();
    expect(req.method()).toBe("POST");
    expect(new URL(req.url()).search).toBe("");
    requests.push(req.postData() ?? "");
    await pending;
    await route.fulfill(audio);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Marin" }).click();
  await page.getByLabel("Script").fill("Hello?");
  await page.getByLabel("Vibe", { exact: true }).fill("With surprise");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Play").click();
  await expect(button("Cancel")).toBeVisible();
  const download = page.waitForEvent("download");
  await button("Download").click();
  await expect(button("Cancel download")).toBeVisible();
  release();
  const file = await download;
  expect(file.suggestedFilename()).toBe("openai-fm-marin-audio.wav");
  expect((await readFile(await file.path())).equals(body)).toBe(true);
  await button("Stop").click();
  expect(requests).toHaveLength(1);
  expect(Object.fromEntries(new URLSearchParams(requests[0]))).toEqual({
    input: "Hello?",
    prompt: "With surprise",
    voice: "marin",
  });

  await page.getByLabel("Script").fill("Updated");
  const second = page.waitForEvent("download");
  await button("Download").click();
  await second;
  await button("Play").click();
  await expect(button("Stop")).toBeVisible();
  expect(requests).toHaveLength(2);
  await page.getByLabel("Script").fill("");
  await expect(button("Play")).toBeDisabled();
});

test("voice and vibe buttons expose the current selection", async ({ page }) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const voices = VOICES.map((voice) => voice[0].toUpperCase() + voice.slice(1));
  const vibes = Object.keys(LIBRARY);
  // Read the attribute: getByRole's pressed: false also matches buttons without it.
  const withState = async (options: string[], pressed: boolean) => {
    const names = await page.locator(`[aria-pressed="${pressed}"]`).allTextContents();
    return names.filter((name) => options.includes(name));
  };
  await expect.poll(() => withState(voices, true)).toHaveLength(1);
  expect(await withState(voices, false)).toHaveLength(voices.length - 1);
  const [initialVibe, ...extraVibes] = await withState(vibes, true);
  expect(initialVibe).toBeDefined();
  expect(extraVibes).toEqual([]);

  await button("Marin").click();
  await expect.poll(() => withState(voices, true)).toEqual(["Marin"]);
  await button("Cedar").press("Enter");
  await expect.poll(() => withState(voices, true)).toEqual(["Cedar"]);
  expect(await withState(vibes, true)).toEqual([initialVibe]);

  const [nextVibe] = await withState(vibes, false);
  await button(nextVibe).press("Space");
  await expect.poll(() => withState(vibes, true)).toEqual([nextVibe]);

  // A custom direction no longer matches any preset.
  await page.getByLabel("Vibe", { exact: true }).fill("Speak slowly.");
  await expect.poll(() => withState(vibes, true)).toEqual([]);
  expect(await withState(voices, true)).toEqual(["Cedar"]);

  // Play, Download and Share are commands, not choices.
  for (const name of ["Play", "Download", "Share"]) {
    await expect(button(name)).not.toHaveAttribute("aria-pressed");
  }
});

test("cancel and retry leave the player usable", async ({ page }) => {
  let attempts = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/generate*", async (route) => {
    attempts++;
    if (attempts === 1) {
      await pending;
      return route.abort();
    }
    if (attempts === 2) return route.fulfill({ status: 429 });
    await route.fulfill(audio);
  });
  await page.goto("/");
  const play = page.getByRole("button", { name: "Play" });
  await play.click();
  await expect.poll(() => attempts).toBe(1);
  await page.getByRole("button", { name: "Cancel" }).click();
  release();
  await play.click();
  await expect(page.locator("footer").getByRole("alert")).toContainText(
    "Too many requests"
  );
  await play.click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(page.locator("footer").getByRole("alert")).toHaveCount(0);
});

test("a model denial releases both Play and Download for retry", async ({ page }) => {
  let attempts = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/generate", async (route) => {
    if (++attempts === 1) {
      await pending;
      return route.fulfill({
        status: 403,
        headers: { "X-Generation-Error": "model_not_found" },
        body: "private",
      });
    }
    if (attempts === 2) return route.fulfill({ status: 403, body: "private" });
    await route.fulfill(audio);
  });
  await page.goto("/");
  const play = page.getByRole("button", { name: "Play", exact: true });
  const download = page.getByRole("button", { name: "Download", exact: true });
  const alert = page.locator("footer").getByRole("alert");
  await play.click();
  await download.click();
  await expect(page.getByRole("button", { name: "Cancel download" })).toBeVisible();
  release();
  await expect(alert).toContainText("access to gpt-realtime-2.1-mini");
  await expect(alert).not.toContainText("private");
  await expect(play).toBeEnabled();
  await download.click();
  await expect(alert).toContainText("Audio unavailable");
  await play.click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(alert).toHaveCount(0);
  expect(attempts).toBe(3);
});

test("the language picker displays and copies each example on a narrow screen", async ({
  context, page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const options = { voice: "cedar", input: 'Hello "FM"! 🎙️', prompt: "Speak slowly." };
  await page.getByRole("button", { name: "Cedar" }).click();
  await page.getByLabel("Script").fill(options.input);
  await page.getByLabel("Vibe", { exact: true }).fill(options.prompt);
  await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
  await page.getByRole("switch", { name: "Show code" }).click();
  const picker = page.getByRole("combobox", { name: "Code language" });
  await expect(picker.locator("option")).toHaveText(Object.values(languages));
  for (const language of Object.keys(languages) as Language[]) {
    await picker.selectOption(language);
    const expected = getCodeSnippet(language, options, snippetSources);
    const editor = page.locator(".cm-content");
    await expect(editor).toContainText(expected.split("\n")[0]);
    // CodeMirror only renders lines near the viewport. Read each screen in turn.
    const rendered = await page.locator(".cm-scroller").evaluate(async (el) => {
      let text = "";
      const height = el.clientHeight;
      if (!height) throw new Error("Code editor has no visible height");
      for (let y = 0; y < el.scrollHeight; y += height) {
        el.scrollTop = y;
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        text += el.textContent;
      }
      return text;
    });
    expect(rendered).toContain(options.voice);
    expect(rendered).toContain(options.prompt);
    expect(rendered).toContain("🎙️");
    for (const name of ["Copy", "Copy code"]) {
      await page.evaluate(() => navigator.clipboard.writeText(""));
      await page.getByRole("button", { name, exact: true }).click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
    }
    await expect(page.getByRole("main").getByRole("button", { name: "Copied code" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.getByRole("button", { name: "Back to voice editor" }).press("Enter");
  await expect(page.getByLabel("Script")).toHaveValue(options.input);
  await expect(page.getByRole("switch", { name: "Show code" })).not.toBeChecked();
});

test("inline Copy stays beside the language picker across screen sizes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("switch", { name: "Show code" }).click();
  const picker = page.getByRole("combobox", { name: "Code language" });
  const copy = page.getByRole("button", { name: "Copy code" });
  await picker.selectOption("ts");
  await page.evaluate(async () => { await document.fonts.ready; });
  for (const width of [320, 371, 375, 384, 385, 390, 667, 768, 1280]) {
    await page.setViewportSize({ width, height: 667 });
    const select = await picker.boundingBox();
    const button = await copy.boundingBox();
    if (!select || !button) throw new Error(`Missing code controls at ${width}px`);
    expect(button.x).toBeGreaterThanOrEqual(select.x + select.width);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    expect(Math.abs(button.y - select.y)).toBeLessThan(2);
  }
});

test("keyboard users can scroll a long example and tab out after a failed copy", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("switch", { name: "Show code" }).click();
  const picker = page.getByRole("combobox", { name: "Code language" });
  await picker.selectOption("go");
  await expect(page.locator(".cm-content")).toContainText("package main");
  await picker.press("Tab");
  const copy = page.getByRole("button", { name: "Copy code" });
  await expect(copy).toBeFocused();
  const before = await copy.boundingBox();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.execCommand = () => false;
  });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Copy failed");
  await expect(copy).toBeFocused();
  expect(await copy.boundingBox()).toEqual(before);
  await page.keyboard.press("Tab");
  const editor = page.getByRole("textbox", { name: "Code snippet" });
  await expect(editor).toBeFocused();
  await editor.press("PageDown");
  await expect.poll(() => page.locator(".cm-scroller").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await editor.press("Tab");
  await expect(editor).not.toBeFocused();
});

test("Copy reports failure, retries and resets when the snippet changes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("switch", { name: "Show code" }).click();
  await expect(page.locator(".cm-content")).toContainText("from openai import AsyncOpenAI");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => { throw new Error("denied"); } },
    });
    document.execCommand = () => false;
  });
  const copy = page.getByRole("button", { name: "Copy", exact: true });
  const alert = page.locator("footer").getByRole("alert");
  await copy.click();
  await expect(alert).toContainText("Copy failed");
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => {
      if (!text.includes("response.create")) throw new Error("missing snippet");
    };
  });
  await copy.click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await page.getByRole("combobox", { name: "Code language" }).selectOption("ts");
  await expect(copy).toBeVisible({ timeout: 750 });
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => {
      if (!text.includes("openai/realtime/websocket") || !text.includes("const chunks: Buffer[]")) {
        throw new Error("expected the TypeScript snippet");
      }
    };
  });
  await copy.click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
});

test("Share keeps the link available when copying fails", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => { throw new Error("denied"); } },
    });
    document.execCommand = () => false;
  });
  await page.getByRole("button", { name: "Share" }).click();
  const dialog = page.getByRole("dialog");
  const link = dialog.getByRole("textbox", { name: "Share link" });
  const url = await link.inputValue();
  await dialog.getByRole("button", { name: "Copy" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Copy failed");
  await expect(link).toBeFocused();
  expect(await link.evaluate((el: HTMLInputElement) =>
    el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0)
  )).toBe(url);
  await page.evaluate((url) => {
    navigator.clipboard.writeText = async (text) => {
      if (text !== url) throw new Error("wrong link");
    };
  }, url);
  await dialog.getByRole("button", { name: "Copy" }).click();
  await expect(dialog).toHaveCount(0);
});

test("Reset restores the preset script from the keyboard", async ({ page }) => {
  await page.goto("/");
  const script = page.getByLabel("Script");
  const original = await script.inputValue();
  await script.fill("Changed");
  await page.getByRole("button", { name: "Reset" }).press("Enter");
  await expect(script).toHaveValue(original);
});

test("Share without storage keeps the script in the URL fragment", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/share") requests.push(request.method());
  });
  await page.goto("/");
  const input = "Literal #1 + quotes & こんにちは";
  await page.getByLabel("Script").fill(input);
  await page.getByRole("button", { name: "Share" }).click();
  const link = await page.getByRole("dialog").getByRole("textbox").inputValue();
  expect(new URLSearchParams(new URL(link).hash.slice(1)).get("input")).toBe(input);
  // Open the shared link as a new document, as a recipient would.
  await page.goto("about:blank");
  await page.goto(link);
  await expect(page.getByLabel("Script")).toHaveValue(input);
  expect(requests).toHaveLength(0);
});

test("a blocked Play reuses the generated recording on the next click", async ({ page }) => {
  let generations = 0;
  await page.route("**/api/generate*", async (route) => {
    generations++;
    await route.fulfill(audio);
  });
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!this.src.startsWith("blob:")) return play.call(this);
      HTMLMediaElement.prototype.play = play;
      return Promise.reject(new DOMException("Playback blocked", "NotAllowedError"));
    };
  });
  await page.goto("/");
  const play = page.getByRole("button", { name: "Play", exact: true });
  await play.click();
  await expect(page.locator("footer").getByRole("alert")).toContainText("Play again");
  await play.click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  expect(generations).toBe(1);
});
