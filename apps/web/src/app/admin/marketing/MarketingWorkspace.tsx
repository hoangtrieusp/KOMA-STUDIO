"use client";

import { useState } from "react";
import { Handshake, MessageSquareHeart, Ticket } from "lucide-react";
import { VoucherForm } from "./VoucherForm";
import { AffiliateForm } from "./AffiliateForm";
import { PostPurchaseLogPanel } from "./PostPurchaseLogPanel";

type MarketingTab = "vouchers" | "affiliates" | "care";

export function MarketingWorkspace() {
  const [tab, setTab] = useState<MarketingTab>("vouchers");

  return (
    <div className="space-y-5">
      <div className="inline-flex flex-wrap rounded-xl border border-stone-200 bg-white p-1">
        <button
          type="button"
          onClick={() => setTab("vouchers")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors ${
            tab === "vouchers" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
          }`}
        >
          <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
          Mã giảm giá
        </button>
        <button
          type="button"
          onClick={() => setTab("affiliates")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors ${
            tab === "affiliates" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
          }`}
        >
          <Handshake className="h-3.5 w-3.5" aria-hidden="true" />
          Đối tác tiếp thị
        </button>
        <button
          type="button"
          onClick={() => setTab("care")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors ${
            tab === "care" ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
          }`}
        >
          <MessageSquareHeart className="h-3.5 w-3.5" aria-hidden="true" />
          Chăm sóc sau mua
        </button>
      </div>

      {tab === "vouchers" ? (
        <VoucherForm />
      ) : tab === "affiliates" ? (
        <AffiliateForm />
      ) : (
        <PostPurchaseLogPanel />
      )}
    </div>
  );
}
