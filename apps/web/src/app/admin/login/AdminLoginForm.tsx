"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { getSafeNextPath } from "@/lib/safe-redirect";

interface AdminLoginFormProps {
  nextPath: string;
}

export function AdminLoginForm({ nextPath }: AdminLoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorTone, setErrorTone] = useState<"auth" | "network">("auth");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorTone("auth");
      setErrorMessage("Vui lòng nhập đầy đủ email và mật khẩu.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        code?: string;
      } | null;

      if (!response.ok) {
        if (response.status >= 500 || payload?.code === "SERVICE_UNAVAILABLE") {
          setErrorTone("network");
          setErrorMessage(
            payload?.message ||
              "Máy chủ xác thực đang khởi động lại, vui lòng thử lại sau ít giây.",
          );
        } else {
          setErrorTone("auth");
          setErrorMessage(payload?.message || "Email hoặc mật khẩu không chính xác.");
        }
        return;
      }

      const safeTarget = getSafeNextPath(nextPath, "/admin/analytics", {
        requiredPrefix: "/admin",
        disallowedPrefixes: ["/admin/login"],
      });
      window.location.href = safeTarget;
    } catch {
      setErrorTone("network");
      setErrorMessage("Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="admin-email" className="block text-xs font-medium text-neutral-700 mb-1.5">
          Email quản trị
        </label>
        <input
          id="admin-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={submitting}
          placeholder="admin@komastudio.vn"
          className="w-full min-h-[44px] rounded-md border border-neutral-300 bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 disabled:opacity-60"
        />
      </div>

      <div>
        <label
          htmlFor="admin-password"
          className="block text-xs font-medium text-neutral-700 mb-1.5"
        >
          Mật khẩu
        </label>
        <div className="relative">
          <input
            id="admin-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            placeholder="••••••••"
            className="w-full min-h-[44px] rounded-md border border-neutral-300 bg-white pl-3 pr-11 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 disabled:opacity-60"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-neutral-500 hover:text-neutral-800"
          >
            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className={
            errorTone === "network"
              ? "rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
              : "rounded-md border border-red-300 bg-red-50 px-3 py-2.5 text-xs text-red-800"
          }
        >
          {errorMessage}
        </div>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[44px] rounded-md bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-900 focus:ring-offset-2 disabled:opacity-60"
      >
        {submitting ? "Đang đăng nhập..." : "Đăng nhập quản trị"}
      </button>

      <div className="pt-1 text-center">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Về trang cửa hàng
        </Link>
      </div>
    </form>
  );
}
