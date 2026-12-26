import { syncAdPixelConsent } from "@/lib/ad-pixels";

export const CONSENT_STORAGE_KEY = "koma_cookie_consent_v1";
export const CONSENT_EVENT = "koma-cookie-consent-change";

export interface ConsentPrefs {
  essential: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
}

export function readStoredConsent(): ConsentPrefs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConsentPrefs>;
    if (typeof parsed.analytics !== "boolean") return null;
    return {
      essential: true,
      analytics: parsed.analytics,
      marketing: typeof parsed.marketing === "boolean" ? parsed.marketing : parsed.analytics,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function hasStoredConsent(): boolean {
  return readStoredConsent() !== null;
}

/**
 * Persists user cookie preferences and pushes Google Consent Mode v2 signals.
 * Note: Under Google's June 2026 Consent Mode split, ad_storage is the sole
 * gate for GA4-to-Google-Ads data flow, while analytics_storage governs GA4.
 */
export function applyConsent(prefs: { analytics: boolean; marketing: boolean }): ConsentPrefs {
  const payload: ConsentPrefs = {
    essential: true,
    analytics: Boolean(prefs.analytics),
    marketing: Boolean(prefs.marketing),
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota / private-mode errors
    }

    const adSignal = payload.marketing ? "granted" : "denied";
    const analyticsSignal = payload.analytics ? "granted" : "denied";

    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        ad_storage: adSignal,
        analytics_storage: analyticsSignal,
        ad_user_data: adSignal,
        ad_personalization: adSignal,
      });
    } else {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "koma_consent_update",
        ad_storage: adSignal,
        analytics_storage: analyticsSignal,
        ad_user_data: adSignal,
        ad_personalization: adSignal,
      });
    }

    syncAdPixelConsent(payload.marketing);
    window.dispatchEvent(new Event(CONSENT_EVENT));
  }

  return payload;
}
