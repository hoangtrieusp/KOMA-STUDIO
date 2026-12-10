---
name: koma-nextjs16-ryow
description: Next.js 16 cacheComponents, 3-tier WebP image loader, POS WASM, and SEO rules.
---
SSOT Reference: `docs/DECISIONS.md#ADR-05`.
Forbidden Legacy Names: `event_logs`, `selling_price`, `image_path`.

- `cacheComponents: true` (next >= 16.2.5). Use `'use cache'`, `cacheTag(...)`, and `revalidateTag(tag, { expire: 0 })`.
- Never export `dynamic`/`runtime`/`revalidate`/`fetchCache` in route segments. Never use CSP `nonce`.
- Custom 3-tier `.webp` loader (`sm`: 384w, `md`: 768w, `lg`: 1200w) from `image_key` (`products/{slug}/{seq}-{hash8}`). Use `preload={true}`, `crossOrigin="anonymous"` for Canvas.
- Send `user_events` via `sendBeacon` with `Blob(..., { type: 'text/plain' })`. Omit JSON-LD `aggregateRating` when `reviewCount === 0`.
