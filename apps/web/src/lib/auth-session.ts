"use client";

import { useEffect, useState } from "react";

export interface AuthSessionUser {
  user_id?: string;
  email?: string;
  full_name?: string;
  role?: string;
}

export interface AuthSessionState {
  checked: boolean;
  user: AuthSessionUser | null;
}

const AUTH_EVENT = "koma-auth-changed";
const AUTH_CHANNEL_NAME = "koma-auth-sync";
const REFRESH_LOCK_NAME = "koma-auth-refresh";
const LAST_REFRESH_STORAGE_KEY = "koma_auth_last_refresh_ts";
const REFRESH_COOLDOWN_MS = 5_000;
const REFRESH_TIMEOUT_MS = 12_000;

interface AuthSyncMessage {
  type: "changed" | "refreshed";
  ts: number;
}

let cachedState: AuthSessionState = { checked: false, user: null };
let inflight: Promise<AuthSessionState> | null = null;
let inflightRefresh: Promise<boolean> | null = null;
let lastRefreshTs = 0;
let syncChannel: BroadcastChannel | null = null;
let syncInitialized = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

function readSharedRefreshTs(): number {
  let ts = lastRefreshTs;
  if (typeof window !== "undefined") {
    try {
      const stored = Number(window.localStorage.getItem(LAST_REFRESH_STORAGE_KEY) || "0");
      if (Number.isFinite(stored) && stored > ts) {
        ts = stored;
      }
    } catch {
      // Ignore storage access errors (private browsing / sandboxed iframes).
    }
  }
  return ts;
}

function recordSharedRefreshTs(ts: number): void {
  lastRefreshTs = Math.max(lastRefreshTs, ts);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LAST_REFRESH_STORAGE_KEY, String(lastRefreshTs));
    } catch {
      // Ignore storage quota / access errors.
    }
  }
}

function postAuthSync(message: AuthSyncMessage): void {
  if (typeof window === "undefined") return;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      if (!syncChannel) {
        syncChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      }
      syncChannel.postMessage(message);
    } catch {
      // Fallback to storage event below.
    }
  }
  if (message.type === "refreshed") {
    recordSharedRefreshTs(message.ts);
  }
}

function ensureCrossTabSync(): void {
  if (syncInitialized || typeof window === "undefined") return;
  syncInitialized = true;

  if (typeof BroadcastChannel !== "undefined") {
    try {
      if (!syncChannel) {
        syncChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      }
      syncChannel.onmessage = (event: MessageEvent<AuthSyncMessage>) => {
        const msg = event.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "refreshed" && typeof msg.ts === "number") {
          lastRefreshTs = Math.max(lastRefreshTs, msg.ts);
          cachedState = { checked: false, user: null };
          inflight = null;
          void fetchSession(true);
        } else if (msg.type === "changed") {
          cachedState = { checked: false, user: null };
          inflight = null;
          void fetchSession(true);
        }
      };
    } catch {
      // BroadcastChannel unavailable; storage listener handles cross-tab sync.
    }
  }

  window.addEventListener("storage", (event: StorageEvent) => {
    if (event.key === LAST_REFRESH_STORAGE_KEY && event.newValue) {
      const parsed = Number(event.newValue);
      if (Number.isFinite(parsed)) {
        lastRefreshTs = Math.max(lastRefreshTs, parsed);
      }
      cachedState = { checked: false, user: null };
      inflight = null;
      void fetchSession(true);
    }
  });
}

async function fetchSession(force = false): Promise<AuthSessionState> {
  if (!force && cachedState.checked) return cachedState;
  if (!force && inflight) return inflight;

  inflight = fetch("/api/auth/me?optional=1", { credentials: "include", cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) {
        return { checked: true, user: null } satisfies AuthSessionState;
      }
      const data = (await res.json().catch(() => null)) as
        | (AuthSessionUser & { user?: AuthSessionUser })
        | null;
      const user = data?.user ?? (data?.email || data?.user_id ? data : null);
      return { checked: true, user } satisfies AuthSessionState;
    })
    .catch(() => ({ checked: true, user: null }) satisfies AuthSessionState)
    .then((next) => {
      cachedState = next;
      inflight = null;
      emit();
      return next;
    });

  return inflight;
}

async function executeRefreshRequest(): Promise<boolean> {
  // If another tab just rotated cookies within the cooldown window, skip duplicate refresh.
  if (Date.now() - readSharedRefreshTs() < REFRESH_COOLDOWN_MS) {
    return true;
  }

  const baseUrl = (process.env.NEXT_PUBLIC_BFF_BASE_URL || "/api/backend").replace(/\/+$/, "");
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
    });
    if (!res.ok) {
      return false;
    }
    const now = Date.now();
    recordSharedRefreshTs(now);
    cachedState = { checked: false, user: null };
    inflight = null;
    postAuthSync({ type: "refreshed", ts: now });
    void fetchSession(true);
    return true;
  } catch {
    return false;
  }
}

/**
 * Coordinates refresh-token rotation across browser tabs using Web Locks (`navigator.locks`)
 * and BroadcastChannel so concurrent 401 responses never trigger multi-tab rotation races.
 */
export async function refreshAuthSessionCoordinated(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  ensureCrossTabSync();

  if (inflightRefresh) {
    return inflightRefresh;
  }

  const runWithLock = async (): Promise<boolean> => {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    if (locks && typeof locks.request === "function") {
      return locks.request(REFRESH_LOCK_NAME, { mode: "exclusive" }, () =>
        executeRefreshRequest(),
      );
    }
    return executeRefreshRequest();
  };

  inflightRefresh = runWithLock().finally(() => {
    inflightRefresh = null;
  });

  return inflightRefresh;
}

export function notifyAuthChanged(): void {
  cachedState = { checked: false, user: null };
  inflight = null;
  if (typeof window !== "undefined") {
    ensureCrossTabSync();
    window.dispatchEvent(new Event(AUTH_EVENT));
    postAuthSync({ type: "changed", ts: Date.now() });
  }
  void fetchSession(true);
}

export function useAuthSession(): AuthSessionState {
  const [state, setState] = useState<AuthSessionState>(cachedState);

  useEffect(() => {
    ensureCrossTabSync();
    const sync = () => setState(cachedState);
    listeners.add(sync);

    const onEvent = () => {
      void fetchSession(true);
    };
    window.addEventListener(AUTH_EVENT, onEvent);

    if (!cachedState.checked) {
      void fetchSession(false);
    } else {
      sync();
    }

    return () => {
      listeners.delete(sync);
      window.removeEventListener(AUTH_EVENT, onEvent);
    };
  }, []);

  return state;
}

export function getDisplayUserLabel(user: AuthSessionUser | null): string {
  if (!user) return "";
  if (user.full_name?.trim()) {
    const parts = user.full_name.trim().split(/\s+/);
    return parts[parts.length - 1] ?? user.full_name.trim();
  }
  if (user.email) {
    return user.email.split("@")[0] ?? "Tài khoản";
  }
  return "Tài khoản";
}
