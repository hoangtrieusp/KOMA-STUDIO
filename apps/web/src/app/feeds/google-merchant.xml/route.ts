import komaImageLoader from "@/lib/image-loader";
import { SERVER_API_BASE } from "@/lib/server-api-config";
import { SITE_URL } from "@/lib/site-config";

interface CatalogListItem {
  id?: string;
  slug?: string;
  spu_code?: string | null;
  name?: string;
  description?: string | null;
  category_name?: string | null;
  image_key?: string | null;
  price_from_vnd?: number;
  list_price_from_vnd?: number;
  colors?: string[];
  sizes?: string[];
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function resolveAbsoluteImage(imageKey?: string | null): string {
  if (!imageKey?.trim()) return `${SITE_URL}/opengraph-image`;
  const resolved = komaImageLoader({ src: imageKey.trim(), width: 1200 });
  if (!resolved || resolved.startsWith("/images/placeholder")) {
    return `${SITE_URL}/opengraph-image`;
  }
  return resolved.startsWith("http://") || resolved.startsWith("https://")
    ? resolved
    : `${SITE_URL}${resolved.startsWith("/") ? resolved : `/${resolved}`}`;
}

export async function GET(): Promise<Response> {
  let items: CatalogListItem[] = [];
  try {
    const res = await fetch(
      `${SERVER_API_BASE}/api/v1/catalog/products?sort=newest&page=1&page_size=100`,
      {
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (res.ok) {
      const data = (await res.json()) as { items?: CatalogListItem[] };
      if (Array.isArray(data.items)) items = data.items;
    }
  } catch {
    items = [];
  }

  const xmlItems = items
    .filter((p) => Boolean(p.slug && p.name && (p.price_from_vnd ?? p.list_price_from_vnd ?? 0) > 0))
    .map((p) => {
      const slug = p.slug!.trim();
      const groupId = (p.spu_code || slug).slice(0, 50);
      const priceVnd = Math.max(0, Math.trunc(p.price_from_vnd ?? p.list_price_from_vnd ?? 0));
      const shippingVnd = priceVnd >= 500_000 ? 0 : 30_000;
      const title = p.name!.trim().slice(0, 150);
      const description = (
        p.description?.trim() ||
        `${title} — Thời trang tối giản KOMA STUDIO. Miễn phí giao hàng từ 500.000đ, đổi trả miễn phí 14 ngày.`
      ).slice(0, 5000);
      const primaryColor = p.colors?.[0]?.trim();
      const primarySize = p.sizes?.[0]?.trim();
      const link = `${SITE_URL}/products/${encodeURIComponent(slug)}`;
      const imageLink = resolveAbsoluteImage(p.image_key);

      return [
        "    <item>",
        `      <g:id>${escapeXml(groupId)}</g:id>`,
        `      <g:item_group_id>${escapeXml(groupId)}</g:item_group_id>`,
        `      <g:title>${escapeXml(title)}</g:title>`,
        `      <g:description>${escapeXml(description)}</g:description>`,
        `      <g:link>${escapeXml(link)}</g:link>`,
        `      <g:image_link>${escapeXml(imageLink)}</g:image_link>`,
        "      <g:availability>in_stock</g:availability>",
        `      <g:price>${priceVnd} VND</g:price>`,
        "      <g:brand>KOMA STUDIO</g:brand>",
        "      <g:condition>new</g:condition>",
        ...(primaryColor ? [`      <g:color>${escapeXml(primaryColor)}</g:color>`] : []),
        ...(primarySize ? [`      <g:size>${escapeXml(primarySize)}</g:size>`] : []),
        ...(p.category_name
          ? [`      <g:product_type>${escapeXml(p.category_name.trim())}</g:product_type>`]
          : []),
        "      <g:shipping>",
        "        <g:country>VN</g:country>",
        "        <g:service>Giao hàng tiêu chuẩn</g:service>",
        `        <g:price>${shippingVnd} VND</g:price>`,
        "      </g:shipping>",
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    "  <channel>",
    "    <title>KOMA STUDIO — Google Merchant Center Product Feed</title>",
    `    <link>${escapeXml(SITE_URL)}</link>`,
    "    <description>Danh mục thời trang tối giản &amp; phụ kiện KOMA STUDIO (VN)</description>",
    xmlItems,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
