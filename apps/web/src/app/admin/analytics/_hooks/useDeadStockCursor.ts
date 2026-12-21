"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { fetchMerchandisingV2 } from "@/lib/analytics/client";
import {
  type AgingBucketKey,
  type DeadStockItemV2,
  type MerchandisingResponseV2,
  type WarehouseCode,
  getDeadStockRowKey,
  normalizeAgingBuckets,
} from "@/lib/analytics/contracts";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";

export type DeadStockStatus =
  | "idle"
  | "loading_initial"
  | "ready"
  | "loading_more"
  | "error_more"
  | "exhausted"
  | "error";

export interface DeadStockState {
  status: DeadStockStatus;
  items: DeadStockItemV2[];
  agingBuckets: Record<AgingBucketKey, number>;
  totalDeadSkus: number;
  totalDeadUnits: number;
  tiedCapitalVnd: number;
  nextCursor: string | null;
  hasMore: boolean;
  error: ProblemDetails | null;
  brokenSizeRuns: NonNullable<MerchandisingResponseV2["broken_size_runs"]>;
  transferOpportunities: NonNullable<MerchandisingResponseV2["transfer_opportunities"]>;
}

const EMPTY_BUCKETS: Record<AgingBucketKey, number> = {
  "30_59d": 0,
  "60_89d": 0,
  "90_119d": 0,
  "120d_plus": 0,
};

const INITIAL_STATE: DeadStockState = {
  status: "idle",
  items: [],
  agingBuckets: EMPTY_BUCKETS,
  totalDeadSkus: 0,
  totalDeadUnits: 0,
  tiedCapitalVnd: 0,
  nextCursor: null,
  hasMore: false,
  error: null,
  brokenSizeRuns: [],
  transferOpportunities: [],
};

type Action =
  | { type: "FETCH_INITIAL" }
  | { type: "INITIAL_OK"; payload: MerchandisingResponseV2 }
  | { type: "INITIAL_ERROR"; error: ProblemDetails }
  | { type: "FETCH_MORE" }
  | { type: "MORE_OK"; payload: MerchandisingResponseV2; appended: DeadStockItemV2[] }
  | { type: "MORE_ERROR"; error: ProblemDetails };

function reducer(state: DeadStockState, action: Action): DeadStockState {
  switch (action.type) {
    case "FETCH_INITIAL":
      return {
        ...INITIAL_STATE,
        status: "loading_initial",
      };
    case "INITIAL_OK": {
      const ds = action.payload.dead_stock;
      const nextCursor = ds.next_cursor ?? null;
      const hasMore = Boolean(ds.has_more && nextCursor);
      return {
        status: hasMore ? "ready" : "exhausted",
        items: ds.items ?? [],
        agingBuckets: normalizeAgingBuckets(ds.aging_buckets),
        totalDeadSkus: ds.total_dead_skus,
        totalDeadUnits: ds.total_dead_units,
        tiedCapitalVnd: ds.tied_capital_vnd,
        nextCursor,
        hasMore,
        error: null,
        brokenSizeRuns: action.payload.broken_size_runs ?? [],
        transferOpportunities: action.payload.transfer_opportunities ?? [],
      };
    }
    case "INITIAL_ERROR":
      return {
        ...INITIAL_STATE,
        status: "error",
        error: action.error,
      };
    case "FETCH_MORE":
      return {
        ...state,
        status: "loading_more",
        error: null,
      };
    case "MORE_OK": {
      const ds = action.payload.dead_stock;
      const nextCursor = ds.next_cursor ?? null;
      const hasMore = Boolean(ds.has_more && nextCursor);
      return {
        ...state,
        status: hasMore ? "ready" : "exhausted",
        items: [...state.items, ...action.appended],
        nextCursor,
        hasMore,
        error: null,
      };
    }
    case "MORE_ERROR":
      return {
        ...state,
        status: "error_more",
        error: action.error,
      };
    default:
      return state;
  }
}

function toProblemDetails(err: unknown): ProblemDetails {
  if (err instanceof AnalyticsApiError) return err.problem;
  return {
    type: "about:blank",
    title: "Lỗi kết nối",
    status: 0,
    detail: err instanceof Error ? err.message : "Không thể tải danh sách tồn kho chậm luân chuyển.",
    instance: "",
    code: "NETWORK_ERROR",
    request_id: "n/a",
  };
}

export function useDeadStockCursor(
  warehouseCode: WarehouseCode | undefined,
  enabled: boolean,
  pageSize = 20,
) {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE);
  const initialAbortRef = useRef<AbortController | null>(null);
  const moreAbortRef = useRef<AbortController | null>(null);
  const inFlightMoreRef = useRef<boolean>(false);
  const seenKeysRef = useRef<Set<string>>(new Set());
  const seqRef = useRef<number>(0);

  const loadInitial = useCallback(() => {
    initialAbortRef.current?.abort();
    moreAbortRef.current?.abort();
    inFlightMoreRef.current = false;
    seenKeysRef.current.clear();

    const controller = new AbortController();
    initialAbortRef.current = controller;
    const seq = ++seqRef.current;

    dispatch({ type: "FETCH_INITIAL" });

    fetchMerchandisingV2({ warehouse_code: warehouseCode, limit: pageSize, cursor: null }, controller.signal)
      .then((res) => {
        if (seq !== seqRef.current || controller.signal.aborted) return;
        const uniqueItems: DeadStockItemV2[] = [];
        for (const item of res.dead_stock.items ?? []) {
          const key = getDeadStockRowKey(item);
          if (!seenKeysRef.current.has(key)) {
            seenKeysRef.current.add(key);
            uniqueItems.push(item);
          }
        }
        dispatch({
          type: "INITIAL_OK",
          payload: { ...res, dead_stock: { ...res.dead_stock, items: uniqueItems } },
        });
      })
      .catch((err: unknown) => {
        if (seq !== seqRef.current || controller.signal.aborted || isAbortError(err)) return;
        dispatch({ type: "INITIAL_ERROR", error: toProblemDetails(err) });
      });
  }, [warehouseCode, pageSize]);

  useEffect(() => {
    if (!enabled) return;
    loadInitial();
    return () => {
      initialAbortRef.current?.abort();
      moreAbortRef.current?.abort();
      inFlightMoreRef.current = false;
    };
  }, [enabled, loadInitial]);

  const loadMore = useCallback(() => {
    if (!state.hasMore || !state.nextCursor || inFlightMoreRef.current) return;
    if (state.status !== "ready" && state.status !== "error_more") return;

    inFlightMoreRef.current = true;
    moreAbortRef.current?.abort();
    const controller = new AbortController();
    moreAbortRef.current = controller;
    const seq = seqRef.current;

    dispatch({ type: "FETCH_MORE" });

    fetchMerchandisingV2(
      { warehouse_code: warehouseCode, limit: pageSize, cursor: state.nextCursor },
      controller.signal,
    )
      .then((res) => {
        if (seq !== seqRef.current || controller.signal.aborted) return;
        const appended: DeadStockItemV2[] = [];
        for (const item of res.dead_stock.items ?? []) {
          const key = getDeadStockRowKey(item);
          if (!seenKeysRef.current.has(key)) {
            seenKeysRef.current.add(key);
            appended.push(item);
          }
        }
        dispatch({ type: "MORE_OK", payload: res, appended });
      })
      .catch((err: unknown) => {
        if (seq !== seqRef.current || controller.signal.aborted || isAbortError(err)) return;
        dispatch({ type: "MORE_ERROR", error: toProblemDetails(err) });
      })
      .finally(() => {
        if (seq === seqRef.current) {
          inFlightMoreRef.current = false;
        }
      });
  }, [state.hasMore, state.nextCursor, state.status, warehouseCode, pageSize]);

  return { state, loadInitial, loadMore };
}
