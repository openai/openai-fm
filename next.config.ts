import type { NextConfig } from "next";

const IS_DEV = process.env.NODE_ENV !== "production";

const CSP = [
  "default-src 'self';",
  `script-src 'self' 'unsafe-inline'${IS_DEV ? " 'unsafe-eval'" : ""};`,
  "connect-src 'self';",
  "style-src 'self' 'unsafe-inline';",
  "img-src 'self';",
  "media-src 'self' blob:;",
  "object-src 'none';",
  "base-uri 'self';",
  "frame-ancestors 'none';",
  IS_DEV ? null : "upgrade-insecure-requests;",
]
  .filter(Boolean)
  .join(" ");

const nextConfig: NextConfig = {
  outputFileTracingRoot: import.meta.dirname,
  outputFileTracingIncludes: {
    "/api/generate": ["./hosted-presets/*.wav"],
    "/api/hosted-check": ["./hosted-presets/*.wav"],
  },
  output: process.env.FM_STANDALONE === "1" ? "standalone" : undefined,
  devIndicators: false,
  async headers() {
    const headers = [
      {
        key: "Content-Security-Policy",
        value: CSP,
      },
    ];

    if (!IS_DEV) {
      headers.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains; preload",
      });
    }

    return [{ source: "/(.*)", headers }];
  },
};

export default nextConfig;
