import type { AppliedVoucher } from "@/components/storefront/VoucherBox";

const KEY = "koma_pending_voucher_v1";

export function readStoredVoucher(): AppliedVoucher | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppliedVoucher>;
    if (typeof parsed.code === "string" && typeof parsed.discount_vnd === "number") {
      return {
        code: parsed.code,
        discount_vnd: parsed.discount_vnd,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredVoucher(voucher: AppliedVoucher | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!voucher) {
      window.sessionStorage.removeItem(KEY);
    } else {
      window.sessionStorage.setItem(KEY, JSON.stringify(voucher));
    }
  } catch {
    // Ignore storage quota errors.
  }
}
