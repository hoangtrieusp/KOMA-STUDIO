"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { components } from "@koma/contracts/api-types";
import { browserApi } from "@/lib/api/browser-client";
import { KomaImage } from "@/components/KomaImage";
import { formatVnd } from "@/lib/format";

type RecResponse = components["schemas"]["RecResponse"];
type RecSurface = "S1" | "S2" | "S3" | "S4";

export interface RecommendationsCarouselProps {
  surface: RecSurface;
  title?: string;
  userId?: string;
  anchorProductId?: string;
  anchorProductIds?: string[];
  warehouseCode?: string;
  limit?: number;
}

const WAREHOUSE_DISPLAY_LABEL: Record<string, string> = {
  "HUB-HCM": "Thịnh hành tại TP. HCM",
  "HCM-Q1": "Thịnh hành tại Quận 1",
  "HCM-TD": "Thịnh hành tại Thủ Đức",
  "HN-CG": "Thịnh hành tại Hà Nội",
};

/**
 * Reusable Storefront M3 RecSys S1-S4 carousel widget (SV1 drop-in for SV2/SV3 pages).
 */
export function RecommendationsCarousel({
  surface,
  title = "Gợi ý dành cho bạn",
  userId,
  anchorProductId,
  anchorProductIds,
  warehouseCode = "HUB-HCM",
  limit = 6,
}: RecommendationsCarouselProps) {
  const [data, setData] = useState<RecResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const res = await browserApi.GET("/api/v1/ai/recommendations", {
          params: {
            query: {
              surface,
              user_id: userId,
              anchor_product_id: anchorProductId,
              anchor_product_ids: anchorProductIds,
              warehouse_code: warehouseCode,
              limit,
            },
          },
          signal: controller.signal,
        });
        if (active && res.data) {
          setData(res.data);
        }
      } catch {
        // Graceful degradation: hide carousel rather than breaking storefront page
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [surface, userId, anchorProductId, anchorProductIds, warehouseCode, limit]);

  if (!loading && (!data || data.items.length === 0)) {
    return null;
  }

  return (
    <section className="space-y-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Sparkles className="h-4 w-4 text-indigo-600" />
          {title}
        </h2>
        {data?.inference_mode === "fallback_rule" && (
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            {WAREHOUSE_DISPLAY_LABEL[data.warehouse_code] ?? "Xu hướng nổi bật"}
          </span>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: Math.min(limit, 6) }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[3/4] animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {data?.items.map((item) => (
            <Link
              key={item.product_id}
              href={`/products/${item.slug}`}
              className="group block overflow-hidden rounded-xl border border-zinc-200 bg-white transition hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <KomaImage
                src={item.thumbnail_url ?? ""}
                alt={item.name}
                containerClassName="rounded-t-xl"
                className="transition duration-300 group-hover:scale-105"
              />
              <div className="p-2.5">
                <p className="line-clamp-2 text-xs font-medium">{item.name}</p>
                <div className="mt-1.5 flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold">{formatVnd(item.price_vnd)}</span>
                  <span
                    className={`text-[10px] ${
                      item.in_stock ? "text-emerald-600" : "text-zinc-400"
                    }`}
                  >
                    {item.in_stock ? "Còn hàng" : "Hết hàng"}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
