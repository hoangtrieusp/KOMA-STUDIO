"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, QrCode } from "lucide-react";

interface VietQrCardProps {
  qrCode: string;
  orderCode: string;
  expired: boolean;
}

export function VietQrCard({ qrCode, orderCode, expired }: VietQrCardProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrCode, {
      width: 224,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#1c1917", light: "#ffffff" },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [qrCode]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(qrCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors.
    }
  }

  return (
    <div className="mx-auto mt-4 max-w-sm rounded-xl border border-stone-200 bg-white p-4 text-center shadow-xs">
      <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-stone-900">
        <QrCode className="h-4 w-4 text-teal-700" aria-hidden="true" />
        Mã VietQR thanh toán đơn {orderCode}
      </p>

      {expired ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-6 text-xs text-amber-900">
          Mã QR này đã hết hiệu lực giữ chỗ. Vui lòng tạo liên kết thanh toán mới trước khi chuyển
          khoản để tránh giao dịch bị treo.
        </div>
      ) : (
        <>
          <div className="mt-3 flex justify-center">
            {dataUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={dataUrl}
                alt={`Mã VietQR thanh toán đơn hàng ${orderCode}`}
                width={224}
                height={224}
                className="h-56 w-56 rounded-lg border border-stone-100 bg-white p-1"
              />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 text-xs text-stone-500">
                Đang tạo mã QR…
              </div>
            )}
          </div>
          <p className="mt-2 text-[11px] text-stone-600">
            Mở ứng dụng ngân hàng bất kỳ (NAPAS 247 / VietQR) và quét mã phía trên để thanh toán
            đúng số tiền.
          </p>
          <div className="mt-2 flex items-center justify-center">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-stone-200 bg-stone-50 px-3 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Đã sao chép chuỗi VietQR
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Sao chép chuỗi EMVCo dự phòng
                </>
              )}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
