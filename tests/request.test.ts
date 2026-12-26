import assert from "node:assert/strict";
import { test } from "node:test";
import { sameOrigin } from "../src/hosted/request.ts";

delete process.env.FM_PUBLIC_ORIGIN;

function allowed(host: string, origin?: string, headers: Record<string, string> = {}) {
  // Next can construct the URL using the internal bind address.
  const request = new Request("http://0.0.0.0:3000/api/generate", {
    method: "POST", headers: { host, ...(origin !== undefined && { origin }), ...headers },
  });
  return sameOrigin(request, false);
}

test("local requests allow loopback names and the command-line client", () => {
  for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000"]) {
    assert.ok(allowed(host, `http://${host}`));
    assert.ok(allowed(host));
    assert.ok(allowed(host, undefined, { "sec-fetch-site": "same-origin" }));
    for (const site of ["same-site", "cross-site", "unknown", ""]) {
      assert.equal(allowed(host, `http://${host}`, { "sec-fetch-site": site }), false);
    }
  }
  assert.ok(allowed("LOCALHOST:3000", "http://localhost:3000"));
  assert.equal(allowed("localhost:3000", "http://127.0.0.1:3000"), false);
  assert.equal(allowed("localhost:3000", "http://localhost:3001"), false);
  assert.equal(allowed("localhost:3000", "https://localhost:3000"), false);
  for (const host of ["other.invalid:3000", "localhost.invalid:3000", "user@localhost:3000",
    "localhost:3000/path", "localhost:3000,other.invalid", "localhost:3001", ""]) {
    assert.equal(allowed(host, `http://${host}`), false, host);
    assert.equal(allowed(host), false, host);
  }
});

test("a configured origin pins protocol and public Host across a reverse proxy", () => {
  try {
    process.env.FM_PUBLIC_ORIGIN = "https://app.example:8443";
    const host = "app.example:8443";
    const origin = `https://${host}`;
    assert.ok(allowed(host, origin));
    assert.ok(allowed(host));
    assert.equal(allowed(host, `http://${host}`), false);
    assert.equal(allowed(host, "https://app.example"), false);
    assert.equal(allowed("app.example", origin), false);
    assert.equal(allowed("localhost:3000", origin, {
      "x-forwarded-host": host, "x-forwarded-proto": "https",
    }), false);
    assert.equal(allowed("localhost:3000", "http://localhost:3000"), false);
    process.env.FM_PUBLIC_ORIGIN = "https://app.example";
    assert.ok(allowed("app.example:443", "https://app.example"));
    process.env.FM_PUBLIC_ORIGIN = "http://app.example";
    assert.ok(allowed("app.example", "http://app.example"));
    for (const value of ["null", "*", "https://app.example/", "file:///tmp", "https://user@app.example"]) {
      process.env.FM_PUBLIC_ORIGIN = value;
      assert.equal(allowed("app.example", value), false, value);
      assert.equal(allowed("app.example"), false, value);
    }
  } finally {
    delete process.env.FM_PUBLIC_ORIGIN;
  }
});
