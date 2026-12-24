"use client";

/**
 * Client-side cart store (localStorage) shared by /products/[slug], /cart and /checkout.
 * Prices are integer VND (`number`), never floats.
 */

export interface CartLine {
  variant_id: string;
  product_id: string;
  slug: string;
  name: string;
  variant_label: string;
  price_vnd: number;
  qty: number;
  image_src?: string;
}

const CART_KEY = "koma_cart_v1";
const CART_EVENT = "koma-cart-updated";
const EMPTY_CART: CartLine[] = [];

// Cached snapshot so useSyncExternalStore receives a stable reference per change.
let cachedRaw: string | null = null;
let cachedLines: CartLine[] = EMPTY_CART;

function parseCart(raw: string | null): CartLine[] {
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as CartLine[]) : EMPTY_CART;
  } catch {
    return EMPTY_CART;
  }
}

export function readCart(): CartLine[] {
  if (typeof window === "undefined") return EMPTY_CART;
  const raw = window.localStorage.getItem(CART_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedLines = parseCart(raw);
  }
  return cachedLines;
}

export function getServerCartSnapshot(): CartLine[] {
  return EMPTY_CART;
}

function writeCart(lines: CartLine[]): void {
  window.localStorage.setItem(CART_KEY, JSON.stringify(lines));
  window.dispatchEvent(new Event(CART_EVENT));
}

export function addToCart(line: Omit<CartLine, "qty">, qty = 1): CartLine[] {
  const lines = readCart();
  const existing = lines.find((l) => l.variant_id === line.variant_id);
  const next = existing
    ? lines.map((l) => (l.variant_id === line.variant_id ? { ...l, qty: l.qty + qty } : l))
    : [...lines, { ...line, qty }];
  writeCart(next);
  return next;
}

export function updateCartQty(variantId: string, qty: number): CartLine[] {
  const next = readCart()
    .map((l) => (l.variant_id === variantId ? { ...l, qty: Math.max(0, Math.trunc(qty)) } : l))
    .filter((l) => l.qty > 0);
  writeCart(next);
  return next;
}

export function clearCart(): void {
  writeCart([]);
}

export function cartSubtotal(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + l.price_vnd * l.qty, 0);
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + l.qty, 0);
}

/** Store subscription for `useSyncExternalStore` (fires on local writes and cross-tab changes). */
export function subscribeToCart(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(CART_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CART_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
