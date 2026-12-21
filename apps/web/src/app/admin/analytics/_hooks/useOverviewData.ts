"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchOverviewV2 } from "@/lib/analytics/client";
import type { AnalyticsQueryFilters, OverviewResponseV2 } from "@/lib/analytics/contracts";
import { AnalyticsApiError, isAbortError, type ProblemDetails } from "@/lib/analytics/problem";

export interface UseOverviewDataState {
  data: OverviewResponseV2 | null;
  isLoading: boolean;
  isColdStart: boolean;
  error: ProblemDetails | null;
  retry: () => void;
}

export function useOverviewData(
  filters: AnalyticsQueryFilters,
  enabled: boolean,
  validationError: string | null,
): UseOverviewDataState {
  const [data, setData] = useState<OverviewResponseV2 | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isColdStart, setIsColdStart] = useState<boolean>(false);
  const [error, setError] = useState<ProblemDetails | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  const requestSeqRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  const retry = useCallback(() => {
    setReloadToken((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!enabled || validationError) {
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    const startTimer = window.setTimeout(() => {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsLoading(true);
        setError(null);
        setIsColdStart(false);
      }
    }, 0);

    const coldTimer = window.setTimeout(() => {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsColdStart(true);
      }
    }, 4_000);

    fetchOverviewV2(
      {
        start_date: filters.start_date,
        end_date: filters.end_date,
        channel: filters.channel,
        warehouse_code: filters.warehouse_code,
      },
      controller.signal,
    )
      .then((res) => {
        if (seq !== requestSeqRef.current || controller.signal.aborted) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeqRef.current || controller.signal.aborted || isAbortError(err)) {
          return;
        }
        if (err instanceof AnalyticsApiError) {
          setError(err.problem);
        } else {
          setError({
            type: "about:blank",
            title: "Lỗi kết nối",
            status: 0,
            detail: err instanceof Error ? err.message : "Không thể tải dữ liệu tổng quan.",
            instance: "",
            code: "NETWORK_ERROR",
            request_id: "n/a",
          });
        }
      })
      .finally(() => {
        window.clearTimeout(startTimer);
        window.clearTimeout(coldTimer);
        if (seq === requestSeqRef.current && !controller.signal.aborted) {
          setIsLoading(false);
          setIsColdStart(false);
        }
      });

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(coldTimer);
      controller.abort();
    };
  }, [
    enabled,
    validationError,
    filters.start_date,
    filters.end_date,
    filters.channel,
    filters.warehouse_code,
    reloadToken,
  ]);

  const active = enabled && !validationError;
  return {
    data,
    isLoading: active && isLoading,
    isColdStart: active && isColdStart,
    error: active ? error : null,
    retry,
  };
}
