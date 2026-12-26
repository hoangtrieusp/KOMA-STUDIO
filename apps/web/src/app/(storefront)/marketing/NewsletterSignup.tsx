"use client";

import { type FormEvent, useState } from "react";
import { CheckCircle2, Mail, ShieldCheck } from "lucide-react";

type Mode = "subscribe" | "unsubscribe";
type SubmitState = "idle" | "submitting" | "done" | "error";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; detail?: string };
    if (typeof body.message === "string" && body.message.trim()) return body.message;
    if (typeof body.detail === "string" && body.detail.trim()) return body.detail;
  } catch {
    // Ignore non-JSON error responses.
  }
  return fallback;
}

/**
 * PDPL-compliant newsletter opt-in & opt-out (Law 91/2025):
 * - Consent checkbox is NEVER pre-checked.
 * - Full privacy policy notice is inspectable inline.
 * - Users can withdraw consent (unsubscribe) at any time.
 */
export function NewsletterSignup() {
  const [mode, setMode] = useState<Mode>("subscribe");
  const [email, setEmail] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);
  const [state, setState] = useState<SubmitState>("idle");
  const [message, setMessage] = useState<string | null>(null);

  function switchMode(next: Mode) {
    setMode(next);
    setState("idle");
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const normalized = email.trim().toLowerCase();
    if (!EMAIL_RE.test(normalized)) {
      setState("error");
      setMessage("Vui lòng nhập địa chỉ email hợp lệ (ví dụ: tenban@gmail.com).");
      return;
    }

    if (mode === "subscribe" && !optIn) {
      setState("error");
      setMessage("Vui lòng đánh dấu đồng ý nhận bản tin trước khi đăng ký.");
      return;
    }

    setState("submitting");
    try {
      if (mode === "subscribe") {
        const res = await fetch("/api/backend/api/v1/reviews-cms/newsletter/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: normalized, marketing_opt_in: true }),
        });
        if (!res.ok) {
          setState("error");
          const fallback =
            res.status === 409
              ? "Email này đã đăng ký nhận bản tin trước đó."
              : res.status === 429
                ? "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút."
                : "Không thể đăng ký lúc này, vui lòng thử lại sau.";
          setMessage(await extractErrorMessage(res, fallback));
          return;
        }
        setState("done");
        setMessage(
          `Đăng ký thành công! Email ${normalized} đã được lưu vào danh sách nhận ưu đãi KOMA STUDIO.`,
        );
        setEmail("");
        setOptIn(false);
      } else {
        const res = await fetch("/api/backend/api/v1/reviews-cms/newsletter/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: normalized }),
        });
        if (!res.ok) {
          setState("error");
          setMessage(
            await extractErrorMessage(res, "Không thể hủy đăng ký lúc này, vui lòng thử lại sau."),
          );
          return;
        }
        setState("done");
        setMessage(
          `Đã cập nhật yêu cầu hủy đăng ký cho email ${normalized}. Bạn sẽ không còn nhận email khuyến mãi từ KOMA STUDIO.`,
        );
        setEmail("");
      }
    } catch {
      setState("error");
      setMessage("Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.");
    }
  }

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Quản lý bản tin ưu đãi"
        className="inline-flex rounded-lg border border-neutral-200 bg-neutral-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "subscribe"}
          onClick={() => switchMode("subscribe")}
          className={`min-h-[40px] rounded-md px-4 text-xs font-medium transition-colors ${
            mode === "subscribe"
              ? "bg-white text-neutral-950 shadow-xs"
              : "text-neutral-600 hover:text-neutral-900"
          }`}
        >
          Đăng ký nhận bản tin
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "unsubscribe"}
          onClick={() => switchMode("unsubscribe")}
          className={`min-h-[40px] rounded-md px-4 text-xs font-medium transition-colors ${
            mode === "unsubscribe"
              ? "bg-white text-neutral-950 shadow-xs"
              : "text-neutral-600 hover:text-neutral-900"
          }`}
        >
          Hủy đăng ký
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4 pt-1">
        <div>
          <label htmlFor="newsletter-email" className="block text-xs font-medium text-neutral-700">
            Email của bạn
          </label>
          <div className="mt-1.5 flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Mail
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400"
                aria-hidden="true"
              />
              <input
                id="newsletter-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tenban@gmail.com"
                className="min-h-[44px] w-full rounded-lg border border-neutral-300 pr-3 pl-9 text-sm focus:border-neutral-900 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={state === "submitting"}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
            >
              {state === "submitting"
                ? "Đang xử lý…"
                : mode === "subscribe"
                  ? "Đăng ký nhận bản tin"
                  : "Xác nhận hủy đăng ký"}
            </button>
          </div>
        </div>

        {mode === "subscribe" ? (
          <div className="space-y-2">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-neutral-700">
              <input
                type="checkbox"
                checked={optIn}
                onChange={(e) => setOptIn(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-300 accent-neutral-900"
              />
              <span>
                Tôi đồng ý nhận email khuyến mãi (nhãn tiêu đề <strong>[QC]</strong>, tần suất tối
                đa <strong>2 email/tuần</strong>) từ KOMA STUDIO và đã đọc{" "}
                <button
                  type="button"
                  onClick={() => setShowPolicy((prev) => !prev)}
                  className="font-medium text-neutral-950 underline underline-offset-2 hover:text-neutral-700"
                >
                  điều khoản tiếp thị &amp; bảo vệ dữ liệu cá nhân (Luật 91/2025 &amp; NĐ 91/2020)
                </button>
                . Có thể hủy đăng ký 1 chạm bất cứ lúc nào.
              </span>
            </label>

            {showPolicy ? (
              <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-xs leading-relaxed text-neutral-700">
                <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-neutral-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <span>
                    Công bố tiếp thị &amp; bảo vệ dữ liệu cá nhân (Luật 91/2025/QH15 &amp; NĐ 91/2020/NĐ-CP)
                  </span>
                </div>
                <ul className="list-disc space-y-1 pl-4">
                  <li>
                    <strong>Nội dung &amp; mục đích:</strong> Thông báo bộ sưu tập mới, Flash Sale và
                    mã ưu đãi thành viên của KOMA STUDIO. Không chia sẻ dữ liệu cho bên thứ ba.
                  </li>
                  <li>
                    <strong>Phương thức &amp; hình thức:</strong> Gửi qua thư điện tử (Email) có gắn
                    nhãn <strong>[QC]</strong> ở đầu tiêu đề, kèm đầy đủ tên, email, điện thoại và
                    địa chỉ trụ sở KOMA STUDIO ở chân thư theo Điều 18–19 NĐ 91/2020/NĐ-CP.
                  </li>
                  <li>
                    <strong>Tần suất gửi:</strong> Tối đa <strong>2 email/tuần</strong> (luôn đảm
                    bảo không quá 3 email quảng cáo trong 24 giờ). Nhật ký đồng ý được lưu tối thiểu
                    1 năm theo quy định.
                  </li>
                  <li>
                    <strong>Dữ liệu thu thập:</strong> Chỉ lưu địa chỉ email bạn cung cấp và mã băm
                    ẩn danh IP để chống đăng ký tự động.
                  </li>
                  <li>
                    <strong>Quyền hủy đăng ký 1 chạm:</strong> Rút lại sự đồng ý bất cứ lúc nào tại
                    mục <em>Hủy đăng ký</em> ở phía trên hoặc nút hủy cuối mỗi email (hệ thống chỉ
                    gửi duy nhất 1 email xác nhận hủy không kèm nội dung quảng cáo).
                  </li>
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-neutral-600">
            Nhập địa chỉ email đã đăng ký để ngừng nhận email khuyến mãi từ KOMA STUDIO. Yêu cầu có
            hiệu lực ngay lập tức.
          </p>
        )}

        {message ? (
          <div
            role="status"
            className={
              state === "done"
                ? "flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
                : "rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            }
          >
            {state === "done" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : null}
            <span>{message}</span>
          </div>
        ) : null}
      </form>
    </div>
  );
}
