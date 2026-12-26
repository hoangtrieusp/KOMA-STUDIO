"use client";

import { useState } from "react";
import {
  Handshake,
  Megaphone,
  MessageSquareHeart,
  SearchCheck,
  Target,
  Ticket,
} from "lucide-react";
import { VoucherForm } from "./VoucherForm";
import { AffiliateForm } from "./AffiliateForm";
import { PostPurchaseLogPanel } from "./PostPurchaseLogPanel";
import { SmartGoalsBoard } from "./_components/SmartGoalsBoard";
import { SemArchitecturePanel } from "./_components/SemArchitecturePanel";
import { SeoOrganicPanel } from "./_components/SeoOrganicPanel";

type MarketingTab = "vouchers" | "affiliates" | "care" | "smart" | "sem" | "seo";

export function MarketingWorkspace() {
  const [tab, setTab] = useState<MarketingTab>("smart");

  const tabs: Array<{ id: MarketingTab; label: string; icon: typeof Ticket }> = [
    { id: "smart", label: "Mục tiêu SMART", icon: Target },
    { id: "sem", label: "SEM (Search Ads 5.3)", icon: Megaphone },
    { id: "seo", label: "SEO (Organic & GEO)", icon: SearchCheck },
    { id: "vouchers", label: "Mã giảm giá", icon: Ticket },
    { id: "affiliates", label: "Đối tác tiếp thị", icon: Handshake },
    { id: "care", label: "Chăm sóc sau mua", icon: MessageSquareHeart },
  ];

  return (
    <div className="space-y-5">
      <div className="inline-flex flex-wrap rounded-xl border border-stone-200 bg-white p-1">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-pressed={active}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors ${
                active ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "smart" ? (
        <SmartGoalsBoard />
      ) : tab === "sem" ? (
        <SemArchitecturePanel />
      ) : tab === "seo" ? (
        <SeoOrganicPanel />
      ) : tab === "vouchers" ? (
        <VoucherForm />
      ) : tab === "affiliates" ? (
        <AffiliateForm />
      ) : (
        <PostPurchaseLogPanel />
      )}
    </div>
  );
}
