// Use the public Host, including any port. Next can normalize the URL host
// to the server's internal bind address. The hosted ingress terminates TLS.
export function sameOrigin(request: Request, hosted = true) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (!hosted) return true;
  if (origin === null) return site === "same-origin";
  const host = request.headers.get("host") ?? new URL(request.url).host;
  return origin === `https://${host}`;
}
