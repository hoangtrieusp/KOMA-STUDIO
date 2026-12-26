/**
 * Vietnam VAT rate transition helper (ready for 01/01/2027 standard 10% rate).
 * Note: Authoritative order totals and tax calculations remain server-side in integer VND.
 */

export const VAT_TRANSITION_DATE_ISO = "2027-01-01T00:00:00+07:00";
export const REDUCED_VAT_RATE_PCT = 8;
export const STANDARD_VAT_RATE_PCT = 10;

export function getEffectiveVatRatePct(at: Date = new Date()): number {
  const cutoff = Date.parse(VAT_TRANSITION_DATE_ISO);
  return at.getTime() >= cutoff ? STANDARD_VAT_RATE_PCT : REDUCED_VAT_RATE_PCT;
}
