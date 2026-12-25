"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, RefreshCw, ShieldCheck, Upload, Webhook } from "lucide-react";

type Channel = "SHOPEE" | "TIKTOK";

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

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))} ₫`;
}

export function MarketplaceHub() {
  const [filterChannel, setFilterChannel] = useState<"" | Channel>("");
  const [days, setDays] = useState<number>(30);
  const [payouts, setPayouts] = useState<PayoutResponse | null>(null);
  const [loadingPayouts, setLoadingPayouts] = useState(true);
  const [payoutError, setPayoutError] = useState<string | null>(null);

  const [exportChannel, setExportChannel] = useState<Channel>("SHOPEE");
  const [exportWarehouse, setExportWarehouse] = useState<string>("HUB-HCM");
  const [exportFormat, setExportFormat] = useState<"xlsx" | "csv">("xlsx");
  const [exporting, setExporting] = useState(false);

  const [importChannel, setImportChannel] = useState<Channel>("SHOPEE");
  const [importWarehouse, setImportWarehouse] = useState<string>("HUB-HCM");
  const [dryRun, setDryRun] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResponse | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const [whChannel, setWhChannel] = useState<Channel>("SHOPEE");
  const [whWarehouse, setWhWarehouse] = useState<string>("HUB-HCM");
  const [whOrderCode, setWhOrderCode] = useState<string>("SP-WH-DEMO-001");
  const [whSku, setWhSku] = useState<string>("KOMA-001-S");
  const [whQty, setWhQty] = useState<number>(1);
  const [whDryRun, setWhDryRun] = useState<boolean>(true);
  const [whLoading, setWhLoading] = useState<boolean>(false);
  const [whResult, setWhResult] = useState<WebhookSimulateResponse | null>(null);
  const [whError, setWhError] = useState<string | null>(null);

  async function handleWebhookSimulate(e: React.FormEvent) {
    e.preventDefault();
    setWhLoading(true);
    setWhError(null);
    setWhResult(null);
    try {
      const orderCode =
        whOrderCode.trim() || `${whChannel === "SHOPEE" ? "SP" : "TT"}-WH-${Date.now()}`;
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
          shipping_address: "Đơn giả lập webhook đồng bộ kho trung tâm",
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
      setWhError(err instanceof Error ? err.message : "Không thể giả lập webhook đơn sàn.");
    } finally {
      setWhLoading(false);
    }
  }

  const loadPayouts = useCallback(async () => {
    setLoadingPayouts(true);
    setPayoutError(null);
    try {
      const qs = new URLSearchParams({ days: String(days) });
      if (filterChannel) qs.set("channel", filterChannel);
      const res = await fetch(`/api/backend/api/v1/admin/marketplace/payouts?${qs.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Không tải được dữ liệu đối soát (${res.status})`);
      }
      const data = (await res.json()) as PayoutResponse;
      setPayouts(data);
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : "Lỗi tải đối soát sàn.");
    } finally {
      setLoadingPayouts(false);
    }
  }, [days, filterChannel]);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({ days: String(days) });
    if (filterChannel) qs.set("channel", filterChannel);
    fetch(`/api/backend/api/v1/admin/marketplace/payouts?${qs.toString()}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Không tải được dữ liệu đối soát (${res.status})`);
        }
        return (await res.json()) as PayoutResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setPayouts(data);
          setPayoutError(null);
          setLoadingPayouts(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPayoutError(err instanceof Error ? err.message : "Lỗi tải đối soát sàn.");
          setLoadingPayouts(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [days, filterChannel]);

  async function handleExportCatalog() {
    setExporting(true);
    try {
      const qs = new URLSearchParams({
        channel: exportChannel,
        format: exportFormat,
        warehouse_code: exportWarehouse,
      });
      const res = await fetch(
        `/api/backend/api/v1/admin/marketplace/catalog-export?${qs.toString()}`,
        { credentials: "include" }
      );
      if (!res.ok) {
        throw new Error(`Xuất danh mục thất bại (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `koma-${exportChannel.toLowerCase()}-mass-upload.${exportFormat}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : "Lỗi xuất file danh mục.");
    } finally {
      setExporting(false);
    }
  }

  function handleDownloadSampleCsv() {
    const sample = [
      "order_code,sku,qty,unit_price_vnd,platform_fee_vnd,platform_tax_withheld_vnd,shipping_recipient,tracking_code",
      "SP-20261224-0001,KOMA-SADIE-S,1,437000,93955,6555,Nguyễn Minh Anh,SPXVN00123456",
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

  async function handleImportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setImportError("Vui lòng chọn file CSV xuất từ Seller Center.");
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const form = new FormData();
      form.append("file", selectedFile);
      form.append("channel", importChannel);
      form.append("warehouse_code", importWarehouse);
      form.append("dry_run", dryRun ? "true" : "false");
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
      if (!dryRun) {
        void loadPayouts();
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Lỗi nhập đơn hàng.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Đối soát dòng tiền Payout sàn
            </h2>
            <p className="text-xs text-stone-500">
              Tổng hợp doanh thu gộp, phí sàn, thuế khấu trừ tại nguồn và tiền thực nhận mỗi ngày.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo sàn"
              value={filterChannel}
              onChange={(e) => setFilterChannel(e.target.value as "" | Channel)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800"
            >
              <option value="">Tất cả sàn</option>
              <option value="SHOPEE">Shopee</option>
              <option value="TIKTOK">TikTok Shop</option>
            </select>
            <select
              aria-label="Khoảng thời gian"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800"
            >
              <option value={7}>7 ngày gần nhất</option>
              <option value={30}>30 ngày gần nhất</option>
              <option value={90}>90 ngày gần nhất</option>
            </select>
            <button
              type="button"
              onClick={() => void loadPayouts()}
              disabled={loadingPayouts}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingPayouts ? "animate-spin" : ""}`} />
              Làm mới
            </button>
          </div>
        </div>

        {payoutError && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{payoutError}</p>
        )}

        {payouts && (
          <>
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              {payouts.summaries.map((s) => (
                <div
                  key={s.channel}
                  className="rounded-xl border border-stone-200 bg-stone-50/70 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-stone-900">
                      {CHANNEL_LABEL[s.channel]}
                    </span>
                    <span className="rounded-full bg-stone-200/80 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
                      {s.total_orders.toLocaleString("vi-VN")} đơn · Phí + thuế{" "}
                      {s.effective_fee_pct}%
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <p className="text-stone-500">Doanh thu gộp (GMV)</p>
                      <p className="mt-0.5 font-semibold text-stone-900">
                        {formatVnd(s.gross_vnd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Thực nhận (Net Payout)</p>
                      <p className="mt-0.5 font-semibold text-emerald-700">
                        {formatVnd(s.net_payout_vnd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Phí sàn</p>
                      <p className="mt-0.5 font-medium text-stone-700">{formatVnd(s.fee_vnd)}</p>
                    </div>
                    <div>
                      <p className="text-stone-500">Thuế sàn khấu trừ</p>
                      <p className="mt-0.5 font-medium text-stone-700">
                        {formatVnd(s.tax_withheld_vnd)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500">
                    <th className="py-2 pr-3 font-medium">Ngày</th>
                    <th className="py-2 pr-3 font-medium">Sàn</th>
                    <th className="py-2 pr-3 text-right font-medium">Doanh thu gộp</th>
                    <th className="py-2 pr-3 text-right font-medium">Phí sàn</th>
                    <th className="py-2 pr-3 text-right font-medium">Thuế khấu trừ</th>
                    <th className="py-2 text-right font-medium">Thực nhận</th>
                  </tr>
                </thead>
                <tbody>
                  {payouts.daily_rows.slice(0, 20).map((row) => (
                    <tr
                      key={`${row.order_date}-${row.channel}`}
                      className="border-b border-stone-100 last:border-b-0"
                    >
                      <td className="py-2 pr-3 font-mono text-stone-700">{row.order_date}</td>
                      <td className="py-2 pr-3 font-medium text-stone-900">
                        {CHANNEL_LABEL[row.channel]}
                      </td>
                      <td className="py-2 pr-3 text-right text-stone-800">
                        {formatVnd(row.gross_vnd)}
                      </td>
                      <td className="py-2 pr-3 text-right text-amber-700">
                        {formatVnd(row.fee_vnd)}
                      </td>
                      <td className="py-2 pr-3 text-right text-stone-600">
                        {formatVnd(row.tax_withheld_vnd)}
                      </td>
                      <td className="py-2 text-right font-semibold text-emerald-700">
                        {formatVnd(row.net_payout_vnd)}
                      </td>
                    </tr>
                  ))}
                  {payouts.daily_rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-stone-500">
                        Chưa có dữ liệu đối soát trong khoảng thời gian đã chọn.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-start gap-2.5">
            <FileSpreadsheet className="mt-0.5 h-5 w-5 text-stone-700" />
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Xuất danh mục đăng hàng loạt
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Tải file Excel/CSV chuẩn cột Seller Center kèm giá bán, mã EAN-13, link ảnh và tồn
                kho thực tế để đẩy sản phẩm lên Shopee hoặc TikTok Shop.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3 text-xs">
            <label className="block">
              <span className="font-medium text-stone-700">Sàn đích</span>
              <select
                value={exportChannel}
                onChange={(e) => setExportChannel(e.target.value as Channel)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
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
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
              >
                {WAREHOUSE_OPTIONS.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-stone-700">Định dạng file</span>
              <select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as "xlsx" | "csv")}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
              >
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="csv">CSV UTF-8 (.csv)</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => void handleExportCatalog()}
              disabled={exporting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exporting ? "Đang tạo file…" : "Tải file đăng sản phẩm lên sàn"}
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <Upload className="mt-0.5 h-5 w-5 text-stone-700" />
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Nhập đơn từ Seller Center
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Nạp file đơn CSV từ Shopee/TikTok, tự chống trùng mã đơn và trừ tồn kho nguyên tử.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="shrink-0 text-xs font-medium text-stone-700 underline hover:text-stone-900"
            >
              Tải file mẫu
            </button>
          </div>

          <form onSubmit={(e) => void handleImportSubmit(e)} className="mt-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-stone-700">Nguồn sàn</span>
                <select
                  value={importChannel}
                  onChange={(e) => setImportChannel(e.target.value as Channel)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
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
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                >
                  {WAREHOUSE_OPTIONS.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="font-medium text-stone-700">Chọn file CSV đơn hàng</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs"
              />
            </label>

            <label className="flex items-center gap-2 text-xs text-stone-700">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300"
              />
              Chạy kiểm tra trước (Dry-run, chưa ghi đơn &amp; chưa trừ tồn kho)
            </label>

            <button
              type="submit"
              disabled={importing}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {importing
                ? "Đang xử lý CSV…"
                : dryRun
                  ? "Kiểm tra file đơn hàng (Dry-run)"
                  : "Nhập đơn & trừ tồn kho ngay"}
            </button>
          </form>

          {importError && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {importError}
            </p>
          )}

          {importResult && (
            <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
              <p className="font-semibold text-stone-900">
                {importResult.dry_run ? "Kết quả kiểm tra (Dry-run)" : "Kết quả nhập đơn"}
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <div>
                  <span className="text-stone-500">Hợp lệ / đã nhập:</span>{" "}
                  <strong className="text-emerald-700">{importResult.imported_orders}</strong>
                </div>
                <div>
                  <span className="text-stone-500">Bỏ qua trùng:</span>{" "}
                  <strong>{importResult.skipped_duplicates}</strong>
                </div>
                <div>
                  <span className="text-stone-500">Lỗi:</span>{" "}
                  <strong className="text-red-700">{importResult.failed_rows}</strong>
                </div>
              </div>
              <p className="mt-2 text-stone-700">
                Tổng GMV: <strong>{formatVnd(importResult.total_gross_vnd)}</strong> · Thực nhận dự
                kiến:{" "}
                <strong className="text-emerald-700">
                  {formatVnd(importResult.total_net_vnd)}
                </strong>
              </p>
              {importResult.errors.length > 0 && (
                <ul className="mt-2 space-y-1 text-red-700">
                  {importResult.errors.slice(0, 5).map((err) => (
                    <li key={`${err.row_number}-${err.order_code}`}>
                      Dòng {err.row_number} ({err.order_code || "trống"} / {err.sku || "trống"}):{" "}
                      {err.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Giả lập API Webhook Sàn (Shopee / TikTok Shop) chống bán âm kho */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-white">
              <Webhook className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                Giả lập API Webhook Sàn (Shopee / TikTok Shop)
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                Gửi đơn giả lập ký chữ ký HMAC-SHA256 về kho trung tâm (
                <code className="rounded bg-stone-100 px-1 py-0.5 text-[11px]">
                  POST /api/v1/webhooks/marketplace/orders
                </code>
                ), kiểm tra chống trùng mã đơn (idempotent) và trừ kho nguyên tử chống bán âm kho.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            HMAC-SHA256 + Atomic Lock
          </span>
        </div>

        <form onSubmit={(e) => void handleWebhookSimulate(e)} className="mt-4 space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="block">
              <span className="font-medium text-stone-700">Sàn nguồn</span>
              <select
                value={whChannel}
                onChange={(e) => {
                  const ch = e.target.value as Channel;
                  setWhChannel(ch);
                  setWhOrderCode(
                    `${ch === "SHOPEE" ? "SP" : "TT"}-WH-${Math.floor(1000 + Math.random() * 9000)}`,
                  );
                }}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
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
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
              >
                {WAREHOUSE_OPTIONS.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-stone-700">Mã đơn sàn</span>
              <input
                type="text"
                value={whOrderCode}
                onChange={(e) => setWhOrderCode(e.target.value)}
                placeholder="SP-WH-DEMO-001"
                required
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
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
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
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
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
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
              Chế độ thử nghiệm (Dry-run: kiểm tra chữ ký &amp; tồn kho, chưa ghi đơn)
            </label>

            <button
              type="submit"
              disabled={whLoading}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
            >
              <Webhook className="h-4 w-4" aria-hidden="true" />
              {whLoading
                ? "Đang gửi webhook…"
                : whDryRun
                  ? "Test Webhook (Dry-run)"
                  : "Bắn Webhook & trừ kho thật"}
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-stone-900">{whResult.message}</p>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                {whResult.status}
              </span>
            </div>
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
                <span className="text-stone-500">GMV:</span>{" "}
                <strong>{formatVnd(whResult.gross_vnd)}</strong>
              </div>
              <div>
                <span className="text-stone-500">Trừ kho:</span>{" "}
                <strong className={whResult.stock_deducted ? "text-emerald-700" : "text-stone-600"}>
                  {whResult.stock_deducted ? "Đã trừ nguyên tử" : "Chưa trừ"}
                </strong>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
