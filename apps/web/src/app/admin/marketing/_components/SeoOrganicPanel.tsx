"use client";

import { CheckCircle2, Clock, FileCode2, Globe, SearchCheck, Sparkles } from "lucide-react";

interface SeoChecklistItem {
  label: string;
  detail: string;
  status: "done" | "next";
}

const TECHNICAL_SEO: SeoChecklistItem[] = [
  {
    label: "Sitemap, canonical & SSR/ISR chuẩn Next.js 16",
    detail: "Đã xử lý 404/SSR, sitemap động và metadata cơ sở tại layout.tsx.",
    status: "done",
  },
  {
    label: "Robots.ts tách quyền crawler AI Search 2026",
    detail: "Đã triển khai live tại /robots.txt (cho phép crawler công khai và chặn tuyến nội bộ /admin, /pos, /cart).",
    status: "done",
  },
  {
    label: "Tệp /llms.txt hướng dẫn bot AI trích dẫn chính xác",
    detail: "Đã triển khai live tại /llms.txt: tóm tắt danh mục, chính sách đổi trả 14 ngày, freeship 500.000đ và kênh liên hệ.",
    status: "done",
  },
];

const ON_PAGE_AND_SCHEMA: SeoChecklistItem[] = [
  {
    label: "Chuẩn hóa tên sản phẩm PIM tiếng Việt (300/300)",
    detail: "Hoàn tất Đợt 17 (Defects=0), bảo toàn nguyên vẹn URL slug cũ.",
    status: "done",
  },
  {
    label: "WebSite SearchAction JSON-LD & favicon/manifest",
    detail: "Đã triển khai trong Đợt 15 để hiển thị thương hiệu đồng nhất trên SERP.",
    status: "done",
  },
  {
    label: "ProductGroup + hasVariant & OnlineStore schema",
    detail: "Đã triển khai live trên PDP & Storefront: gắn biến thể màu/size, BreadcrumbList, Article và chính sách đổi trả vào JSON-LD.",
    status: "done",
  },
];

export function SeoOrganicPanel() {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
          Kênh tự nhiên (Organic) · Tách riêng khỏi SEM trả phí
        </span>
        <h2 className="mt-2 text-base font-semibold text-stone-900">
          Quản trị SEO kỹ thuật, On-Page &amp; GEO / AI Search 2026
        </h2>
        <p className="mt-0.5 text-xs text-stone-600">
          Tập trung vào thứ hạng tự nhiên dài hạn, dữ liệu có cấu trúc và khả năng xuất hiện trong
          câu trả lời AI — không trộn lẫn với giá thầu, RSA hay ROAS của quảng cáo tìm kiếm.
        </p>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
            <div className="flex items-center gap-2 font-semibold text-stone-900">
              <FileCode2 className="h-4 w-4 text-stone-700" aria-hidden="true" />
              Technical SEO &amp; Crawler
            </div>
            <ul className="mt-3 space-y-2.5">
              {TECHNICAL_SEO.map((item) => (
                <li
                  key={item.label}
                  className="rounded-lg border border-stone-200 bg-white p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-stone-900">{item.label}</p>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        item.status === "done"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {item.status === "done" ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Clock className="h-3 w-3" aria-hidden="true" />
                      )}
                      {item.status === "done" ? "Đã live" : "Đợt 20"}
                    </span>
                  </div>
                  <p className="mt-1 text-stone-600">{item.detail}</p>
                </li>
              ))}
            </ul>
          </article>

          <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
            <div className="flex items-center gap-2 font-semibold text-stone-900">
              <SearchCheck className="h-4 w-4 text-stone-700" aria-hidden="true" />
              On-Page PIM &amp; Rich Results Schema
            </div>
            <ul className="mt-3 space-y-2.5">
              {ON_PAGE_AND_SCHEMA.map((item) => (
                <li
                  key={item.label}
                  className="rounded-lg border border-stone-200 bg-white p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-stone-900">{item.label}</p>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        item.status === "done"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {item.status === "done" ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Clock className="h-3 w-3" aria-hidden="true" />
                      )}
                      {item.status === "done" ? "Đã live" : "Đợt 20"}
                    </span>
                  </div>
                  <p className="mt-1 text-stone-600">{item.detail}</p>
                </li>
              ))}
            </ul>
          </article>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-stone-900">
              <Globe className="h-3.5 w-3.5 text-stone-700" aria-hidden="true" />
              Chỉ số SEO cốt lõi
            </div>
            <p className="mt-1 text-stone-600">
              Impressions tự nhiên, Organic CTR, vị trí từ khóa danh mục và tỷ lệ trang được lập chỉ mục.
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-stone-900">
              <Sparkles className="h-3.5 w-3.5 text-stone-700" aria-hidden="true" />
              Sẵn sàng GEO / AI Search
            </div>
            <p className="mt-1 text-stone-600">
              Mô tả rõ ràng về chất liệu, chính sách đổi trả 14 ngày và tên gọi thống nhất giúp AI trích dẫn đúng.
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-stone-900">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Không trùng vai trò với SEM
            </div>
            <p className="mt-1 text-stone-600">
              Từ khóa có ý định thương mại cao chưa lên top tự nhiên được chuyển sang theo dõi tại tab SEM (5.3).
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
