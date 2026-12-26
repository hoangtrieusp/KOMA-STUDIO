const STORE_NAME_BY_CODE: Record<string, string> = {
  "HCM-Q1": "Chi nhánh Quận 1",
  "HCM-TD": "Chi nhánh Thủ Đức",
  "HN-CG": "Chi nhánh Cầu Giấy",
  "HUB-HCM": "Kho tổng Thủ Đức",
  "HCM-Q1-QUARANTINE": "Kho cách ly lỗi Quận 1",
  "HCM-TD-QUARANTINE": "Kho cách ly lỗi Thủ Đức",
};

export function formatStoreName(code: string, rawName: string): string {
  const mapped = STORE_NAME_BY_CODE[code.trim().toUpperCase()];
  if (mapped) return mapped;
  return rawName
    .replace(/\s*\(Hub\)\s*/gi, "")
    .replace(/\s*\(BOPIS\)\s*/gi, "")
    .trim();
}

export function formatOpeningHours(rawHours: string | null | undefined): string | null {
  if (!rawHours) return null;
  return rawHours
    .replace(/\(\s*Hỗ trợ BOPIS\s*\)/gi, "(Nhận hàng tại cửa hàng)")
    .replace(/\(\s*BOPIS\s*\)/gi, "(Nhận hàng tại cửa hàng)")
    .replace(/\(\s*Kho tổng\s*\)/gi, "(Trung tâm phân phối)")
    .replace(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/g, "$1–$2")
    .trim();
}

export function buildGoogleMapsDirectionsUrl(
  destLat: number,
  destLng: number,
  origin?: { lat: number; lng: number } | null,
): string {
  const params = new URLSearchParams({
    api: "1",
    destination: `${destLat},${destLng}`,
  });
  if (origin) {
    params.set("origin", `${origin.lat},${origin.lng}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
