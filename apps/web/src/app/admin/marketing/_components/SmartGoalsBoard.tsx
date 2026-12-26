"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Clock, Target } from "lucide-react";

type SmartPillar = "all" | "SEO" | "SEM" | "CVR_AOV" | "CAC_LTV" | "AI";
type GoalStatus = "done" | "in_progress" | "planned";

interface SmartGoal {
  id: string;
  pillar: Exclude<SmartPillar, "all">;
  pillarLabel: string;
  metric: string;
  baseline: string;
  current: string;
  target: string;
  dueDate: string;
  status: GoalStatus;
  specific: string;
  measurable: string;
  achievable: string;
  relevant: string;
  timeBound: string;
}

const SMART_GOALS: SmartGoal[] = [
  {
    id: "seo-index",
    pillar: "SEO",
    pillarLabel: "SEO (Organic)",
    metric: "Tỷ lệ sản phẩm chuẩn PIM & tên không lỗi",
    baseline: "236/300 (78,7%)",
    current: "300/300 (100%)",
    target: "300/300 (100%)",
    dueDate: "25/12/2026",
    status: "done",
    specific: "Chuẩn hóa tên sản phẩm tiếng Việt theo cấu trúc [Loại] [Giới tính] KOMA [Dòng/Chất liệu].",
    measurable: "Kiểm tra tự động bằng scripts/normalize_product_names.py --check đạt Defects=0.",
    achievable: "Đã hoàn tất trong Đợt 17, giữ nguyên slug để không mất lịch sử index.",
    relevant: "Cải thiện độ khớp truy vấn tự nhiên (SEO) và tìm kiếm ngữ nghĩa (M1).",
    timeBound: "Hoàn thành ngày 25/12/2026.",
  },
  {
    id: "seo-schema",
    pillar: "SEO",
    pillarLabel: "SEO (Organic & GEO)",
    metric: "Structured Data ProductGroup + llms.txt + robots AI",
    baseline: "Product cơ bản",
    current: "Đã triển khai live",
    target: "100% PDP có ProductGroup",
    dueDate: "05/01/2027",
    status: "done",
    specific: "Bổ sung ProductGroup/hasVariant, OnlineStore, hasMerchantReturnPolicy và /llms.txt.",
    measurable: "0 lỗi Critical trên Google Rich Results Test và validate thành công /llms.txt, /robots.txt, /sitemap.xml.",
    achievable: "Đã triển khai live trên Vercel & Supabase (cùng metadata OG/canonical và noindex cho /verify).",
    relevant: "Tăng CTR tìm kiếm tự nhiên và khả năng trích dẫn trên AI Search 2026.",
    timeBound: "Hoàn thành trước mốc bảo vệ 09/01/2027.",
  },
  {
    id: "sem-consent",
    pillar: "SEM",
    pillarLabel: "SEM (Paid Search)",
    metric: "Consent Mode v2 + ghi nhận gclid",
    baseline: "Chưa nối gtag consent",
    current: "4/4 tín hiệu + gclid",
    target: "100% sự kiện đủ trạng thái",
    dueDate: "26/12/2026",
    status: "done",
    specific: "Mặc định denied cho ad_storage, analytics_storage, ad_user_data, ad_personalization và lưu gclid 30 ngày.",
    measurable: "Xác minh qua dataLayer và localStorage koma_marketing_attr_last_v2.",
    achievable: "Đã tích hợp đồng bộ tại layout.tsx, consent.ts, CookieConsentBanner.tsx và tracking.ts.",
    relevant: "Đảm bảo tuân thủ Luật 91/2025/QH15 và giữ luồng đo lường GA4 → Google Ads sau 06/2026.",
    timeBound: "Hoàn thành trong Đợt 19 ngày 26/12/2026.",
  },
  {
    id: "sem-roas",
    pillar: "SEM",
    pillarLabel: "SEM (Paid Search)",
    metric: "ROAS chiến dịch Search Ads 5.3",
    baseline: "Chưa tách SEM/SEO",
    current: "Đang mô phỏng",
    target: "ROAS ≥ 3,5x",
    dueDate: "31/03/2027",
    status: "in_progress",
    specific: "Tách riêng chiến dịch Non-Brand và Brand với cấu trúc 6 tầng Slide 5.3 và từ khóa phủ định.",
    measurable: "Theo dõi qua bảng Tracking (Clicks, Conversions, CVR, CPC, CPA, ROAS) gắn gclid.",
    achievable: "Dựa trên AOV mục tiêu 850.000đ và kiểm soát CPA ≤ 220.000đ.",
    relevant: "Tối ưu ngân sách quảng cáo tìm kiếm trả phí thay vì đổ dồn chung với SEO.",
    timeBound: "Đánh giá sau 90 ngày vận hành đầu Q1/2027.",
  },
  {
    id: "cvr-checkout",
    pillar: "CVR_AOV",
    pillarLabel: "CVR & AOV",
    metric: "Tỷ lệ chuyển đổi PDP → Đơn hàng (CVR)",
    baseline: "1,8%",
    current: "2,2%",
    target: "≥ 2,8%",
    dueDate: "28/02/2027",
    status: "in_progress",
    specific: "Bổ sung SizeGuide, thông điệp đổi trả 14 ngày, Mobile Sticky ATC và /track-order cho khách vãng lai.",
    measurable: "Tỷ lệ purchase / product_view trong GA4 Enhanced Ecommerce.",
    achievable: "Đợt 16 đã có SizeGuide + đổi trả; Đợt 21 hoàn thiện Sticky ATC và /track-order.",
    relevant: "Giảm bỏ giỏ hàng trên thiết bị di động (trên 70% lưu lượng thời trang).",
    timeBound: "Đạt mục tiêu trước 28/02/2027.",
  },
  {
    id: "aov-bundle",
    pillar: "CVR_AOV",
    pillarLabel: "CVR & AOV",
    metric: "Giá trị đơn hàng trung bình (AOV)",
    baseline: "690.000đ",
    current: "760.000đ",
    target: "≥ 850.000đ",
    dueDate: "31/03/2027",
    status: "in_progress",
    specific: "Kết hợp ngưỡng freeship 500.000đ, voucher bậc thang và gợi ý phối đồ tại giỏ hàng.",
    measurable: "Tổng doanh thu thuần / số đơn hàng hợp lệ trong Admin Analytics.",
    achievable: "Các mẫu áo khoác/blazer dao động 690.000đ–1.400.000đ giúp tăng giỏ 2 món.",
    relevant: "Cải thiện biên lợi nhuận sau chi phí vận chuyển và quảng cáo.",
    timeBound: "Đánh giá cuối Q1/2027.",
  },
  {
    id: "cac-ltv",
    pillar: "CAC_LTV",
    pillarLabel: "CAC / LTV",
    metric: "Tỷ lệ LTV / CAC (12 tháng)",
    baseline: "2,1x",
    current: "2,5x",
    target: "≥ 3,0x",
    dueDate: "30/06/2027",
    status: "planned",
    specific: "Kéo khách quay lại bằng email chăm sóc sau mua, voucher thành viên và chương trình affiliate.",
    measurable: "Tỷ lệ khách mua lặp lại trong 90 ngày và chi phí thu hút khách mới từ Paid Search.",
    achievable: "Đã có tab Đối tác tiếp thị và Chăm sóc sau mua ngay trong Admin Marketing.",
    relevant: "Bảo đảm tăng trưởng bền vững khi chi phí CPC thời trang tăng dần.",
    timeBound: "Hoàn thành đánh giá giữa năm 2027.",
  },
  {
    id: "ai-search-review",
    pillar: "AI",
    pillarLabel: "AI KPIs",
    metric: "Độ chính xác giới tính tìm kiếm M1 & sạch review",
    baseline: "Lẫn Nam/Nữ + 5 review lỗi",
    current: "Hard Filter + 0 review lỗi",
    target: "100% truy vấn có giới tính khớp",
    dueDate: "26/12/2026",
    status: "done",
    specific: "Áp dụng Hard Gender Filter + Zero-Result Recovery cho M1 và ẩn review spam/mâu thuẫn đổi trả.",
    measurable: "4/4 test Đợt 17 + 12/12 test Đợt 18 pass; Flagged=0 trên 6.701 review đã duyệt.",
    achievable: "Đã merge PR #89 và PR #90 lên main.",
    relevant: "Tăng độ tin cậy khi khách tìm kiếm tự nhiên và xem đánh giá theo khía cạnh.",
    timeBound: "Hoàn thành tháng 12/2026.",
  },
];

const STATUS_META: Record<GoalStatus, { label: string; className: string; icon: typeof CheckCircle2 }> = {
  done: {
    label: "Đã hoàn thành",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: CheckCircle2,
  },
  in_progress: {
    label: "Đang theo dõi",
    className: "bg-amber-50 text-amber-800 border-amber-200",
    icon: Clock,
  },
  planned: {
    label: "Kế hoạch",
    className: "bg-stone-100 text-stone-700 border-stone-200",
    icon: Target,
  },
};

const FILTER_OPTIONS: Array<{ value: SmartPillar; label: string }> = [
  { value: "all", label: "Tất cả (8)" },
  { value: "SEO", label: "SEO" },
  { value: "SEM", label: "SEM" },
  { value: "CVR_AOV", label: "CVR / AOV" },
  { value: "CAC_LTV", label: "CAC / LTV" },
  { value: "AI", label: "AI KPIs" },
];

export function SmartGoalsBoard() {
  const [filter, setFilter] = useState<SmartPillar>("all");
  const [expandedId, setExpandedId] = useState<string | null>("sem-consent");

  const visibleGoals =
    filter === "all" ? SMART_GOALS : SMART_GOALS.filter((goal) => goal.pillar === filter);

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Bảng mục tiêu SMART (tách bạch SEO &amp; SEM)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              Theo dõi 6 nhóm chỉ số cốt lõi: SEO tự nhiên, SEM trả phí, CVR, AOV, CAC/LTV và chất
              lượng AI. Mốc tham chiếu nền và mục tiêu Q1–Q2/2027 được gắn kèm lý giải S-M-A-R-T.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFilter(opt.value)}
                aria-pressed={filter === opt.value}
                className={`min-h-[32px] rounded-full border px-3 text-xs font-medium transition-colors ${
                  filter === opt.value
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-stone-500">
                <th className="py-2.5 pr-3 font-medium">Nhóm</th>
                <th className="py-2.5 pr-3 font-medium">Mục tiêu KPI</th>
                <th className="py-2.5 pr-3 font-medium">Baseline → Hiện tại → Mục tiêu</th>
                <th className="py-2.5 pr-3 font-medium">Hạn chót</th>
                <th className="py-2.5 pr-3 font-medium">Trạng thái</th>
                <th className="py-2.5 text-right font-medium">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {visibleGoals.map((goal) => {
                const statusInfo = STATUS_META[goal.status];
                const StatusIcon = statusInfo.icon;
                const isExpanded = expandedId === goal.id;
                return (
                  <tr key={goal.id} className="align-top">
                    <td className="py-3 pr-3 font-medium text-stone-700 whitespace-nowrap">
                      {goal.pillarLabel}
                    </td>
                    <td className="py-3 pr-3 font-semibold text-stone-900">{goal.metric}</td>
                    <td className="py-3 pr-3 text-stone-700">
                      <span className="text-stone-500">{goal.baseline}</span>
                      <span className="mx-1.5 text-stone-400">→</span>
                      <span className="font-medium text-stone-900">{goal.current}</span>
                      <span className="mx-1.5 text-stone-400">→</span>
                      <span className="font-semibold text-stone-900">{goal.target}</span>
                    </td>
                    <td className="py-3 pr-3 text-stone-600 whitespace-nowrap">{goal.dueDate}</td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusInfo.className}`}
                      >
                        <StatusIcon className="h-3 w-3" aria-hidden="true" />
                        {statusInfo.label}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : goal.id)}
                        aria-expanded={isExpanded}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                      >
                        S-M-A-R-T
                        {isExpanded ? (
                          <ChevronUp className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {expandedId ? (() => {
          const active = visibleGoals.find((g) => g.id === expandedId);
          if (!active) return null;
          return (
            <div className="mt-4 grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <p className="font-semibold text-stone-900">S — Specific</p>
                <p className="mt-1 leading-relaxed text-stone-700">{active.specific}</p>
              </div>
              <div>
                <p className="font-semibold text-stone-900">M — Measurable</p>
                <p className="mt-1 leading-relaxed text-stone-700">{active.measurable}</p>
              </div>
              <div>
                <p className="font-semibold text-stone-900">A — Achievable</p>
                <p className="mt-1 leading-relaxed text-stone-700">{active.achievable}</p>
              </div>
              <div>
                <p className="font-semibold text-stone-900">R — Relevant</p>
                <p className="mt-1 leading-relaxed text-stone-700">{active.relevant}</p>
              </div>
              <div>
                <p className="font-semibold text-stone-900">T — Time-bound</p>
                <p className="mt-1 leading-relaxed text-stone-700">{active.timeBound}</p>
              </div>
            </div>
          );
        })() : null}
      </div>
    </section>
  );
}
