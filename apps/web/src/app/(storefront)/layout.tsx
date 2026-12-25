import { safeJsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AttributionCapture } from "@/components/storefront/AttributionCapture";
import { StorefrontHeader } from "@/components/storefront/StorefrontHeader";
import { buildOrganizationJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: "KOMA STUDIO — Thời trang & Phụ kiện Omnichannel AI",
  description:
    "Mua sắm thời trang đa kênh KOMA STUDIO: bộ sưu tập mới, nhận hàng tại cửa hàng (BOPIS), thanh toán QR/COD.",
};

export default function StorefrontLayout({ children }: { children: ReactNode }) {
  const organization = buildOrganizationJsonLd();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-koma-paper)] text-[var(--color-koma-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(organization) }}
      />
      <Suspense fallback={null}>
        <AttributionCapture />
      </Suspense>

      <Suspense
        fallback={
          <header className="sticky top-0 z-30 h-16 border-b border-neutral-200/80 bg-white/95" />
        }
      >
        <StorefrontHeader />
      </Suspense>

      <div className="flex-1">{children}</div>

      <footer className="border-t border-neutral-200 bg-white">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 text-sm sm:grid-cols-3">
          <div>
            <p className="font-semibold">KOMA STUDIO</p>
            <p className="mt-1 text-xs text-neutral-500">
              Thời trang & phụ kiện đa kênh — TP. Hồ Chí Minh và Hà Nội.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              Mua sắm
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-neutral-600">
              <li>
                <Link href="/products" className="hover:text-neutral-900 hover:underline">
                  Bộ sưu tập sản phẩm
                </Link>
              </li>
              <li>
                <Link href="/search" className="hover:text-neutral-900 hover:underline">
                  Tìm kiếm bằng AI
                </Link>
              </li>
              <li>
                <Link href="/stores" className="hover:text-neutral-900 hover:underline">
                  Hệ thống cửa hàng & BOPIS
                </Link>
              </li>
              <li>
                <Link href="/marketing" className="hover:text-neutral-900 hover:underline">
                  Ưu đãi & Bản tin
                </Link>
              </li>
              <li>
                <Link href="/cart" className="hover:text-neutral-900 hover:underline">
                  Giỏ hàng của bạn
                </Link>
              </li>
              <li>
                <Link href="/account" className="hover:text-neutral-900 hover:underline">
                  Tài khoản & Lịch sử đơn hàng
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              Quyền riêng tư
            </p>
            <p className="mt-2 text-xs text-neutral-600">
              Dữ liệu cá nhân được xử lý theo Luật Bảo vệ dữ liệu cá nhân 91/2025. Bạn có thể yêu
              cầu ẩn danh hoá tài khoản bất cứ lúc nào trong mục Tài khoản.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
