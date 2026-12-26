import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
const supabaseOrigin = (
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://*.supabase.co"
).replace(/\/+$/, "");
const supabaseWsOrigin = supabaseOrigin.replace(/^http(s?):\/\//, "ws$1://");
const rawPublicApi = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
const apiOrigin = isProd
  ? rawPublicApi && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(rawPublicApi)
    ? rawPublicApi
    : ""
  : rawPublicApi || "http://127.0.0.1:8000";
const internalApiBase = (
  process.env.INTERNAL_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:8000"
).replace(/\/+$/, "");
const devScriptEval = !isProd ? " 'unsafe-eval'" : "";
const connectSources = [
  "'self'",
  "blob:",
  "data:",
  supabaseOrigin,
  supabaseWsOrigin,
  apiOrigin,
  "https://payos.vn",
  "https://api-merchant.payos.vn",
  "https://router.project-osrm.org",
  "https://www.google-analytics.com",
  "https://region1.google-analytics.com",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
  "https://www.googletagmanager.com",
]
  .filter(Boolean)
  .join(" ");

const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${devScriptEval} https://cdn.payos.vn https://www.googletagmanager.com`,
  "style-src 'self' 'unsafe-inline'",
  `connect-src ${connectSources}`,
  `img-src 'self' data: blob: ${supabaseOrigin} https://img.vietqr.io https://server.arcgisonline.com https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://www.google-analytics.com https://*.google-analytics.com https://www.googletagmanager.com`,
  "frame-src 'self' https://pay.payos.vn https://next.payos.vn",
  "form-action 'self'",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  cacheComponents: true,
  partialPrefetching: true,
  // Extend Next.js default HTML-limited bots list to include Googlebot so crawlers receive
  // blocking <head> metadata, SSR <h1>, and true HTTP 404 without streaming Soft-404s.
  htmlLimitedBots:
    /[\w-]+-Google|Googlebot|GoogleOther|Storebot|Mediapartners-Google|AdsBot-Google|APIs-Google|bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|facebookexternalhit|Twitterbot|LinkedInBot|Slackbot|TelegramBot|WhatsApp|Discordbot|Applebot/i,
  images: {
    formats: ["image/avif", "image/webp"],
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
    imageSizes: [384],
    deviceSizes: [768, 1200],
  },
  async rewrites() {
    return [
      {
        source: "/api/backend/api/v1/:path*",
        destination: `${internalApiBase}/api/v1/:path*`,
      },
      {
        source: "/api/backend/healthz",
        destination: `${internalApiBase}/healthz`,
      },
      {
        source: "/api/backend/readyz",
        destination: `${internalApiBase}/readyz`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
      {
        source: "/wasm/:path*.wasm",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
