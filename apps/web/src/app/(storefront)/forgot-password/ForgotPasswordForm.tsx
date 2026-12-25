"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { CheckCircle2, Mail } from "lucide-react";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const cleaned = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleaned)) {
      setError("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/backend/api/v1/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleaned }),
      });
      const payload = (await res.json().catch(() => null)) as { message?: string } | null;
      if (res.status === 429) {
        setError("Bạn đã gửi yêu cầu quá nhiều lần. Vui lòng thử lại sau vài phút.");
        return;
      }
      if (!res.ok) {
        setError(payload?.message ?? "Không thể gửi yêu cầu lúc này. Vui lòng thử lại sau.");
        return;
      }
      setSentMessage(
        payload?.message ??
          "Nếu email tồn tại trong hệ thống, chúng tôi đã gửi liên kết đặt lại mật khẩu (hiệu lực 15 phút).",
      );
    } catch {
      setError("Không thể kết nối máy chủ. Vui lòng thử lại sau.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight">Quên mật khẩu</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Nhập email đã đăng ký tài khoản KOMA STUDIO. Chúng tôi sẽ gửi liên kết đặt lại mật khẩu dùng
        một lần (hiệu lực 15 phút).
      </p>

      {sentMessage ? (
        <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <div>
              <p className="font-medium">Đã tiếp nhận yêu cầu</p>
              <p className="mt-1 text-xs leading-relaxed text-emerald-800">{sentMessage}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-4 text-xs font-medium text-white hover:bg-neutral-700"
            >
              Quay lại đăng nhập
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block text-xs font-medium text-neutral-700">
            Email đăng ký
            <div className="relative mt-1">
              <Mail
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400"
                aria-hidden="true"
              />
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@example.com"
                className="min-h-[44px] w-full rounded-lg border border-neutral-300 pr-3 pl-9 text-sm focus:border-neutral-900 focus:outline-none"
              />
            </div>
          </label>

          {error ? (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[44px] w-full items-center justify-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {submitting ? "Đang gửi yêu cầu…" : "Gửi liên kết đặt lại mật khẩu"}
          </button>
        </form>
      )}

      <p className="mt-6 border-t border-neutral-200 pt-4 text-center text-xs text-neutral-600">
        Nhớ mật khẩu rồi?{" "}
        <Link href="/login" className="font-semibold text-neutral-900 underline">
          Đăng nhập
        </Link>
      </p>
    </div>
  );
}
