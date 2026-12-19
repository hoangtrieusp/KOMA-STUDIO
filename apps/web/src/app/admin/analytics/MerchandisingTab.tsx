"use client";

import { Fragment, useMemo, useState } from "react";
import {
  ArrowRightLeft,
  Building2,
  ChevronRight,
  Download,
  Layers,
  MapPin,
  Package,
  Snowflake,
  X,
} from "lucide-react";
import {
  type BranchBreakdownItem,
  type BranchCode,
  type FilterState,
  type ForecastResponse,
  type MerchandisingResponse,
  type SkuForecastItem,
  STOCK_STATUS_CONFIG,
  type WarehouseHealthItem,
  downloadCsvFile,
  formatCompactVnd,
  formatPct,
  formatWarehouseName,
  numberFormatter,
} from "./types";

type MerchSectionFilter = "ALL" | "URGENT" | "BROKEN_SIZE" | "DEAD_STOCK" | "TRANSFER";

interface MerchandisingTabProps {
  filters: FilterState;
  onSelectWarehouse: (code: BranchCode) => void;
  displayBranches: BranchBreakdownItem[];
  inventoryByCode: Map<string, WarehouseHealthItem>;
  forecast: ForecastResponse | null;
  merchandising: MerchandisingResponse | null;
  onOpenSkuDrawer: (sku: SkuForecastItem) => void;
}

export function MerchandisingTab({
  filters,
  onSelectWarehouse,
  displayBranches,
  inventoryByCode,
  forecast,
  merchandising,
  onOpenSkuDrawer,
}: MerchandisingTabProps) {
  const [sectionFilter, setSectionFilter] = useState<MerchSectionFilter>("ALL");

  const allSkus = useMemo(() => forecast?.top_sku_forecasts ?? [], [forecast]);
  const urgentSkus = useMemo(
    () =>
      allSkus.filter(
        (s) => s.stock_status === "URGENT" || s.stock_status === "WATCH" || (s.suggested_reorder_qty ?? 0) > 0,
      ),
    [allSkus],
  );
  const brokenRuns = useMemo(() => merchandising?.broken_size_runs ?? [], [merchandising]);
  const deadStock = merchandising?.dead_stock ?? null;
  const transfers = useMemo(() => merchandising?.transfer_opportunities ?? [], [merchandising]);

  const visibleSkus = sectionFilter === "URGENT" ? urgentSkus : allSkus;

  const hubBranches = useMemo(
    () => displayBranches.filter((b) => b.is_hub || b.warehouse_code === "HUB-HCM"),
    [displayBranches],
  );
  const retailBranches = useMemo(
    () => displayBranches.filter((b) => !b.is_hub && b.warehouse_code !== "HUB-HCM"),
    [displayBranches],
  );

  function handleExportPoCsv() {
    const rowsToExport = urgentSkus.length > 0 ? urgentSkus : allSkus;
    const headers = [
      "SKU",
      "Tên sản phẩm",
      "Màu",
      "Size",
      "Kho",
      "Tồn khả dụng",
      "Bán 7 ngày",
      "Dự báo 28 ngày (Q50)",
      "Dự báo 28 ngày (Q90)",
      "Đủ bán (ngày)",
      "Đề xuất nhập (SP)",
      "Trạng thái",
    ];
    const rows = rowsToExport.map((s) => [
      s.sku,
      s.product_name,
      s.color ?? "",
      s.size ?? "",
      s.warehouse_code,
      s.available_qty ?? 0,
      s.units_sold_7d,
      s.forecast_28d_q50,
      s.forecast_28d_q90,
      s.days_of_cover !== null && s.days_of_cover !== undefined ? s.days_of_cover.toFixed(1) : "",
      s.suggested_reorder_qty ?? 0,
      STOCK_STATUS_CONFIG[s.stock_status ?? "HEALTHY"]?.label ?? s.stock_status ?? "",
    ]);
    const scopeSuffix = filters.warehouseCode === "ALL" ? "toan-he-thong" : filters.warehouseCode;
    downloadCsvFile(`koma-de-xuat-nhap-hang-${scopeSuffix}.csv`, headers, rows);
  }

  function handleExportTransferCsv() {
    if (transfers.length === 0) return;
    const headers = [
      "SKU",
      "Tên sản phẩm",
      "Màu",
      "Size",
      "Kho xuất (thừa)",
      "Tồn kho xuất",
      "Kho nhận (thiếu)",
      "Tồn kho nhận",
      "SL đề xuất điều chuyển",
    ];
    const rows = transfers.map((t) => [
      t.sku,
      t.product_name,
      t.color ?? "",
      t.size ?? "",
      t.donor_warehouse_code,
      t.donor_available,
      t.receiver_warehouse_code,
      t.receiver_available,
      t.suggested_transfer_qty,
    ]);
    downloadCsvFile("koma-de-xuat-dieu-chuyen-lien-kho.csv", headers, rows);
  }

  function renderBranchRows(rows: BranchBreakdownItem[]) {
    return rows.map((b) => {
      const inv = inventoryByCode.get(b.warehouse_code);
      const active = filters.warehouseCode === b.warehouse_code;
      const hasRev = b.net_revenue_vnd > 0;
      const unavailable = !hasRev && !active;
      const dimmed = filters.warehouseCode !== "ALL" && !active && hasRev;
      const stockout = inv?.stockout_skus ?? 0;
      const stockoutBadgeClass = !inv
        ? "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
        : stockout === 0
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
          : stockout < 10
            ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            : "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300";

      return (
        <Fragment key={b.warehouse_id}>
          <tr
            aria-disabled={unavailable}
            onClick={() => {
              if (unavailable) return;
              onSelectWarehouse(
                filters.warehouseCode === b.warehouse_code
                  ? "ALL"
                  : (b.warehouse_code as BranchCode),
              );
            }}
            className={`transition ${
              active
                ? "cursor-pointer bg-indigo-50/60 dark:bg-indigo-950/30"
                : unavailable
                  ? "cursor-not-allowed bg-zinc-50/60 opacity-45 dark:bg-zinc-950/50"
                  : "cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
            } ${dimmed ? "opacity-55 hover:opacity-90" : ""}`}
          >
            <td className="py-3 pr-2 font-medium">
              <div className="flex items-center gap-1.5">
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform ${
                    active ? "rotate-90 text-indigo-600" : "text-zinc-400"
                  }`}
                />
                <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {b.warehouse_code}
                </span>
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  {b.is_hub ? "HUB" : "RETAIL"}
                </span>
              </div>
              <p className="pl-5 text-xs text-zinc-500">
                {formatWarehouseName(b.warehouse_code, b.warehouse_name)}
              </p>
            </td>
            <td
              className={`py-3 text-right font-medium tabular-nums ${
                hasRev ? "text-zinc-900 dark:text-zinc-100" : "text-zinc-400"
              }`}
            >
              {formatCompactVnd(b.net_revenue_vnd)}
            </td>
            <td className="py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
              {hasRev ? formatPct(b.margin_pct) : <span className="text-zinc-400">—</span>}
            </td>
            <td className="py-3 text-right tabular-nums">
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stockoutBadgeClass}`}>
                {inv ? `${inv.stockout_skus}/${inv.total_skus}` : "—"}
              </span>
            </td>
          </tr>
          {active && inv && (
            <tr className="bg-indigo-50/30 dark:bg-indigo-950/20">
              <td colSpan={4} className="px-4 py-3 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-zinc-200/80 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
                    <p className="text-[10px] text-zinc-500">Giá trị tồn kho</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatCompactVnd(inv.inventory_value_vnd)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200/80 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
                    <p className="text-[10px] text-zinc-500">Mã sắp hết hàng</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                      {numberFormatter.format(inv.low_stock_skus)} SKU
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200/80 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
                    <p className="text-[10px] text-zinc-500">Tổng mã đang lưu</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {numberFormatter.format(inv.total_skus)} SKU
                    </p>
                  </div>
                </div>
                {inv.address && (
                  <p className="mt-2 flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <MapPin className="h-3 w-3 shrink-0 text-zinc-400" />
                    {inv.address}
                  </p>
                )}
              </td>
            </tr>
          )}
        </Fragment>
      );
    });
  }

  return (
    <div className="space-y-6">
      {/* Quick-Filter Pills + Scope Lock + 1-Click Export PO CSV */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "ALL", label: "Tất cả mục tồn kho", count: null },
              { id: "URGENT", label: "Cần nhập hàng", count: urgentSkus.length },
              { id: "BROKEN_SIZE", label: "Gãy / Lệch dải size", count: brokenRuns.length },
              {
                id: "DEAD_STOCK",
                label: "Tồn chết >30 ngày",
                count: deadStock?.total_dead_skus ?? 0,
              },
              { id: "TRANSFER", label: "Điều chuyển liên kho", count: transfers.length },
            ] as const
          ).map((pill) => {
            const active = sectionFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setSectionFilter(pill.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                    : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
                }`}
              >
                {pill.label}
                {pill.count !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                      active
                        ? "bg-white/20 text-white dark:bg-zinc-900/20 dark:text-zinc-900"
                        : "bg-white text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    {numberFormatter.format(pill.count)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
            Tồn kho tức thời · Toàn thời gian
          </span>
          <button
            type="button"
            onClick={handleExportPoCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất CSV đơn nhập hàng (PO)
          </button>
        </div>
      </div>

      {/* Section 1: HUB vs RETAIL Branches + Replenishment Planner */}
      {(sectionFilter === "ALL" || sectionFilter === "URGENT") && (
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <Building2 className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
                  Hiệu quả &amp; Tồn kho Chi nhánh
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Tách riêng Kho Tổng (Online/Sàn) và Cửa hàng bán lẻ (POS)
                </p>
              </div>
              {filters.warehouseCode !== "ALL" && (
                <button
                  type="button"
                  onClick={() => onSelectWarehouse("ALL")}
                  className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"
                >
                  Đang lọc: {filters.warehouseCode}
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2">Điểm kho / Cửa hàng</th>
                    <th className="py-2 text-right">Doanh thu (₫)</th>
                    <th className="py-2 text-right">Biên gộp</th>
                    <th className="py-2 text-right">Hết hàng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {hubBranches.length > 0 && (
                    <tr className="bg-zinc-50/80 dark:bg-zinc-950/60">
                      <td
                        colSpan={4}
                        className="px-2 py-1.5 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase"
                      >
                        Kho tổng xử lý Online &amp; Sàn TMĐT
                      </td>
                    </tr>
                  )}
                  {renderBranchRows(hubBranches)}
                  {retailBranches.length > 0 && (
                    <tr className="bg-zinc-50/80 dark:bg-zinc-950/60">
                      <td
                        colSpan={4}
                        className="px-2 py-1.5 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase"
                      >
                        Hệ thống cửa hàng bán lẻ (POS)
                      </td>
                    </tr>
                  )}
                  {renderBranchRows(retailBranches)}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs xl:col-span-7 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <Package className="h-4 w-4 text-indigo-600" />
                  Kế hoạch nhập hàng &amp; Dự báo 28 ngày
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Bấm vào bất kỳ mã SKU nào để mở ngăn kéo phân tích chi tiết
                </p>
              </div>
              <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                {filters.warehouseCode === "ALL" ? "Toàn hệ thống" : filters.warehouseCode}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2">SKU / Sản phẩm</th>
                    <th className="py-2 text-right">Tồn kho</th>
                    <th className="py-2 text-right">Dự báo 28 ngày</th>
                    <th className="py-2 text-right">Đủ bán</th>
                    <th className="py-2 text-right">Đề xuất nhập</th>
                    <th className="py-2 text-right">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {visibleSkus.slice(0, 10).map((sku) => {
                    const statusCfg =
                      STOCK_STATUS_CONFIG[sku.stock_status ?? "HEALTHY"] ??
                      STOCK_STATUS_CONFIG.HEALTHY;
                    const reorderQty = sku.suggested_reorder_qty ?? 0;
                    return (
                      <tr
                        key={`${sku.variant_id}-${sku.warehouse_code}`}
                        onClick={() => onOpenSkuDrawer(sku)}
                        className="cursor-pointer transition hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                      >
                        <td className="py-2.5 pr-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                              {sku.sku}
                            </span>
                            <span className="rounded bg-zinc-100 px-1.5 py-0.2 text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                              {sku.warehouse_code}
                            </span>
                          </div>
                          <p className="max-w-[240px] truncate text-zinc-500">{sku.product_name}</p>
                        </td>
                        <td className="py-2.5 text-right font-medium tabular-nums">
                          {numberFormatter.format(sku.available_qty ?? 0)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                            {sku.forecast_28d_q50}
                          </span>
                          <span className="block text-[10px] text-zinc-400">
                            {sku.forecast_28d_q10}–{sku.forecast_28d_q90}
                          </span>
                        </td>
                        <td className="py-2.5 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                          {sku.days_of_cover !== null && sku.days_of_cover !== undefined
                            ? `${sku.days_of_cover.toFixed(0)} ngày`
                            : "—"}
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums">
                          {reorderQty > 0 ? (
                            <span className="text-rose-600 dark:text-rose-400">
                              +{reorderQty} sp
                            </span>
                          ) : (
                            <span className="text-zinc-400">Đủ</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusCfg.className}`}
                          >
                            {statusCfg.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleSkus.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-zinc-500">
                        Không có SKU nào thuộc trạng thái lọc này.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Section 2: Broken Size-Run Detector ("Gãy dải size") */}
      {(sectionFilter === "ALL" || sectionFilter === "BROKEN_SIZE") && (
        <section className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Layers className="h-4 w-4 text-amber-600" />
                Cảnh báo Gãy / Lệch dải size (Broken Size-Run)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Mẫu sản phẩm vẫn còn tồn tổng nhưng có size chủ lực xuống mức rất thấp (≤10 sp), dễ
                mất đơn khách chọn size
              </p>
            </div>
            <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 tabular-nums dark:bg-zinc-800 dark:text-zinc-400">
              {brokenRuns.length} cụm mẫu cần chú ý
            </span>
          </div>

          {brokenRuns.length === 0 ? (
            <p className="rounded-xl border border-dashed border-zinc-200 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800">
              Hiện chưa phát hiện mẫu nào bị gãy hoặc lệch dải size nghiêm trọng trong phạm vi lọc.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2">Sản phẩm / Màu</th>
                    <th className="py-2">Kho</th>
                    <th className="py-2">Phân bổ tồn theo Size</th>
                    <th className="py-2 text-right">Tổng tồn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {brokenRuns.map((item) => (
                    <tr
                      key={`${item.product_id}-${item.color ?? "def"}-${item.warehouse_code}`}
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                    >
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {item.product_name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500">
                          {item.spu_code && (
                            <span className="mr-1.5 font-mono text-zinc-600 dark:text-zinc-400">
                              {item.spu_code}
                            </span>
                          )}
                          {item.color ? `Màu: ${item.color}` : ""}
                        </p>
                      </td>
                      <td className="py-3 pr-3">
                        <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          {item.warehouse_code}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex flex-wrap gap-1.5">
                          {item.size_breakdown.map((cell) => {
                            const pillClass =
                              cell.status === "OOS"
                                ? "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300"
                                : cell.status === "LOW"
                                  ? "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300"
                                  : "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300";
                            return (
                              <span
                                key={cell.size}
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${pillClass}`}
                              >
                                {cell.size}: {cell.available}
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 text-right font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                        {numberFormatter.format(item.total_available)} sp
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Section 3: Cross-Branch Transfers & Dead Stock */}
      {(sectionFilter === "ALL" ||
        sectionFilter === "TRANSFER" ||
        sectionFilter === "DEAD_STOCK") && (
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {(sectionFilter === "ALL" || sectionFilter === "TRANSFER") && (
            <div
              className={`rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 ${
                sectionFilter === "TRANSFER" ? "xl:col-span-12" : "xl:col-span-6"
              }`}
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <ArrowRightLeft className="h-4 w-4 text-indigo-600" />
                    Đề xuất Điều chuyển hàng liên chi nhánh
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Chuyển từ kho thừa tồn (≥12 sp) sang kho sắp cạn (≤4 sp) để tối ưu vốn
                  </p>
                </div>
                {transfers.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportTransferCsv}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Xuất phiếu CSV
                  </button>
                )}
              </div>

              {transfers.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-200 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800">
                  Không có cơ hội điều chuyển nội bộ nào nổi bật trong phạm vi lọc.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                      <tr>
                        <th className="py-2">SKU / Sản phẩm</th>
                        <th className="py-2">Tuyến điều chuyển</th>
                        <th className="py-2 text-right">Đề xuất chuyển</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {transfers.map((tr) => (
                        <tr
                          key={`${tr.variant_id}-${tr.donor_warehouse_code}-${tr.receiver_warehouse_code}`}
                          className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                        >
                          <td className="py-2.5 pr-2">
                            <p className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                              {tr.sku}
                            </p>
                            <p className="max-w-[200px] truncate text-zinc-500">
                              {tr.product_name}
                            </p>
                          </td>
                          <td className="py-2.5 pr-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                                {tr.donor_warehouse_code} ({tr.donor_available})
                              </span>
                              <span className="text-zinc-400">→</span>
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                {tr.receiver_warehouse_code} ({tr.receiver_available})
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 text-right font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                            +{tr.suggested_transfer_qty} sp
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(sectionFilter === "ALL" || sectionFilter === "DEAD_STOCK") && (
            <div
              className={`rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 ${
                sectionFilter === "DEAD_STOCK" ? "xl:col-span-12" : "xl:col-span-6"
              }`}
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Snowflake className="h-4 w-4 text-sky-600" />
                    Tồn chết / Chậm luân chuyển (0 đơn trong 30 ngày)
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Các mã còn tồn nhưng không phát sinh đơn 30 ngày gần nhất — nên cân nhắc xả hàng
                    hoặc ghép combo
                  </p>
                </div>
              </div>

              {deadStock && (
                <div className="mb-4 grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
                    <p className="text-[11px] text-zinc-500">Vốn đang bị chôn</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-rose-600 dark:text-rose-400">
                      {formatCompactVnd(deadStock.tied_capital_vnd)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
                    <p className="text-[11px] text-zinc-500">Số SKU tồn chậm</p>
                    <p className="mt-1 text-base font-bold tabular-nums">
                      {numberFormatter.format(deadStock.total_dead_skus)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
                    <p className="text-[11px] text-zinc-500">Tổng SL tồn chậm</p>
                    <p className="mt-1 text-base font-bold tabular-nums">
                      {numberFormatter.format(deadStock.total_dead_units)} sp
                    </p>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                    <tr>
                      <th className="py-2">SKU / Sản phẩm</th>
                      <th className="py-2">Kho</th>
                      <th className="py-2 text-right">SL tồn</th>
                      <th className="py-2 text-right">Vốn chôn (₫)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {(deadStock?.items ?? []).slice(0, 8).map((item) => (
                      <tr
                        key={`${item.variant_id}-${item.warehouse_code}`}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                      >
                        <td className="py-2.5 pr-2">
                          <p className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {item.sku}
                          </p>
                          <p className="max-w-[200px] truncate text-zinc-500">
                            {item.product_name}
                          </p>
                        </td>
                        <td className="py-2.5 pr-2">
                          <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                            {item.warehouse_code}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-medium tabular-nums">
                          {numberFormatter.format(item.available_qty)}
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                          {formatCompactVnd(item.tied_capital_vnd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
