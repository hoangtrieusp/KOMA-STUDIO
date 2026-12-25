"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

const ALLOWED_POS_ROLES = new Set([
  "SUPER_ADMIN",
  "ADMIN",
  "STORE_MANAGER",
  "POS_STAFF",
  "STAFF",
]);

interface AuthPayload {
  role?: string;
  user?: { role?: string };
}

export function PosAuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/me", {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = (await res.json().catch(() => null)) as AuthPayload | null;
        const role = (data?.user?.role ?? data?.role ?? "").toUpperCase();
        return ALLOWED_POS_ROLES.has(role) ? role : null;
      })
      .then((role) => {
        if (!role) {
          router.replace("/admin/login?next=/pos");
          return;
        }
        setAuthorized(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          router.replace("/admin/login?next=/pos");
        }
      });

    return () => controller.abort();
  }, [router]);

  if (!authorized) {
    return (
      <div
        role="status"
        className="flex min-h-[50vh] items-center justify-center text-sm text-neutral-500"
      >
        Đang xác thực phiên thu ngân…
      </div>
    );
  }

  return <>{children}</>;
}
