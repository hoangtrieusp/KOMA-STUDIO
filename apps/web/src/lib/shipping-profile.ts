import { VN_PROVINCES } from "@/lib/vietnam-address";

export interface SavedShippingProfile {
  receiverName: string;
  phone: string;
  province: string;
  ward: string;
  streetAddress: string;
  note: string;
}

const STORAGE_PREFIX = "koma_shipping_profile_";
const PHONE_EXTRACT_RE = /(?:SĐT\s*:\s*)?((?:0|\+84)(?:3|5|7|8|9)\d{8})\b/i;

const PROVINCE_ALIASES: Array<[RegExp, string]> = [
  [/tp\.?\s*hồ chí minh|hồ chí minh|tp\.?\s*hcm|hcm|sài gòn/i, "TP. Hồ Chí Minh"],
  [/tp\.?\s*hà nội|hà nội|hn\b/i, "TP. Hà Nội"],
  [/tp\.?\s*đà nẵng|đà nẵng/i, "TP. Đà Nẵng"],
  [/tp\.?\s*hải phòng|hải phòng/i, "TP. Hải Phòng"],
  [/tp\.?\s*cần thơ|cần thơ/i, "TP. Cần Thơ"],
  [/tp\.?\s*huế|thừa thiên huế|huế/i, "TP. Huế"],
];

function matchProvince(segment: string): string | null {
  const trimmed = segment.trim();
  if (!trimmed) return null;
  const exact = VN_PROVINCES.find((p) => p.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;
  for (const [pattern, canonical] of PROVINCE_ALIASES) {
    if (pattern.test(trimmed)) return canonical;
  }
  const partial = VN_PROVINCES.find((p) =>
    trimmed.toLowerCase().includes(p.replace(/^TP\.\s*/i, "").toLowerCase()),
  );
  return partial ?? null;
}

export function parseBackendShippingAddress(raw: string | null | undefined): Partial<SavedShippingProfile> {
  if (!raw || !raw.trim()) return {};
  const result: Partial<SavedShippingProfile> = {};

  const phoneMatch = raw.match(PHONE_EXTRACT_RE);
  if (phoneMatch?.[1]) {
    result.phone = phoneMatch[1].trim();
  }

  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  const addressParts: string[] = [];
  let seenPhone = false;

  for (const part of parts) {
    if (PHONE_EXTRACT_RE.test(part)) {
      seenPhone = true;
      continue;
    }
    if (seenPhone) {
      result.note = result.note ? `${result.note}, ${part}` : part;
      continue;
    }
    const matchedProvince = matchProvince(part);
    if (matchedProvince && !result.province) {
      result.province = matchedProvince;
      continue;
    }
    addressParts.push(part);
  }

  if (addressParts.length >= 2) {
    result.streetAddress = addressParts[0];
    result.ward = addressParts.slice(1).join(", ");
  } else if (addressParts.length === 1) {
    result.streetAddress = addressParts[0];
  }

  return result;
}

export function readSavedShippingProfile(userId: string | null | undefined): SavedShippingProfile | null {
  if (!userId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedShippingProfile>;
    if (typeof parsed !== "object" || parsed === null) return null;
    return {
      receiverName: typeof parsed.receiverName === "string" ? parsed.receiverName : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      province:
        typeof parsed.province === "string" && parsed.province ? parsed.province : "TP. Hồ Chí Minh",
      ward: typeof parsed.ward === "string" ? parsed.ward : "",
      streetAddress: typeof parsed.streetAddress === "string" ? parsed.streetAddress : "",
      note: typeof parsed.note === "string" ? parsed.note : "",
    };
  } catch {
    return null;
  }
}

export function writeSavedShippingProfile(
  userId: string | null | undefined,
  profile: SavedShippingProfile,
): void {
  if (!userId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}
