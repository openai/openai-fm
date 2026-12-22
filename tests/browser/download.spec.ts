import { expect, test } from "@playwright/test";
import { wavHeader } from "../../src/lib/generateAudio";

for (const failure of [
  "setup", "network", "http", "body", "empty audio", "HTML", "url", "append", "click",
]) {
  test(`Download recovers from ${failure} failure without leaking resources`, async ({ page }) => {
    const wav = Buffer.concat([wavHeader(2), Buffer.alloc(2)]);
    let retry = false;
    await page.route("**/api/generate", (route) => {
      if (!retry) {
        if (failure === "network") return route.abort();
        if (failure === "http") return route.fulfill({ status: 500 });
        if (failure === "empty audio") return route.fulfill({ contentType: "audio/wav", body: "" });
        if (failure === "HTML") return route.fulfill({ contentType: "text/html", body: "error" });
      }
      return route.fulfill({ contentType: "audio/wav", body: wav });
    });
    await page.goto("/");
    const button = page.getByRole("button", { name: "Download" });
    await expect(button).toBeVisible();

    const urls = await page.evaluateHandle((failure) => {
      const urls = { created: [] as string[], revoked: [] as string[] };
      const create = URL.createObjectURL;
      const revoke = URL.revokeObjectURL;
      URL.createObjectURL = (blob) => {
        const url = create(blob);
        urls.created.push(url);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        urls.revoked.push(url);
        revoke(url);
      };

      // Fail exactly once, then exercise the real browser API on retry.
      const failOnce = (target: object, key: string) => {
        const original = Reflect.get(target, key);
        // Must also be callable with new when replacing URLSearchParams.
        Reflect.set(target, key, function fail() {
          Reflect.set(target, key, original);
          throw new Error(failure);
        });
      };
      if (failure === "setup") failOnce(window, "URLSearchParams");
      if (failure === "body") failOnce(Response.prototype, "blob");
      if (failure === "url") failOnce(URL, "createObjectURL");
      if (failure === "append") failOnce(document.body, "appendChild");
      if (failure === "click") failOnce(HTMLAnchorElement.prototype, "click");
      return urls;
    }, failure);

    const downloads: string[] = [];
    page.on("download", (download) => downloads.push(download.suggestedFilename()));
    const alert = page.locator("footer").getByRole("alert");
    await button.click();
    await expect(alert).toBeVisible();
    await expect(button).toBeEnabled();
    expect(downloads).toHaveLength(0);
    const failed = await urls.jsonValue();
    expect(failed.revoked).toEqual(failed.created);
    expect(failed.created).toHaveLength(["append", "click"].includes(failure) ? 1 : 0);
    await expect(page.locator("a[download]")).toHaveCount(0);

    retry = true;
    const saved = page.waitForEvent("download");
    await button.click();
    await saved;
    await expect(alert).toHaveCount(0);
    await expect(button).toBeEnabled();
    expect(downloads).toHaveLength(1);
    const retried = await urls.jsonValue();
    expect(retried.revoked).toEqual(retried.created);
    expect(retried.created).toHaveLength(failed.created.length + 1);
    await expect(page.locator("a[download]")).toHaveCount(0);
  });
}
