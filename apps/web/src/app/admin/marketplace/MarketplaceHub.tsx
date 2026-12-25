"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileWarning,
  Info,
  RefreshCw,
  ShieldCheck,
  Upload,
  Webhook,
  X,
} from "lucide-react";

type Channel = "SHOPEE" | "TIKTOK";
type ReconcileFilter = "ALL" | "MATCHED" | "MISMATCH";

interface WebhookSimulateResponse {
  status: "SYNCED" | "DUPLICATE_SKIPPED" | "DRY_RUN_OK";
  channel: Channel;
  order_code: string;
  order_id: string | null;
  warehouse_code: string;
  total_items_qty: number;
  gross_vnd: number;
  net_payout_vnd: number;
  stock_deducted: boolean;
  hmac_verified: boolean;
  audit_event_hash: string | null;
  message: string;
}

interface PayoutRow {
  order_date: string;
  channel: Channel;
  gross_vnd: number;
  fee_vnd: number;
  tax_withheld_vnd: number;
  net_payout_vnd: number;
}

interface ChannelSummary {
  channel: Channel;
  total_orders: number;
  gross_vnd: number;
  fee_vnd: number;
  tax_withheld_vnd: number;
  net_payout_vnd: number;
  effective_fee_pct: number;
}

interface PayoutResponse {
  days: number;
  channel: Channel | null;
  summaries: ChannelSummary[];
  daily_rows: PayoutRow[];
}

interface ImportErrorRow {
  row_number: number;
  order_code: string;
  sku: string;
  reason: string;
}

interface ImportResponse {
  channel: Channel;
  warehouse_code: string;
  dry_run: boolean;
  imported_orders: number;
  skipped_duplicates: number;
  failed_rows: number;
  total_gross_vnd: number;
  total_net_vnd: number;
  errors: ImportErrorRow[];
}

const WAREHOUSE_OPTIONS = [
  { code: "HUB-HCM", label: "Kho Tổng TP. HCM" },
  { code: "HCM-Q1", label: "Chi nhánh Quận 1" },
  { code: "HCM-TD", label: "Chi nhánh Thủ Đức" },
  { code: "HN-CG", label: "Chi nhánh Cầu Giấy (Hà Nội)" },
] as const;

const CHANNEL_LABEL: Record<Channel, string> = {
  SHOPEE: "Shopee",
  TIKTOK: "TikTok Shop",
};

const DAY_OPTIONS = [7, 30, 90, 365] as const;

function getRowDiff(row: PayoutRow): number {
  const expected = row.gross_vnd - row.fee_vnd - row.tax_withheld_vnd;
  return Math.round(row.net_payout_vnd - expected);
}

const EXPORT_COLUMNS_PREVIEW: Record<Channel, string[]> = {
  SHOPEE: [
    "Mã SKU",
    "Tên sản phẩm",
    "Ngành hàng",
    "Phân loại (Màu / Size)",
    "Giá niêm yết (VND)",
    "Giá bán sàn (VND)",
    "Tồn kho khả dụng",
    "EAN-13",
    "Link ảnh bìa",
  ],
  TIKTOK: [
    "Seller SKU",
    "Product Name",
    "Category",
    "Variation",
    "Retail Price (VND)",
    "Sale Price (VND)",
    "Available Stock",
    "Barcode",
    "Main Image URL",
  ],
};

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))} ₫`;
}

function formatViPercent(value: number): string {
  return `${value.toFixed(2).replace(".", ",")}%`;
}

function formatViDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

function csvSafe(value: string | number): string {
  const text = String(value);
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

export function MarketplaceHub() {
  const [filterChannel, setFilterChannel] = useState<"" | Channel>("");
  const [days, setDays] = useState<number>(30);
  const [reconcileFilter, setReconcileFilter] = useState<ReconcileFilter>("ALL");
  const [refreshTick, setRefreshTick] = useState(0);
  const [payouts, setPayouts] = useState<PayoutResponse | null>(null);
  const [loadingPayouts, setLoadingPayouts] = useState(true);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);

  const [exportChannel, setExportChannel] = useState<Channel>("SHOPEE");
  const [exportWarehouse, setExportWarehouse] = useState<string>("HUB-HCM");
  const [exportFormat, setExportFormat] = useState<"xlsx" | "csv">("xlsx");
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [importChannel, setImportChannel] = useState<Channel>("SHOPEE");
  const [importWarehouse, setImportWarehouse] = useState<string>("HUB-HCM");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResponse | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [whChannel, setWhChannel] = useState<Channel>("SHOPEE");
  const [whWarehouse, setWhWarehouse] = useState<string>("HUB-HCM");
  const [whOrderCode, setWhOrderCode] = useState<string>("SP-TEST-001");
  const [whSku, setWhSku] = useState<string>("KOMA-001-S");
  const [whQty, setWhQty] = useState<number>(1);
  const [whDryRun, setWhDryRun] = useState<boolean>(true);
  const [whLoading, setWhLoading] = useState<boolean>(false);
  const [whResult, setWhResult] = useState<WebhookSimulateResponse | null>(null);
  const [whError, setWhError] = useState<string | null>(null);

  const loadPayouts = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ days: String(days) });
    if (filterChannel) qs.set("channel", filterChannel);

    async function fetchPayouts() {
      setLoadingPayouts(true);
      setPayoutError(null);
      try {
        const res = await fetch(`/api/backend/api/v1/admin/marketplace/payouts?${qs.toString()}`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Không tải được dữ liệu đối soát (${res.status})`);
        }
        const data = (await res.json()) as PayoutResponse;
        setPayouts(data);
      } catch (err) {
        if (controller.signal.aborted) return;
        setPayoutError(err instanceof Error ? err.message : "Lỗi tải đối soát sàn.");
      } finally {
        if (!controller.signal.aborted) {
          setLoadingPayouts(false);
        }
      }
    }

    void fetchPayouts();
    return () => {
      controller.abort();
    };
  }, [days, filterChannel, refreshTick]);

  const kpiOverview = useMemo(() => {
    const summaries = payouts?.summaries ?? [];
    const totalOrders = summaries.reduce((sum, s) => sum + s.total_orders, 0);
    const gross = summaries.reduce((sum, s) => sum + s.gross_vnd, 0);
    const fee = summaries.reduce((sum, s) => sum + s.fee_vnd, 0);
    const tax = summaries.reduce((sum, s) => sum + s.tax_withheld_vnd, 0);
    const net = summaries.reduce((sum, s) => sum + s.net_payout_vnd, 0);
    const feePct = gross > 0 ? (fee / gross) * 100 : 0;
    const taxPct = gross > 0 ? (tax / gross) * 100 : 0;
    const totalCostPct = gross > 0 ? ((fee + tax) / gross) * 100 : 0;
    return { totalOrders, gross, fee, tax, net, feePct, taxPct, totalCostPct };
  }, [payouts]);

  const reconcileCounts = useMemo(() => {
    const rows = payouts?.daily_rows ?? [];
    let matched = 0;
    let mismatch = 0;
    for (const row of rows) {
      if (getRowDiff(row) === 0) matched += 1;
      else mismatch += 1;
    }
    return { all: rows.length, matched, mismatch };
  }, [payouts]);

  const filteredDailyRows = useMemo(() => {
    const rows = payouts?.daily_rows ?? [];
    if (reconcileFilter === "MATCHED") {
      return rows.filter((row) => getRowDiff(row) === 0);
    }
    if (reconcileFilter === "MISMATCH") {
      return rows.filter((row) => getRowDiff(row) !== 0);
    }
    return rows;
  }, [payouts, reconcileFilter]);

  const payoutTotals = useMemo(() => {
    return filteredDailyRows.reduce(
      (acc, r) => ({
        gross: acc.gross + r.gross_vnd,
        fee: acc.fee + r.fee_vnd,
        tax: acc.tax + r.tax_withheld_vnd,
        net: acc.net + r.net_payout_vnd,
      }),
      { gross: 0, fee: 0, tax: 0, net: 0 },
    );
  }, [filteredDailyRows]);

  const visibleRows = useMemo(() => {
    return showAllRows ? filteredDailyRows : filteredDailyRows.slice(0, 14);
  }, [filteredDailyRows, showAllRows]);

  const importStep = useMemo(() => {
    if (importResult && !importResult.dry_run) return 4;
    if (importResult && importResult.dry_run) return 3;
    if (selectedFile) return 2;
    return 1;
  }, [selectedFile, importResult]);

  function handleExportPayoutCsv() {
    if (filteredDailyRows.length === 0) return;
    const headers = [
      "Ngày",
      "Sàn",
      "Doanh thu gộp (VND)",
      "Phí sàn (VND)",
      "Thuế khấu trừ (VND)",
      "Thực nhận về ví (VND)",
      "Chênh lệch (VND)",
      "Trạng thái",
    ];
    const lines = [
      headers.map(csvSafe).join(","),
      ...filteredDailyRows.map((row) => {
        const diff = getRowDiff(row);
        return [
          formatViDate(row.order_date),
          CHANNEL_LABEL[row.channel],
          Math.round(row.gross_vnd),
          Math.round(row.fee_vnd),
          Math.round(row.tax_withheld_vnd),
          Math.round(row.net_payout_vnd),
          diff,
          diff === 0 ? "Khớp số liệu" : "Có chênh lệch",
        ]
          .map(csvSafe)
          .join(",");
      }),
      [
        "TỔNG CỘNG",
        filterChannel ? CHANNEL_LABEL[filterChannel] : "Tất cả sàn",
        Math.round(payoutTotals.gross),
        Math.round(payoutTotals.fee),
        Math.round(payoutTotals.tax),
        Math.round(payoutTotals.net),
        Math.round(payoutTotals.net - (payoutTotals.gross - payoutTotals.fee - payoutTotals.tax)),
        "",
      ]
        .map(csvSafe)
        .join(","),
    ];
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const chTag = filterChannel ? filterChannel.toLowerCase() : "tat-ca-san";
    a.download = `koma-doi-soat-payout-${chTag}-${days}ngay.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleExportCatalog() {
    setExporting(true);
    setExportNotice(null);
    setPayoutError(null);
    try {
      const qs = new URLSearchParams({
        channel: exportChannel,
        format: exportFormat,
        warehouse_code: exportWarehouse,
      });
      const res = await fetch(
        `/api/backend/api/v1/admin/marketplace/catalog-export?${qs.toString()}`,
        { credentials: "include" },
      );
      if (!res.ok) {
        throw new Error(`Xuất danh mục thất bại (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const filename = `koma-${exportChannel.toLowerCase()}-mass-upload-${exportWarehouse.toLowerCase()}.${exportFormat}`;
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      const nowLabel = new Intl.DateTimeFormat("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date());
      setExportNotice(`Đã tải xuống ${filename} lúc ${nowLabel}.`);
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : "Lỗi xuất file danh mục.");
    } finally {
      setExporting(false);
    }
  }

  function handleDownloadSampleCsv() {
    const sample = [
      "order_code,sku,qty,unit_price_vnd,platform_fee_vnd,platform_tax_withheld_vnd,shipping_recipient,tracking_code",
      `${importChannel === "SHOPEE" ? "SP" : "TT"}-20261225-0001,KOMA-SADIE-S,1,437000,93955,6555,Nguyễn Minh Anh,SPXVN00123456`,
    ].join("\n");
    const blob = new Blob(["\ufeff" + sample], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mau-nhap-don-${importChannel.toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleDownloadErrorCsv(errors: ImportErrorRow[]) {
    if (errors.length === 0) return;
    const headers = ["Dòng lỗi", "Mã đơn hàng", "Mã SKU", "Lý do lỗi"];
    const lines = [
      headers.map(csvSafe).join(","),
      ...errors.map((err) =>
        [err.row_number, err.order_code, err.sku, err.reason].map(csvSafe).join(","),
      ),
    ];
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dong-loi-nhap-don-${importChannel.toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function acceptFile(file: File | null) {
    setImportResult(null);
    setImportError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setImportError("Chỉ hỗ trợ định dạng CSV (.csv, mã hoá UTF-8).");
      return;
    }
    setSelectedFile(file);
  }

  async function runImport(isDryRun: boolean) {
    if (!selectedFile) {
      setImportError("Vui lòng chọn hoặc kéo thả file CSV xuất từ Seller Center.");
      return;
    }
    setImporting(true);
    setImportError(null);
    if (isDryRun) setImportResult(null);
    try {
      const form = new FormData();
      form.append("file", selectedFile);
      form.append("channel", importChannel);
      form.append("warehouse_code", importWarehouse);
      form.append("dry_run", isDryRun ? "true" : "false");
      const res = await fetch("/api/backend/api/v1/admin/marketplace/orders/import", {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          (body && typeof body === "object" && "message" in body && String(body.message)) ||
          `Nhập đơn thất bại (${res.status})`;
        throw new Error(msg);
      }
      setImportResult(body as ImportResponse);
      if (!isDryRun) {
        void loadPayouts();
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Lỗi nhập đơn hàng.");
    } finally {
      setImporting(false);
    }
  }

  async function handleWebhookSimulate(e: React.FormEvent) {
    e.preventDefault();
    setWhLoading(true);
    setWhError(null);
    setWhResult(null);
    try {
      const orderCode =
        whOrderCode.trim() || `${whChannel === "SHOPEE" ? "SP" : "TT"}-TEST-001`;
      const res = await fetch("/api/backend/api/v1/admin/marketplace/webhook-simulate", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: whChannel,
          external_order_code: orderCode,
          warehouse_code: whWarehouse,
          items: [{ sku: whSku.trim(), qty: Math.max(1, Number(whQty) || 1) }],
          platform_fee_vnd: 45000,
          platform_tax_withheld_vnd: 6500,
          shipping_recipient: `Khách test ${CHANNEL_LABEL[whChannel]}`,
          shipping_address: "Đơn kiểm thử đồng bộ kho trung tâm",
          shipping_carrier: whChannel === "SHOPEE" ? "SPX Express" : "J&T Express",
          dry_run: whDryRun,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | WebhookSimulateResponse
        | { message?: string; detail?: string }
        | null;
      if (!res.ok) {
        const msg =
          (body && "message" in body && body.message) ||
          (body && "detail" in body && body.detail) ||
          `HTTP ${res.status}`;
        throw new Error(msg);
      }
      setWhResult(body as WebhookSimulateResponse);
      if (!whDryRun && (body as WebhookSimulateResponse)?.status === "SYNCED") {
        void loadPayouts();
      }
    } catch (err) {
      setWhError(err instanceof Error ? err.message : "Không thể kiểm thử đồng bộ đơn sàn.");
    } finally {
      setWhLoading(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* 1. Đối soát dòng tiền quyết toán sàn */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Đối soát dòng tiền quyết toán sàn
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Theo dõi doanh thu gộp, phí sàn, thuế khấu trừ tại nguồn và tiền thực nhận về ví mỗi
              ngày.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPayoutCsv}
              disabled={filteredDailyRows.length === 0}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Xuất bảng đối soát (.csv)
            </button>
            <button
              type="button"
              onClick={() => loadPayouts()}
              disabled={loadingPayouts}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingPayouts ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Làm mới
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc theo sàn">
            {(
              [
                { value: "", label: "Tất cả sàn" },
                { value: "SHOPEE", label: "Shopee" },
                { value: "TIKTOK", label: "TikTok Shop" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value || "all"}
                type="button"
                aria-pressed={filterChannel === opt.value}
                onClick={() => {
                  setFilterChannel(opt.value);
                  setReconcileFilter("ALL");
                  setShowAllRows(false);
                }}
                className={`min-h-[34px] rounded-full px-3.5 text-xs font-medium transition-colors ${
                  filterChannel === opt.value
                    ? "bg-stone-900 text-white"
                    : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Chọn khoảng ngày"
          >
            {DAY_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => {
                  setDays(d);
                  setReconcileFilter("ALL");
                  setShowAllRows(false);
                }}
                className={`min-h-[34px] rounded-full px-3.5 text-xs font-medium transition-colors ${
                  days === d
                    ? "bg-stone-900 text-white"
                    : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                {d} ngày
              </button>
            ))}
          </div>
        </div>

        {payoutError && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{payoutError}</p>
        )}

        {payouts && (
          <>
            {/* 4-card KPI tổng quan */}
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                <p className="text-[11px] font-medium text-stone-500">Tổng doanh thu gộp</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-stone-900">
                  {formatVnd(kpiOverview.gross)}
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  {kpiOverview.totalOrders.toLocaleString("vi-VN")} đơn trong {days} ngày
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                <p className="text-[11px] font-medium text-stone-500">Tổng phí sàn</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-amber-700">
                  {formatVnd(kpiOverview.fee)}
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  Chiếm {formatViPercent(kpiOverview.feePct)} doanh thu gộp
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                <p className="text-[11px] font-medium text-stone-500">
                  Thuế khấu trừ (NĐ 117/2025)
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-stone-800">
                  {formatVnd(kpiOverview.tax)}
                </p>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  Chiếm {formatViPercent(kpiOverview.taxPct)} · chuẩn hàng hóa 1,50%
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <p className="text-[11px] font-medium text-emerald-800">Thực nhận về ví</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-emerald-700">
                  {formatVnd(kpiOverview.net)}
                </p>
                <p className="mt-0.5 text-[11px] text-emerald-800/80">
                  Tổng chi phí sàn + thuế {formatViPercent(kpiOverview.totalCostPct)}
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-xl border border-stone-200 bg-stone-50/80 px-3.5 py-2.5 text-xs text-stone-600">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-stone-500"
                aria-hidden="true"
              />
              <p>
                <strong className="font-medium text-stone-800">
                  Đối soát thuế theo Nghị định 117/2025/NĐ-CP:
                </strong>{" "}
                từ 01/07/2025, sàn TMĐT có chức năng thanh toán khấu trừ tại nguồn{" "}
                <strong className="font-medium text-stone-800">1% GTGT + 0,5% TNCN (1,5%)</strong>{" "}
                trên doanh thu bán hàng hóa. Bảng dưới tự kiểm tra công thức{" "}
                <span className="font-medium text-stone-700">
                  Thực nhận = Doanh thu gộp − Phí sàn − Thuế khấu trừ
                </span>
                .
              </p>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {payouts.summaries.map((s) => (
                <div
                  key={s.channel}
                  className="rounded-xl border border-stone-200 bg-stone-50/70 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-stone-900">
                      {CHANNEL_LABEL[s.channel]}
                    </span>
                    <span className="rounded-full bg-stone-200/80 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
                      {s.total_orders.toLocaleString("vi-VN")} đơn · Phí + thuế{" "}
                      {formatViPercent(s.effective_fee_pct)}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <p className="text-stone-500">Doanh thu gộp</p>
                      <p className="mt-0.5 font-semibold tabular-nums text-stone-900">
                        {formatVnd(s.gross_vnd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Thực nhận về ví</p>
                      <p className="mt-0.5 font-semibold tabular-nums text-emerald-700">
                        {formatVnd(s.net_payout_vnd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Phí sàn</p>
                      <p className="mt-0.5 font-medium tabular-nums text-amber-700">
                        {formatVnd(s.fee_vnd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Thuế khấu trừ tại nguồn</p>
                      <p className="mt-0.5 font-medium tabular-nums text-stone-700">
                        {formatVnd(s.tax_withheld_vnd)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Lọc trạng thái đối soát"
              >
                {(
                  [
                    { value: "ALL", label: `Tất cả (${reconcileCounts.all})` },
                    { value: "MATCHED", label: `Khớp số liệu (${reconcileCounts.matched})` },
                    { value: "MISMATCH", label: `Có chênh lệch (${reconcileCounts.mismatch})` },
                  ] as const
                ).map((opt) => {
                  const isActive = reconcileFilter === opt.value;
                  const highlightMismatch =
                    opt.value === "MISMATCH" && reconcileCounts.mismatch > 0 && !isActive;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setReconcileFilter(opt.value);
                        setShowAllRows(false);
                      }}
                      className={`min-h-[32px] rounded-full px-3 text-xs font-medium transition-colors ${
                        isActive
                          ? "bg-stone-900 text-white"
                          : highlightMismatch
                            ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                            : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-stone-500">
                Hiển thị {visibleRows.length}/{filteredDailyRows.length} phiên quyết toán theo ngày
              </p>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500">
                    <th className="py-2.5 pr-3 font-medium">Ngày</th>
                    <th className="py-2.5 pr-3 font-medium">Sàn</th>
                    <th className="py-2.5 pr-3 text-right font-medium">Doanh thu gộp</th>
                    <th className="py-2.5 pr-3 text-right font-medium">Phí sàn</th>
                    <th className="py-2.5 pr-3 text-right font-medium">Thuế khấu trừ</th>
                    <th className="py-2.5 pr-3 text-right font-medium">Thực nhận về ví</th>
                    <th className="py-2.5 text-right font-medium">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const diff = getRowDiff(row);
                    return (
                      <tr
                        key={`${row.order_date}-${row.channel}`}
                        className="border-b border-stone-100 last:border-b-0"
                      >
                        <td className="py-2.5 pr-3 tabular-nums text-stone-700">
                          {formatViDate(row.order_date)}
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-stone-900">
                          {CHANNEL_LABEL[row.channel]}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-stone-800">
                          {formatVnd(row.gross_vnd)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-amber-700">
                          {formatVnd(row.fee_vnd)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-stone-600">
                          {formatVnd(row.tax_withheld_vnd)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold tabular-nums text-emerald-700">
                          {formatVnd(row.net_payout_vnd)}
                        </td>
                        <td className="py-2.5 text-right">
                          {diff === 0 ? (
                            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                              Khớp số liệu
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                              Lệch {formatVnd(diff)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredDailyRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-stone-500">
                        {reconcileFilter === "MISMATCH"
                          ? "Không có dòng chênh lệch nào trong khoảng thời gian đã chọn."
                          : "Chưa có dữ liệu đối soát trong khoảng thời gian đã chọn."}
                      </td>
                    </tr>
                  )}
                </tbody>
                {filteredDailyRows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-stone-200 bg-stone-50 font-semibold text-stone-900">
                      <td colSpan={2} className="py-2.5 pr-3">
                        Tổng cộng ({filteredDailyRows.length} dòng)
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {formatVnd(payoutTotals.gross)}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-amber-700">
                        {formatVnd(payoutTotals.fee)}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-stone-700">
                        {formatVnd(payoutTotals.tax)}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-emerald-700">
                        {formatVnd(payoutTotals.net)}
                      </td>
                      <td className="py-2.5 text-right text-[11px] font-medium text-stone-500">
                        Sau phí &amp; thuế
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {filteredDailyRows.length > 14 && (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowAllRows((prev) => !prev)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 px-3 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  {showAllRows ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      Thu gọn còn 14 dòng
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Xem tất cả {filteredDailyRows.length} dòng
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* 2. Xuất danh mục & Nhập đơn hàng */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-start gap-2.5">
            <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-stone-700" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Xuất danh mục đăng hàng loạt
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Tạo file danh mục sản phẩm đang hoạt động kèm giá bán, mã vạch EAN-13, link ảnh và
                tồn kho khả dụng theo từng kho.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-stone-700">Sàn đích</span>
                <select
                  value={exportChannel}
                  onChange={(e) => setExportChannel(e.target.value as Channel)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                >
                  <option value="SHOPEE">Shopee Seller Center</option>
                  <option value="TIKTOK">TikTok Shop Seller Center</option>
                </select>
              </label>

              <label className="block">
                <span className="font-medium text-stone-700">Kho lấy số tồn khả dụng</span>
                <select
                  value={exportWarehouse}
                  onChange={(e) => setExportWarehouse(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                >
                  {WAREHOUSE_OPTIONS.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <span className="font-medium text-stone-700">Định dạng tải xuống</span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {(
                  [
                    { value: "xlsx", label: "Excel (.xlsx)" },
                    { value: "csv", label: "CSV UTF-8 (.csv)" },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.value}
                    type="button"
                    aria-pressed={exportFormat === fmt.value}
                    onClick={() => setExportFormat(fmt.value)}
                    className={`min-h-[38px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                      exportFormat === fmt.value
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              <p className="flex items-center gap-1.5 font-medium text-stone-800">
                <Info className="h-3.5 w-3.5 text-stone-500" aria-hidden="true" />
                {EXPORT_COLUMNS_PREVIEW[exportChannel].length} cột sẽ có trong file{" "}
                {CHANNEL_LABEL[exportChannel]}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {EXPORT_COLUMNS_PREVIEW[exportChannel].map((col) => (
                  <span
                    key={col}
                    className="rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] text-stone-700"
                  >
                    {col}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-stone-500">
                Lưu ý khi tải lên {CHANNEL_LABEL[exportChannel]}: giữ nguyên dòng tiêu đề, kiểm tra
                cân nặng đóng gói và ảnh bìa trước khi đăng bán chính thức.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleExportCatalog()}
              disabled={exporting}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {exporting
                ? "Đang tạo file xuất…"
                : `Tải file danh mục ${CHANNEL_LABEL[exportChannel]}`}
            </button>

            {exportNotice && (
              <p className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {exportNotice}
              </p>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <Upload className="mt-0.5 h-5 w-5 shrink-0 text-stone-700" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Nhập đơn từ Seller Center
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Kiểm tra trước dữ liệu đơn hàng CSV, tự phát hiện mã trùng và trừ tồn kho chính
                  xác khi xác nhận.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 hover:bg-stone-100"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Tải file mẫu
            </button>
          </div>

          <ol className="mt-4 grid grid-cols-4 gap-1.5 text-[11px]" aria-label="Quy trình nhập đơn">
            {[
              { step: 1, label: "File mẫu" },
              { step: 2, label: "Chọn CSV" },
              { step: 3, label: "Kiểm tra" },
              { step: 4, label: "Ghi đơn" },
            ].map((item) => {
              const active = importStep >= item.step;
              return (
                <li
                  key={item.step}
                  className={`rounded-lg px-2 py-1.5 text-center font-medium ${
                    active ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-500"
                  }`}
                >
                  {item.step}. {item.label}
                </li>
              );
            })}
          </ol>

          <div className="mt-4 space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-stone-700">Nguồn sàn</span>
                <select
                  value={importChannel}
                  onChange={(e) => setImportChannel(e.target.value as Channel)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                >
                  <option value="SHOPEE">Shopee</option>
                  <option value="TIKTOK">TikTok Shop</option>
                </select>
              </label>

              <label className="block">
                <span className="font-medium text-stone-700">Kho xuất hàng</span>
                <select
                  value={importWarehouse}
                  onChange={(e) => setImportWarehouse(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                >
                  {WAREHOUSE_OPTIONS.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => acceptFile(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  acceptFile(e.dataTransfer.files?.[0] ?? null);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${
                  isDragging
                    ? "border-stone-900 bg-stone-100"
                    : "border-stone-300 bg-stone-50/70 hover:border-stone-400 hover:bg-stone-50"
                }`}
              >
                <Upload className="h-5 w-5 text-stone-500" aria-hidden="true" />
                {selectedFile ? (
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                    <span className="font-medium text-stone-900">{selectedFile.name}</span>
                    <span className="text-stone-500">({formatFileSize(selectedFile.size)})</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        acceptFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      className="inline-flex items-center gap-0.5 rounded-md border border-stone-300 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      Bỏ chọn
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="mt-2 font-medium text-stone-800">
                      Kéo thả file CSV vào đây hoặc bấm để chọn file
                    </p>
                    <p className="mt-0.5 text-[11px] text-stone-500">
                      Hỗ trợ file .csv xuất từ Shopee / TikTok Shop (mã hoá UTF-8)
                    </p>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void runImport(true)}
              disabled={importing || !selectedFile}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {importing ? "Đang kiểm tra file CSV…" : "Kiểm tra trước dữ liệu đơn hàng"}
            </button>
          </div>

          {importError && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {importError}
            </p>
          )}

          {importResult && (
            <div className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-stone-900">
                  {importResult.dry_run
                    ? "Kết quả kiểm tra trước (chưa ghi đơn)"
                    : "Đã nhập đơn thành công"}
                </p>
                {importResult.errors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDownloadErrorCsv(importResult.errors)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                  >
                    <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
                    Tải file dòng lỗi (.csv)
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-white p-2 ring-1 ring-stone-200">
                  <p className="text-[11px] text-stone-500">Hợp lệ / đã nhập</p>
                  <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                    {importResult.imported_orders}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2 ring-1 ring-stone-200">
                  <p className="text-[11px] text-stone-500">Bỏ qua trùng mã</p>
                  <p className="mt-0.5 text-sm font-semibold text-stone-800">
                    {importResult.skipped_duplicates}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2 ring-1 ring-stone-200">
                  <p className="text-[11px] text-stone-500">Dòng lỗi</p>
                  <p className="mt-0.5 text-sm font-semibold text-red-700">
                    {importResult.failed_rows}
                  </p>
                </div>
              </div>

              <p className="text-stone-700">
                Tổng doanh thu: <strong>{formatVnd(importResult.total_gross_vnd)}</strong> · Thực
                nhận dự kiến:{" "}
                <strong className="text-emerald-700">
                  {formatVnd(importResult.total_net_vnd)}
                </strong>
              </p>

              {importResult.errors.length > 0 && (
                <ul className="space-y-1 rounded-lg bg-red-50/70 p-2.5 text-red-800">
                  {importResult.errors.slice(0, 5).map((err) => (
                    <li key={`${err.row_number}-${err.order_code}`}>
                      Dòng {err.row_number} ({err.order_code || "trống"} / {err.sku || "trống"}):{" "}
                      {err.reason}
                    </li>
                  ))}
                  {importResult.errors.length > 5 && (
                    <li className="font-medium">
                      …và {importResult.errors.length - 5} dòng lỗi khác. Bấm &quot;Tải file dòng
                      lỗi&quot; để xem đầy đủ.
                    </li>
                  )}
                </ul>
              )}

              {importResult.dry_run && importResult.imported_orders > 0 && (
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void runImport(false)}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {importing
                    ? "Đang ghi đơn…"
                    : `Xác nhận nhập ${importResult.imported_orders} đơn & trừ tồn kho`}
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 3. Công cụ kiểm thử kỹ thuật (mặc định thu gọn) */}
      <section className="rounded-2xl border border-stone-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setDevToolsOpen((prev) => !prev)}
          aria-expanded={devToolsOpen}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-700">
              <Webhook className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                Công cụ kiểm thử đồng bộ đơn tự động (môi trường thử nghiệm)
              </h2>
              <p className="text-xs text-stone-500">
                Chỉ dành cho quản trị viên kiểm tra luồng nhận đơn và trừ tồn kho từ sàn.
              </p>
            </div>
          </div>
          {devToolsOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
          )}
        </button>

        {devToolsOpen && (
          <div className="border-t border-stone-100 px-5 pb-5 pt-4">
            <form onSubmit={(e) => void handleWebhookSimulate(e)} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="block">
                  <span className="font-medium text-stone-700">Sàn nguồn</span>
                  <select
                    value={whChannel}
                    onChange={(e) => {
                      const ch = e.target.value as Channel;
                      setWhChannel(ch);
                      setWhOrderCode(`${ch === "SHOPEE" ? "SP" : "TT"}-TEST-001`);
                    }}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                  >
                    <option value="SHOPEE">Shopee</option>
                    <option value="TIKTOK">TikTok Shop</option>
                  </select>
                </label>

                <label className="block">
                  <span className="font-medium text-stone-700">Kho đồng bộ</span>
                  <select
                    value={whWarehouse}
                    onChange={(e) => setWhWarehouse(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                  >
                    {WAREHOUSE_OPTIONS.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="font-medium text-stone-700">Mã đơn thử nghiệm</span>
                  <input
                    type="text"
                    value={whOrderCode}
                    onChange={(e) => setWhOrderCode(e.target.value)}
                    placeholder="SP-TEST-001"
                    required
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                  />
                </label>

                <label className="block">
                  <span className="font-medium text-stone-700">SKU sản phẩm</span>
                  <input
                    type="text"
                    value={whSku}
                    onChange={(e) => setWhSku(e.target.value)}
                    placeholder="KOMA-001-S"
                    required
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                  />
                </label>

                <label className="block">
                  <span className="font-medium text-stone-700">Số lượng</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={whQty}
                    onChange={(e) => setWhQty(Number(e.target.value) || 1)}
                    required
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-stone-300 bg-white px-3 text-xs"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-stone-700">
                  <input
                    type="checkbox"
                    checked={whDryRun}
                    onChange={(e) => setWhDryRun(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300"
                  />
                  Chỉ chạy kiểm tra (chưa ghi đơn vào hệ thống)
                </label>

                <button
                  type="submit"
                  disabled={whLoading}
                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                >
                  <Webhook className="h-4 w-4" aria-hidden="true" />
                  {whLoading
                    ? "Đang kiểm tra…"
                    : whDryRun
                      ? "Chạy kiểm tra thử"
                      : "Gửi đơn thử & trừ tồn"}
                </button>
              </div>
            </form>

            {whError && (
              <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {whError}
              </p>
            )}

            {whResult && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs">
                <p className="font-semibold text-stone-900">{whResult.message}</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-stone-700 sm:grid-cols-4">
                  <div>
                    <span className="text-stone-500">Kênh:</span>{" "}
                    <strong>{CHANNEL_LABEL[whResult.channel]}</strong>
                  </div>
                  <div>
                    <span className="text-stone-500">Kho:</span>{" "}
                    <strong>{whResult.warehouse_code}</strong>
                  </div>
                  <div>
                    <span className="text-stone-500">Doanh thu:</span>{" "}
                    <strong>{formatVnd(whResult.gross_vnd)}</strong>
                  </div>
                  <div>
                    <span className="text-stone-500">Trừ kho:</span>{" "}
                    <strong
                      className={whResult.stock_deducted ? "text-emerald-700" : "text-stone-600"}
                    >
                      {whResult.stock_deducted ? "Đã trừ tồn kho" : "Chưa trừ"}
                    </strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
