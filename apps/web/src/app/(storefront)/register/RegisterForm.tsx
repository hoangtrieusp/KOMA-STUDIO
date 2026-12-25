"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { notifyAuthChanged } from "@/lib/auth-session";
import { readCart } from "@/lib/cart";

const SPECIAL_CHAR_RE = /[!@#$%^&*()_+\-=[\]{};':",./<>?\\|`~]/;

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/account";
  return raw;
}

export function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get("next"));

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [consentPrivacy, setConsentPrivacy] = useState(false);
  const [consentMarketing, setConsentMarketing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasMinLen = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasSpecialChar = SPECIAL_CHAR_RE.test(password);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!fullName.trim() || !email.trim() || !password) {
      setError("Vui lòng nhập đầy đủ họ tên, email và mật khẩu.");
      return;
    }
    if (!hasMinLen) {
      setError("Mật khẩu phải có ít nhất 8 ký tự.");
      return;
    }
    if (!hasUppercase) {
      setError("Mật khẩu phải chứa ít nhất một chữ cái viết hoa (A-Z).");
      return;
    }
    if (!hasSpecialChar) {
      setError("Mật khẩu phải chứa ít nhất một ký tự đặc biệt (VD: @, #, !, $).");
      return;
    }
    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (!consentPrivacy) {
      setError("Vui lòng đồng ý xử lý dữ liệu cá nhân theo Luật 91/2025 để tạo tài khoản.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim(),
          password,
          consent_privacy: consentPrivacy,
          consent_marketing: consentMarketing,
        }),
      });

      const payload = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        setError(payload?.message ?? "Không thể tạo tài khoản lúc này.");
        return;
      }

      const localLines = readCart();
      if (localLines.length > 0) {
        await fetch("/api/backend/api/v1/orders/cart/items", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            items: localLines.map((l) => ({ variant_id: l.variant_id, qty: l.qty })),
          }),
        }).catch(() => undefined);
      }

      notifyAuthChanged();
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Không thể kết nối máy chủ. Vui lòng thử lại sau.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight">Tạo tài khoản mới</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Đăng ký thành viên KOMA STUDIO để lưu giỏ hàng, theo dõi đơn và nhận hoá đơn điện tử.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <label className="block text-xs font-medium text-neutral-700">
          Họ và tên
          <input
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            placeholder="Nguyễn Văn An"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
          />
        </label>

        <label className="block text-xs font-medium text-neutral-700">
          Email
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="ban@example.com"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
          />
        </label>

        <label className="block text-xs font-medium text-neutral-700">
          Mật khẩu (tối thiểu 8 ký tự, gồm chữ hoa và ký tự đặc biệt)
          <div className="relative mt-1">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="VD: Koma@2026"
              className="min-h-[44px] w-full rounded-lg border border-neutral-300 pr-11 pl-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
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
              {hasUppercase ? "✓ " : ""}Có chữ viết hoa (A-Z)
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 ${
                hasSpecialChar
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-neutral-200 bg-neutral-50 text-neutral-500"
              }`}
            >
              {hasSpecialChar ? "✓ " : ""}Có ký tự đặc biệt (@, #, !...)
            </span>
          </div>
        </label>

        <label className="block text-xs font-medium text-neutral-700">
          Xác nhận mật khẩu
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            placeholder="••••••••"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-neutral-300 px-3 text-sm focus:border-neutral-900 focus:outline-none"
          />
        </label>

        <div className="space-y-2.5 rounded-lg border border-neutral-200 bg-neutral-50/70 p-3.5">
          <label className="flex items-start gap-2.5 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={consentPrivacy}
              onChange={(e) => setConsentPrivacy(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              Tôi đồng ý để KOMA STUDIO xử lý dữ liệu cá nhân theo{" "}
              <Link href="/privacy" className="font-medium text-neutral-900 underline">
                Chính sách Bảo vệ dữ liệu cá nhân
              </Link>{" "}
              (Luật 91/2025/QH15) và{" "}
              <Link href="/terms" className="font-medium text-neutral-900 underline">
                Điều khoản sử dụng
              </Link>
              . <span className="text-red-600">*</span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={consentMarketing}
              onChange={(e) => setConsentMarketing(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>Tôi muốn nhận bản tin khuyến mãi và bộ sưu tập mới (tuỳ chọn).</span>
          </label>
        </div>

        {error ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="flex min-h-[44px] w-full items-center justify-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-50"
        >
          {submitting ? "Đang tạo tài khoản…" : "Đăng ký"}
        </button>
      </form>

      <p className="mt-6 border-t border-neutral-200 pt-4 text-center text-xs text-neutral-600">
        Đã có tài khoản?{" "}
        <Link
          href={nextPath !== "/account" ? `/login?next=${encodeURIComponent(nextPath)}` : "/login"}
          className="font-semibold text-neutral-900 underline"
        >
          Đăng nhập
        </Link>
      </p>
    </div>
  );
}
