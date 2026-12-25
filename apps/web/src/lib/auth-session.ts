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

let cachedState: AuthSessionState = { checked: false, user: null };
let inflight: Promise<AuthSessionState> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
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

export function notifyAuthChanged(): void {
  cachedState = { checked: false, user: null };
  inflight = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_EVENT));
  }
  void fetchSession(true);
}

export function useAuthSession(): AuthSessionState {
  const [state, setState] = useState<AuthSessionState>(cachedState);

  useEffect(() => {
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
