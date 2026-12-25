"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { notifyAuthChanged } from "@/lib/auth-session";
import { readCart } from "@/lib/cart";

const EMAIL_FORMAT_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/account";
  return raw;
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      setError("Vui lòng nhập đầy đủ email và mật khẩu.");
      return;
    }
    if (!EMAIL_FORMAT_RE.test(normalizedEmail)) {
      setError("Email chưa đúng định dạng (ví dụ: ten@domain.vn).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: normalizedEmail, password }),
      });

      const payload = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        setError(payload?.message ?? "Email hoặc mật khẩu không chính xác.");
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
      <h1 className="text-xl font-semibold tracking-tight">Đăng nhập tài khoản</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Theo dõi đơn hàng, tải hóa đơn và nhận ưu đãi thành viên KOMA STUDIO.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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

        <div className="block text-xs font-medium text-neutral-700">
          <div className="flex items-center justify-between">
            <label htmlFor="login-password">Mật khẩu</label>
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-neutral-600 underline hover:text-neutral-900"
            >
              Quên mật khẩu?
            </Link>
          </div>
          <div className="relative mt-1">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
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
          {submitting ? "Đang đăng nhập…" : "Đăng nhập"}
        </button>
      </form>

      <div className="mt-6 space-y-2 border-t border-neutral-200 pt-4 text-center text-xs text-neutral-600">
        <p>
          Chưa có tài khoản?{" "}
          <Link
            href={nextPath !== "/account" ? `/register?next=${encodeURIComponent(nextPath)}` : "/register"}
            className="font-semibold text-neutral-900 underline"
          >
            Đăng ký ngay
          </Link>
        </p>
        <p className="text-[11px] text-neutral-400">
          Nhân viên cửa hàng / Quản trị viên?{" "}
          <Link href="/admin/login" className="underline hover:text-neutral-700">
            Đăng nhập cổng quản trị
          </Link>
        </p>
      </div>
    </div>
  );
}
