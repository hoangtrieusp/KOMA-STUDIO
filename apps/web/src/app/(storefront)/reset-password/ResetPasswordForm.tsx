"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { CheckCircle2, Eye, EyeOff, ShieldAlert } from "lucide-react";

const SPECIAL_CHAR_RE = /[!@#$%^&*()_+\-=[\]{};':",./<>?\\|`~]/;

export function ResetPasswordForm() {
  const params = useSearchParams();
  const token = (params.get("token") || "").trim();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const hasMinLen = newPassword.length >= 8;
  const hasUppercase = /[A-Z]/.test(newPassword);
  const hasSpecialChar = SPECIAL_CHAR_RE.test(newPassword);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!token) {
      setError("Liên kết đặt lại mật khẩu thiếu mã xác thực. Vui lòng yêu cầu liên kết mới.");
      return;
    }
    if (!hasMinLen || !hasUppercase || !hasSpecialChar) {
      setError("Mật khẩu mới cần tối thiểu 8 ký tự, có chữ viết hoa (A-Z) và ký tự đặc biệt.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/backend/api/v1/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      const payload = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        setError(
          payload?.message ?? "Liên kết đặt lại mật khẩu không hợp lệ, đã sử dụng hoặc đã hết hạn.",
        );
        return;
      }
      setDone(true);
    } catch {
      setError("Không thể kết nối máy chủ. Vui lòng thử lại sau.");
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="mx-auto w-full max-w-md rounded-2xl border border-emerald-200 bg-emerald-50/70 p-8 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold text-emerald-950">Đặt lại mật khẩu thành công</h1>
        <p className="mt-2 text-sm text-emerald-900">
          Mật khẩu mới đã được áp dụng và toàn bộ phiên đăng nhập cũ đã được thu hồi để bảo vệ tài
          khoản của bạn.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Đăng nhập ngay
        </Link>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="mx-auto w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50/70 p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-700" aria-hidden="true" />
        <h1 className="mt-4 text-lg font-semibold text-amber-950">Liên kết không hợp lệ</h1>
        <p className="mt-2 text-sm text-amber-900">
          Liên kết đặt lại mật khẩu thiếu mã xác thực hoặc đã hết hạn. Vui lòng gửi yêu cầu mới.
        </p>
        <Link
          href="/forgot-password"
          className="mt-5 inline-flex min-h-[44px] items-center rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700"
        >
          Yêu cầu liên kết mới
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight">Thiết lập mật khẩu mới</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Nhập mật khẩu mới cho tài khoản KOMA STUDIO của bạn.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <label className="block text-xs font-medium text-neutral-700">
          Mật khẩu mới
          <div className="relative mt-1">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="VD: Koma@2026"
              className="min-h-[44px] w-full rounded-lg border border-neutral-300 pr-11 pl-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
            <span
              className={`rounded-full border px-2 py-0.5 ${
                hasMinLen
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-neutral-200 bg-neutral-50 text-neutral-500"
              }`}
            >
              {hasMinLen ? "✓ " : ""}Tối thiểu 8 ký tự
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 ${
                hasUppercase
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-neutral-200 bg-neutral-50 text-neutral-500"
              }`}
            >
              {hasUppercase ? "✓ " : ""}Chữ viết hoa (A-Z)
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 ${
                hasSpecialChar
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-neutral-200 bg-neutral-50 text-neutral-500"
              }`}
            >
              {hasSpecialChar ? "✓ " : ""}Ký tự đặc biệt
            </span>
          </div>
        </label>

        <label className="block text-xs font-medium text-neutral-700">
          Xác nhận mật khẩu mới
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="••••••••"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
          />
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
          {submitting ? "Đang cập nhật…" : "Xác nhận đặt lại mật khẩu"}
        </button>
      </form>
    </div>
  );
}
