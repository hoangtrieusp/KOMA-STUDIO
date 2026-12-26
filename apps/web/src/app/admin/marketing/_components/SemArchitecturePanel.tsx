"use client";

import { useState } from "react";
import {
  CheckCircle2,
  FolderKanban,
  KeyRound,
  LayoutTemplate,
  LineChart,
  Megaphone,
  PenSquare,
  ShieldCheck,
} from "lucide-react";

const SAMPLE_POSITIVE_KEYWORDS = [
  { term: "áo khoác nam tối giản", match: "Exact", label: "[Exact]" },
  { term: "áo khoác kaki nam đẹp", match: "Phrase", label: "\"Phrase\"" },
  { term: "áo blazer nam công sở", match: "Exact", label: "[Exact]" },
  { term: "áo hoodie nhẹ nam", match: "Broad", label: "Broad" },
];

const SAMPLE_NEGATIVE_KEYWORDS = [
  "miễn phí",
  "cũ",
  "thanh lý",
  "giá rẻ 50k",
  "nữ",
  "trẻ em",
  "xưởng may",
];

function formatVnd(value: number): string {
  if (!Number.isFinite(value)) return "0đ";
  return `${Math.round(value).toLocaleString("vi-VN")}đ`;
}

function charBadgeClass(len: number, max: number): string {
  if (len === 0) return "bg-stone-100 text-stone-500";
  if (len > max) return "bg-rose-50 text-rose-700 border border-rose-200";
  if (len >= max - 4) return "bg-amber-50 text-amber-800 border border-amber-200";
  return "bg-emerald-50 text-emerald-700 border border-emerald-200";
}

export function SemArchitecturePanel() {
  // Layer 04: RSA builder with live Google Ads limits (30 / 90 / 15)
  const [headline1, setHeadline1] = useState("Áo Khoác Nam KOMA STUDIO");
  const [headline2, setHeadline2] = useState("Đổi Trả Miễn Phí 14 Ngày");
  const [headline3, setHeadline3] = useState("Freeship Đơn Từ 500.000đ");
  const [description1, setDescription1] = useState(
    "Thiết kế tối giản chuẩn phom Việt, thanh toán VietQR/COD an toàn. Xem bảng size ngay.",
  );
  const [displayPath1, setDisplayPath1] = useState("ao-khoac-nam");
  const [displayPath2, setDisplayPath2] = useState("toi-gian");

  // Layer 06: Interactive tracking & ROAS estimator (Slide 20: CTR, CPC, CVR, CPA, ROAS)
  const [impressions, setImpressions] = useState(25000);
  const [clicks, setClicks] = useState(1200);
  const [conversions, setConversions] = useState(32);
  const [adSpend, setAdSpend] = useState(7200000);
  const [revenue, setRevenue] = useState(27200000);

  const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
  const cvr = clicks > 0 ? (conversions / clicks) * 100 : 0;
  const cpc = clicks > 0 ? adSpend / clicks : 0;
  const cpa = conversions > 0 ? adSpend / conversions : 0;
  const roas = adSpend > 0 ? revenue / adSpend : 0;

  // Layer 05: Message match check
  const keywordFocus = "áo khoác nam";
  const landingPath = "/products?category=ao-khoac";
  const headlineMatchesKeyword = `${headline1} ${headline2} ${headline3}`
    .toLowerCase()
    .includes(keywordFocus);
  const pathMatchesKeyword =
    landingPath.startsWith("/products") && landingPath.includes("ao-khoac");

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-stone-900 px-2.5 py-0.5 text-[11px] font-medium text-white">
              Kênh trả phí · Tách riêng khỏi SEO
            </span>
            <h2 className="mt-2 text-base font-semibold text-stone-900">
              Cấu trúc chiến dịch Search Ads 6 tầng (Slide 5.3)
            </h2>
            <p className="mt-0.5 text-xs text-stone-600">
              Quản trị đầy đủ hệ thống phân cấp chiến dịch (01–03) và triển khai đo lường (04–06)
              gắn với Consent Mode v2 và mã theo dõi chuyển đổi{" "}
              <code className="rounded bg-stone-100 px-1 py-0.5 text-[11px]">gclid</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Consent Mode v2 sẵn sàng
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              gclid 30 ngày đã bật
            </span>
          </div>
        </div>

        {/* Layers 01 - 03: Campaign Hierarchy */}
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            Phần A · Hệ thống phân cấp chiến dịch (Campaign Hierarchy)
          </p>
          <div className="mt-2.5 grid gap-3 lg:grid-cols-3">
            <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-stone-900">
                <Megaphone className="h-4 w-4 text-stone-700" aria-hidden="true" />
                01 | Campaign
              </div>
              <dl className="mt-3 space-y-2 text-stone-700">
                <div>
                  <dt className="font-medium text-stone-900">Tên chiến dịch</dt>
                  <dd>VN_Search_NonBrand_AoKhoacNam</dd>
                </div>
                <div>
                  <dt className="font-medium text-stone-900">Mục tiêu &amp; ngân sách</dt>
                  <dd>Doanh số (Purchase) · 250.000đ / ngày</dd>
                </div>
                <div>
                  <dt className="font-medium text-stone-900">Địa điểm &amp; ngôn ngữ</dt>
                  <dd>TP.HCM, Hà Nội, Đà Nẵng · Tiếng Việt</dd>
                </div>
                <div>
                  <dt className="font-medium text-stone-900">Chiến lược giá thầu</dt>
                  <dd>Maximize Conversions → Target ROAS 3,5x</dd>
                </div>
              </dl>
            </article>

            <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-stone-900">
                <FolderKanban className="h-4 w-4 text-stone-700" aria-hidden="true" />
                02 | Ad group
              </div>
              <ul className="mt-3 space-y-2.5 text-stone-700">
                <li className="rounded-lg border border-stone-200 bg-white p-2.5">
                  <p className="font-semibold text-stone-900">AG-01 · Áo khoác tối giản Nam</p>
                  <p className="mt-0.5 text-stone-600">Ý định mua cao, dẫn thẳng về danh mục Áo khoác nam.</p>
                </li>
                <li className="rounded-lg border border-stone-200 bg-white p-2.5">
                  <p className="font-semibold text-stone-900">AG-02 · Áo blazer Nam công sở</p>
                  <p className="mt-0.5 text-stone-600">Nhóm sản phẩm AOV cao (&gt; 1.200.000đ), ưu tiên Exact.</p>
                </li>
              </ul>
            </article>

            <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-stone-900">
                <KeyRound className="h-4 w-4 text-stone-700" aria-hidden="true" />
                03 | Keywords (Match &amp; Negative)
              </div>
              <div className="mt-3 space-y-1.5">
                {SAMPLE_POSITIVE_KEYWORDS.map((kw) => (
                  <div
                    key={kw.term}
                    className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5"
                  >
                    <span className="font-medium text-stone-900">{kw.term}</span>
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
                      {kw.label}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-3 font-medium text-stone-900">Từ khóa phủ định (Negative)</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {SAMPLE_NEGATIVE_KEYWORDS.map((neg) => (
                  <span
                    key={neg}
                    className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700"
                  >
                    −{neg}
                  </span>
                ))}
              </div>
            </article>
          </div>
        </div>

        {/* Layers 04 - 06: Execution & Measurement */}
        <div className="mt-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            Phần B · Triển khai &amp; Đo lường (Execution &amp; Measurement)
          </p>
          <div className="mt-2.5 grid gap-4 lg:grid-cols-2">
            {/* Layer 04: RSA Ad Copy */}
            <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-stone-900">
                <PenSquare className="h-4 w-4 text-stone-700" aria-hidden="true" />
                04 | Ad copy (RSA — 30 / 90 / 15 ký tự)
              </div>

              <div className="mt-3 space-y-2.5">
                {[
                  { label: "Headline 1", val: headline1, set: setHeadline1, max: 30 },
                  { label: "Headline 2", val: headline2, set: setHeadline2, max: 30 },
                  { label: "Headline 3", val: headline3, set: setHeadline3, max: 30 },
                ].map((field) => (
                  <label key={field.label} className="block">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-stone-700">{field.label}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${charBadgeClass(
                          field.val.length,
                          field.max,
                        )}`}
                      >
                        {field.val.length}/{field.max}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={field.val}
                      onChange={(e) => field.set(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:border-stone-900 focus:outline-none"
                    />
                  </label>
                ))}

                <label className="block">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-stone-700">Description 1</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${charBadgeClass(
                        description1.length,
                        90,
                      )}`}
                    >
                      {description1.length}/90
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={description1}
                    onChange={(e) => setDescription1(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:border-stone-900 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: "Path 1", val: displayPath1, set: setDisplayPath1 },
                    { label: "Path 2", val: displayPath2, set: setDisplayPath2 },
                  ].map((path) => (
                    <label key={path.label} className="block">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-stone-700">{path.label}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${charBadgeClass(
                            path.val.length,
                            15,
                          )}`}
                        >
                          {path.val.length}/15
                        </span>
                      </div>
                      <input
                        type="text"
                        value={path.val}
                        onChange={(e) => path.set(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:border-stone-900 focus:outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* SERP Preview */}
              <div className="mt-4 rounded-xl border border-stone-200 bg-white p-3.5">
                <p className="text-[11px] font-semibold text-stone-900">Được tài trợ</p>
                <p className="mt-0.5 text-[11px] text-stone-600">
                  koma-studio-gold.vercel.app/{displayPath1 || "san-pham"}/{displayPath2 || "nam"}
                </p>
                <p className="mt-1 text-sm font-semibold text-blue-700">
                  {headline1} | {headline2} | {headline3}
                </p>
                <p className="mt-1 leading-relaxed text-stone-700">{description1}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-blue-700 underline">
                  <span>Áo khoác nam</span>
                  <span>Bảng chọn size</span>
                  <span>Đổi trả 14 ngày</span>
                  <span>Cửa hàng TP.HCM</span>
                </div>
              </div>
            </article>

            {/* Layer 05 & 06 */}
            <div className="space-y-4">
              <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-stone-900">
                  <LayoutTemplate className="h-4 w-4 text-stone-700" aria-hidden="true" />
                  05 | Landing page (Message Match &amp; Mobile)
                </div>
                <p className="mt-2 text-stone-700">
                  Trang đích:{" "}
                  <code className="rounded bg-white px-1.5 py-0.5 font-medium text-stone-900">
                    {landingPath}
                  </code>
                </p>
                <ul className="mt-2.5 space-y-1.5 text-stone-700">
                  <li className="flex items-center gap-2">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        headlineMatchesKeyword ? "text-emerald-600" : "text-amber-600"
                      }`}
                      aria-hidden="true"
                    />
                    {headlineMatchesKeyword
                      ? "Headline khớp từ khóa chính “áo khoác nam”."
                      : "Nên chèn cụm “áo khoác nam” vào Headline 1 để tăng điểm chất lượng."}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        pathMatchesKeyword ? "text-emerald-600" : "text-amber-600"
                      }`}
                      aria-hidden="true"
                    />
                    Display path khớp URL danh mục đích, CTA rõ ràng và thân thiện mobile.
                  </li>
                </ul>
              </article>

              <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-stone-900">
                  <LineChart className="h-4 w-4 text-stone-700" aria-hidden="true" />
                  06 | Tracking &amp; Mô phỏng ROAS
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <label className="block">
                    <span className="text-stone-600">Lượt hiển thị (Impr.)</span>
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={impressions}
                      onChange={(e) => setImpressions(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                    />
                  </label>
                  <label className="block">
                    <span className="text-stone-600">Lượt nhấp (Clicks)</span>
                    <input
                      type="number"
                      min={0}
                      value={clicks}
                      onChange={(e) => setClicks(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                    />
                  </label>
                  <label className="block">
                    <span className="text-stone-600">Chuyển đổi (Orders)</span>
                    <input
                      type="number"
                      min={0}
                      value={conversions}
                      onChange={(e) => setConversions(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                    />
                  </label>
                  <label className="block">
                    <span className="text-stone-600">Chi phí QC (VND)</span>
                    <input
                      type="number"
                      min={0}
                      step={100000}
                      value={adSpend}
                      onChange={(e) => setAdSpend(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="text-stone-600">Doanh thu ghi nhận (VND)</span>
                    <input
                      type="number"
                      min={0}
                      step={100000}
                      value={revenue}
                      onChange={(e) => setRevenue(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900"
                    />
                  </label>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                    <p className="text-[10px] text-stone-500">CTR</p>
                    <p className="mt-0.5 text-sm font-semibold text-stone-900">{ctr.toFixed(2)}%</p>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                    <p className="text-[10px] text-stone-500">CVR</p>
                    <p className="mt-0.5 text-sm font-semibold text-stone-900">{cvr.toFixed(2)}%</p>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                    <p className="text-[10px] text-stone-500">CPC</p>
                    <p className="mt-0.5 text-sm font-semibold text-stone-900">{formatVnd(cpc)}</p>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                    <p className="text-[10px] text-stone-500">CPA</p>
                    <p className="mt-0.5 text-sm font-semibold text-stone-900">{formatVnd(cpa)}</p>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                    <p className="text-[10px] text-stone-500">ROAS</p>
                    <p
                      className={`mt-0.5 text-sm font-semibold ${
                        roas >= 3.5
                          ? "text-emerald-700"
                          : roas >= 2
                            ? "text-amber-700"
                            : "text-rose-700"
                      }`}
                    >
                      {roas.toFixed(2)}x
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
