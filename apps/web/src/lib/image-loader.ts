export default function komaImageLoader({
  src,
  width,
}: {
  src: string;
  width: number;
  quality?: number;
}): string {
  if (src.startsWith("/") || src.startsWith("http://") || src.startsWith("https://")) {
    return src;
  }
  const baseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const bucket = process.env.NEXT_PUBLIC_STORAGE_BUCKET || "koma-products";
  const tier = width <= 384 ? "sm" : width <= 768 ? "md" : "lg";
  const cleanKey = src.replace(/^\/+/, "").replace(/-(sm|md|lg)\.webp$/i, "");
  if (!baseUrl) {
    return `/images/placeholder-product.webp`;
  }
  return `${baseUrl}/storage/v1/object/public/${bucket}/${cleanKey}-${tier}.webp`;
}
