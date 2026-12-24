"use client";

import { type FormEvent, useState } from "react";
import { Mail } from "lucide-react";

type SubmitState = "idle" | "submitting" | "done" | "error";

/**
 * PDPL-compliant newsletter opt-in: the marketing checkbox is NEVER pre-checked
 * (Law 91/2025). Subscription is a two-step double opt-in confirmed by email.
 */
export function NewsletterSignup() {
  const [email, setEmail] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [state, setState] = useState<SubmitState>("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (!email.trim() || !optIn) {
      setState("error");
      setMessage("Vui lòng nhập email và đồng ý nhận bản tin để đăng ký.");
      return;
    }

    setState("submitting");
    try {
      const res = await fetch("/api/backend/api/v1/reviews-cms/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), marketing_opt_in: true }),
      });
      if (!res.ok) {
        setState("error");
        setMessage(
          res.status === 409
            ? "Email này đã đăng ký trước đó."
            : "Không thể đăng ký lúc này, vui lòng thử lại sau.",
        );
        return;
      }
      setState("done");
      setMessage("Đã gửi email xác nhận. Vui lòng kiểm tra hộp thư để hoàn tất đăng ký.");
      setEmail("");
      setOptIn(false);
    } catch {
      setState("error");
      setMessage("Không thể kết nối máy chủ.");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-lg border border-neutral-200 bg-white p-6">
      <div>
        <label htmlFor="newsletter-email" className="block text-xs font-medium text-neutral-700">
          Email của bạn
        </label>
        <div className="relative mt-1">
          <Mail
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400"
            aria-hidden="true"
          />
          <input
            id="newsletter-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ban@example.com"
            className="min-h-[44px] w-full rounded-lg border border-neutral-300 pr-3 pl-9 text-sm focus:border-neutral-900 focus:outline-none"
          />
        </div>
      </div>

      <label className="flex items-start gap-2 text-xs text-neutral-700">
        <input
          type="checkbox"
          checked={optIn}
          onChange={(e) => setOptIn(e.target.checked)}
          className="mt-0.5 h-4 w-4"
        />
        <span>
          Tôi đồng ý nhận email khuyến mãi từ KOMA STUDIO và đã đọc chính sách dữ liệu cá nhân
          (Luật 91/2025). Có thể huỷ đăng ký bất cứ lúc nào.
        </span>
      </label>

      <button
        type="submit"
        disabled={state === "submitting"}
        className="min-h-[44px] rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
      >
        {state === "submitting" ? "Đang gửi…" : "Đăng ký nhận bản tin"}
      </button>

      {message ? (
        <p
          role="status"
          className={
            state === "done"
              ? "rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
              : "rounded-md bg-red-50 px-3 py-2 text-xs text-red-800"
          }
        >
          {message}
        </p>
      ) : null}
    </form>
  );
}
