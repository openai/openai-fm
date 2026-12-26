const loopback = ["localhost", "127.0.0.1", "[::1]"];

// Next can use the internal bind address in request.url. A reverse proxy must
// preserve the public Host, with the external scheme and port pinned by the operator.
function sampleOrigin(url: URL, host: string) {
  const configured = process.env.FM_PUBLIC_ORIGIN;
  const target = configured ? URL.parse(configured) : url;
  if (!target || (target.protocol !== "http:" && target.protocol !== "https:")) return null;
  if (configured && configured !== target.origin) return null;

  const port = target.port || (target.protocol === "https:" ? "443" : "80");
  const names = configured ? [target.hostname] : loopback;
  for (const name of names) {
    const authority = target.port ? `${name}:${port}` : name;
    if (host === authority || host === `${name}:${port}`) {
      return `${target.protocol}//${authority}`;
    }
  }
  return null;
}

export function sameOrigin(request: Request, hosted = true) {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") return false;

  const url = new URL(request.url);
  const host = (request.headers.get("host") ?? url.host).toLowerCase();
  // The hosted ingress terminates TLS and validates the public host.
  const expected = hosted ? `https://${host}` : sampleOrigin(url, host);
  if (!expected) return false;

  const origin = request.headers.get("origin");
  if (origin !== null) return origin === expected;
  // The sample's cURL example sends neither browser header.
  return site === "same-origin" || (!hosted && site === null);
}
