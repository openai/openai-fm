import { expect, test } from "@playwright/test";
import { locales } from "../../src/lib/messages";

test("switching examples is reversible and remembers the display language", async ({ page }) => {
  await page.goto("/");
  const input = page.locator("#input");
  const prompt = page.locator("#prompt");
  const script = await input.inputValue();
  const direction = await prompt.inputValue();
  await page.getByLabel("Display language").selectOption("ja");
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(input).toHaveValue(/[ぁ-ん]/);
  await expect(prompt).toHaveValue(/[ぁ-ん]/);
  await page.getByLabel("表示言語").selectOption("en");
  await expect(input).toHaveValue(script);
  await expect(prompt).toHaveValue(direction);
  await page.getByLabel("Display language").selectOption("ja");
  await page.reload();
  await expect(page.getByLabel("表示言語")).toHaveValue("ja");
  await page.getByLabel("話し方の候補を入れ替える").click();
  await expect(page.getByLabel("台本")).toHaveValue(/[ぁ-ん]/);
  await expect(prompt).toHaveValue(/[ぁ-ん]/);
});

test("switching languages preserves either edit on its own", async ({ page }) => {
  await page.goto("/");
  const input = page.locator("#input");
  const prompt = page.locator("#prompt");
  const original = await prompt.inputValue();
  await input.fill("私の台本");
  await page.getByLabel("Display language").selectOption("ja");
  await expect(input).toHaveValue("私の台本");
  await expect(prompt).toHaveValue(original);
  await page.getByRole("button", { name: "リセット" }).click();
  const script = await input.inputValue();
  await prompt.fill("ゆっくり");
  await page.getByLabel("表示言語").selectOption("en");
  await expect(prompt).toHaveValue("ゆっくり");
  await expect(input).toHaveValue(script);
});

test("editing, code selection and error messages survive a language switch", async ({ context, page }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByLabel("Script").fill("明日の天気は？");
  await page.getByLabel("Vibe", { exact: true }).fill("やさしく");
  await page.getByLabel("Show code").click();
  await page.getByLabel("Code language").selectOption("ts");
  await page.getByLabel("Display language").selectOption("ja");
  await expect(page.getByLabel("プログラミング言語")).toHaveValue("ts");
  await expect(page.getByLabel("コード例")).toContainText("openai/realtime/websocket");
  await page.getByRole("button", { name: "コピー", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("明日の天気は？");
  await page.getByLabel("音声エディターに戻る").click();
  await expect(page.getByLabel("台本")).toHaveValue("明日の天気は？");
  await expect(page.getByLabel("話し方", { exact: true })).toHaveValue("やさしく");
  await page.getByRole("button", { name: "共有" }).click();
  const link = await page.getByLabel("共有リンク").inputValue();
  expect(new URLSearchParams(new URL(link).hash.slice(1)).get("input")).toBe("明日の天気は？");
  await page.getByLabel("閉じる").click();
  await page.getByRole("button", { name: "再生" }).click();
  const alert = page.locator("footer").getByRole("alert");
  await expect(alert).toContainText("API キー");
  await page.getByLabel("表示言語").selectOption("en");
  await expect(alert).toContainText("API key");
});

test("a shared Japanese preset stays verbatim in either language", async ({ page }) => {
  const { input, prompt, voice } = locales.ja.library.Calm;
  await page.goto(`/#${new URLSearchParams({ input, prompt, voice })}`);
  await expect(page.locator("#input")).toHaveValue(input);
  await page.getByLabel("Display language").selectOption("ja");
  await page.getByLabel("表示言語").selectOption("en");
  await expect(page.locator("#input")).toHaveValue(input);
  await expect(page.locator("#prompt")).toHaveValue(prompt);
});

test("language switching still works when preferences cannot be stored", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() { throw new DOMException("Storage disabled", "SecurityError"); },
    });
  });
  await page.goto("/#input=Hello&prompt=&voice=nova");
  await expect(page.getByRole("status")).toContainText("nova");
  await page.getByLabel("Display language").selectOption("ja");
  await expect(page.getByRole("status")).toContainText("「coral」に変更しました");
  await expect(page.getByLabel("台本")).toHaveValue("Hello");
  await expect(page.getByLabel("話し方", { exact: true })).toHaveValue("");
});

test("all display languages work on a narrow screen and persist on reload", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  const picker = page.locator("header select");
  await expect(picker.locator("option")).toHaveText(Object.values(locales).map(({ name }) => name));
  const original = await page.locator("#input").inputValue();
  const preset = Object.values(locales.en.library).find(entry => entry.input === original);
  if (!preset) throw new Error("Missing initial example");
  for (const [id, { messages, library }] of Object.entries(locales)) {
    await picker.selectOption(id);
    await expect(page.locator("html")).toHaveAttribute("lang", id);
    await expect(picker).toHaveAccessibleName(messages.language);
    await expect(page.locator("#input")).toHaveValue(library[preset.name].input);
    await expect(page.locator("#prompt")).toHaveValue(library[preset.name].prompt);
    await expect(page.getByRole("button", { name: messages.play, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
  await page.reload();
  await expect(picker).toHaveValue("es");
  await page.getByLabel(locales.es.messages.refresh).click();
  const updated = await page.locator("#prompt").inputValue();
  expect(Object.values(locales.es.library).some(entry => entry.prompt === updated)).toBe(true);
});
