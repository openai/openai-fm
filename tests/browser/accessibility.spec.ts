import { expect, test, type Page } from "@playwright/test";
import axeCore from "axe-core";
import { MAX_INPUT_LENGTH, MAX_PROMPT_LENGTH, VOICES } from "../../src/lib/library";

declare const axe: typeof axeCore;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("axe scans the editor, share dialog, generation error and code view", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Script" })).toBeVisible();
  await page.addScriptTag({ content: axeCore.source });
  const scan = async (state: string) => {
    const violations = await page.evaluate(async () => {
      await document.fonts.ready;
      const results = await axe.run({ resultTypes: ["violations"] });
      return results.violations.map(({ id, nodes }) => ({
        id,
        nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      }));
    });
    expect(violations, state).toEqual([]);
  };
  await scan("editor");
  await button(page, "Share").press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await scan("share dialog");
  await page.keyboard.press("Escape");
  await expect(button(page, "Share")).toBeFocused();
  await page.route("**/api/generate", (route) => route.fulfill({ status: 429 }));
  await button(page, "Play").press("Enter");
  await expect(page.locator("footer").getByRole("alert")).toBeVisible();
  await scan("generation error");
  await page.getByRole("switch").press("Space");
  await expect(page.getByRole("textbox", { name: "Code snippet" })).toBeVisible();
  await scan("code");
});

test("keyboard users can bypass the presets without losing a shared URL", async ({ page }) => {
  const hash = "#input=Hello&prompt=&voice=cedar";
  await page.goto(`/${hash}`);
  const script = page.getByRole("textbox", { name: "Script" });
  await expect(script).toHaveValue("Hello");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/voice editor/);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Voice", "Vibe", "Script"]);

  await page.keyboard.press("Tab");
  const skip = button(page, "Skip to script");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(script).toBeFocused();
  expect(new URL(page.url()).hash).toBe(hash);
  await expect(script).toHaveAccessibleDescription(`5 / ${MAX_INPUT_LENGTH} characters`);
  await expect(page.getByRole("textbox", { name: "Vibe" })).toHaveAccessibleDescription(
    `${MAX_PROMPT_LENGTH} character limit`
  );

  await script.fill("");
  for (const action of ["Play", "Download"]) {
    await expect(button(page, action)).toHaveJSProperty("disabled", true);
  }
  await page.keyboard.press("Tab");
  await expect(button(page, "Share")).toBeFocused();
});

test("shuffle and refresh announce the new choice and preserve edited text", async ({ page }) => {
  await page.goto("/");
  const voices = page.getByRole("group", { name: "Voice choices" });
  const vibes = page.getByRole("group", { name: "Vibe presets" });
  await expect(voices.locator("button[aria-pressed]")).toHaveCount(VOICES.length);
  const live = page.locator("main [aria-live=polite]");
  const script = page.getByRole("textbox", { name: "Script" });
  await script.fill("Keep my script");
  const shuffle = button(page, "Select random voice");
  await shuffle.press("Enter");
  await expect(shuffle).toBeFocused();
  const voice = await voices.getByRole("button", { pressed: true }).innerText();
  await expect(live).toContainText(voice, { ignoreCase: true });
  const refresh = button(page, "Generate new list of vibes");
  await refresh.press("Space");
  await expect(refresh).toBeFocused();
  await expect(live).toContainText(await vibes.getByRole("button", { pressed: true }).innerText());
  await expect(script).toHaveValue("Keep my script");
  await button(page, "Reset").press("Enter");
  await expect(script).toBeFocused();
  await expect(script).not.toHaveValue("Keep my script");
  await page.getByRole("textbox", { name: "Vibe" }).fill("Custom vibe");
  await script.fill("Custom script");
  await expect(button(page, "Reset")).toHaveCount(0);
});

test("blocked button sounds do not interrupt keyboard navigation", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException("Sound blocked", "NotAllowedError"));
  });
  await page.goto("/");
  const cedar = button(page, "Cedar");
  await cedar.press("Space");
  await expect(cedar).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("switch").press("Space");
  await expect(page.getByRole("textbox", { name: "Code snippet" })).toBeVisible();
  await button(page, "Back to voice editor").press("Enter");
  await expect(cedar).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("the share dialog traps focus and restores it on Escape, close and copy", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 220 });
  await page.goto("/");
  await page.addStyleTag({ content: "html { font-size: 175% }" });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.execCommand = () => true;
  });
  const share = button(page, "Share");
  const dialog = page.getByRole("dialog", { name: "Share Link" });
  const link = dialog.getByRole("textbox", { name: "Share link" });
  for (const action of ["Escape", "Close", "Copy"]) {
    await share.press("Space");
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Shift+Tab");
    await expect(button(page, "Close")).toBeFocused();
    await expect(button(page, "Close")).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport({ ratio: 1 });
    if (action === "Escape") await page.keyboard.press("Escape");
    else await button(page, action).press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(share).toBeFocused();
  }
  await expect(page.locator("footer [aria-live=polite]").filter({ hasText: "Link copied" })).toBeAttached();
});

test("code mode exposes a read-only snippet, a docs link and a keyboard return path", async ({ page }) => {
  await page.goto("/");
  const toggle = page.getByRole("switch", { name: "Show code" });
  await toggle.press("Space");
  const editor = page.getByRole("textbox", { name: "Code snippet" });
  await expect(editor).toHaveAttribute("aria-readonly", "true");
  await expect(page.getByRole("link", { name: "Docs" })).toHaveAttribute("href", /guides\/realtime/);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.execCommand = () => false;
  });
  const copy = button(page, "Copy");
  await copy.press("Enter");
  await expect(page.locator("footer").getByRole("alert")).toContainText("Copy failed");
  await expect(copy).toBeFocused();
  await button(page, "Back to voice editor").press("Enter");
  await expect(toggle).toBeFocused();
  await expect(toggle).not.toBeChecked();
});

test("fields announce the limit and clear the message after editing", async ({ page }) => {
  await page.goto("/");
  const live = page.locator("main [aria-live=polite]");
  for (const [name, limit] of [["Script", MAX_INPUT_LENGTH], ["Vibe", MAX_PROMPT_LENGTH]] as const) {
    const field = page.getByRole("textbox", { name });
    await field.fill("x".repeat(limit));
    await expect(live).toContainText(`${name} character limit reached`);
    await field.press("End");
    await field.press("y");
    await expect(field).toHaveValue("x".repeat(limit));
    await field.press("Backspace");
    await expect(live).toBeEmpty();
  }
});

test("narrow layouts keep keyboard focus above the footer and reflow with large text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const vibe = page.getByRole("textbox", { name: "Vibe" });
  const script = page.getByRole("textbox", { name: "Script" });
  await button(page, "Generate new list of vibes").press("Tab");
  for (const field of [vibe, script]) {
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS("outline-style", "solid");
    await expect.poll(() => field.evaluate((el) => {
      const footer = document.querySelector("footer")?.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return !!footer && rect.top >= 0 && rect.bottom <= footer.top;
    })).toBe(true);
    await page.keyboard.press("Tab");
  }
  await page.addStyleTag({ content: `
    html { font-size: 175% }
    * { letter-spacing: .12em; word-spacing: .16em; line-height: 1.5 }
  ` });
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(320);
  await page.getByRole("switch").press("Space");
  await expect(page.getByRole("combobox")).toBeVisible();
  expect(await width()).toBe(320);
});

test("reduced motion keeps Cancel available without an animated waveform", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pending = Promise.withResolvers<void>();
  await page.route("**/api/generate", async (route) => {
    await pending.promise;
    await route.abort();
  });
  try {
    await page.goto("/");
    await button(page, "Play").press("Space");
    const cancel = button(page, "Cancel");
    await expect(cancel).toBeFocused();
    await expect(page.locator("footer [aria-live=polite]").filter({ hasText: "Generating audio." })).toHaveCount(1);
    await expect(cancel.locator("span[aria-hidden=true]")).toBeHidden();
    await page.keyboard.press("Enter");
    await expect(button(page, "Play")).toBeFocused();
  } finally {
    pending.resolve();
  }
});
