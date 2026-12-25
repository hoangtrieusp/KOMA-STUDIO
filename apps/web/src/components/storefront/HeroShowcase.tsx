"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KomaImage } from "@/components/KomaImage";
import { formatVnd } from "@/lib/format";

export interface FeaturedProduct {
  id: string;
  slug: string;
  name: string;
  category_name?: string | null;
  image_key?: string | null;
  price_from_vnd: number;
}

interface HeroShowcaseProps {
  initialItems?: FeaturedProduct[];
}

export function HeroShowcase({ initialItems = [] }: HeroShowcaseProps) {
  const hasInitial = initialItems.length > 0;
  const [items, setItems] = useState<FeaturedProduct[]>(initialItems);
  const [loading, setLoading] = useState(!hasInitial);

  useEffect(() => {
    if (hasInitial) return;
    const controller = new AbortController();
    fetch("/api/backend/api/v1/catalog/products?sort=newest&page=1&page_size=2", {
      credentials: "include",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: FeaturedProduct[] } | null) => {
        if (!controller.signal.aborted && Array.isArray(data?.items)) {
          setItems(data.items.slice(0, 2));
        }
      })
      .catch(() => {
        // Degrade quietly to editorial placeholder.
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [hasInitial]);

  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-3" aria-busy="true">
        <div className="aspect-[3/4] animate-pulse rounded-2xl bg-neutral-100" />
        <div className="mt-6 aspect-[3/4] animate-pulse rounded-2xl bg-neutral-100" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <Link
        href="/products"
        className="group relative block overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-100"
      >
        <KomaImage
          src=""
          alt="Bộ sưu tập KOMA STUDIO 2026"
          lcp
          sizes="(max-width: 768px) 100vw, 45vw"
          containerClassName="rounded-2xl"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4 text-white">
          <p className="text-xs tracking-wider uppercase opacity-90">Lookbook 2026</p>
          <p className="text-sm font-semibold">Xem toàn bộ bộ sưu tập →</p>
        </div>
      </Link>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      {items.map((item, idx) => (
        <Link
          key={item.id}
          href={`/products/${item.slug}`}
          className={`group relative block overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm transition hover:border-neutral-400 ${
            idx === 1 ? "mt-6" : ""
          }`}
        >
          <KomaImage
            src={item.image_key ?? ""}
            alt={item.name}
            lcp={idx === 0}
            sizes="(max-width: 768px) 50vw, 25vw"
            containerClassName="rounded-t-2xl"
            className="transition duration-500 group-hover:scale-105"
          />
          <div className="p-3">
            <p className="truncate text-[11px] font-medium text-neutral-600">
              {item.category_name ?? "Mới về"}
            </p>
            <p className="mt-0.5 line-clamp-1 text-xs font-semibold text-neutral-900 sm:text-sm">
              {item.name}
            </p>
            <p className="mt-1 text-xs font-semibold text-neutral-800 tabular-nums">
              {formatVnd(item.price_from_vnd)}
            </p>
          </div>
        </Link>
      ))}
    </div>
  );
}
