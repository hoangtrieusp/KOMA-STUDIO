# apps/web/AGENTS.md — Next.js 16 Rules

- **Cache Components:** `cacheComponents: true` is enabled. Never export `dynamic`, `runtime`, `revalidate`, or `fetchCache` from route segments. Never use CSP `nonce` headers.
- **3-Tier WebP Loader:** DB stores `image_key` (`products/{slug}/{seq}-{hash8}`) only. `image-loader.ts` maps `sm` (`384x512`), `md` (`768x1024`), `lg` (`1200x1600`). Always pass `crossOrigin="anonymous"` for Canvas visual search.
- **Contracts:** Import API types strictly from `@koma/contracts/api-types`.
- **WASM:** Import `zxing-wasm/reader` (`~1.04 MiB`), never `zxing-wasm` root.
