"use client";

import { useEffect, useRef } from "react";
import { putSnapshot } from "@/lib/offline/db";

interface PersistedSnapshotRef<T> {
  userId: string;
  key: string;
  data: T;
}

type IdleCallbackWindow = typeof window & {
  requestIdleCallback?: (
    callback: IdleRequestCallback,
    options?: IdleRequestOptions
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const SNAPSHOT_IDLE_TIMEOUT_MS = 1500;

/**
 * Persists a page's serialized financial snapshot into user-scoped IndexedDB
 * during browser idle time without triggering React state updates or extra
 * renders. Skips offline writes and deduplicates identical `(userId, key, data)`
 * triples via `Object.is`.
 */
export function usePersistOfflineSnapshot<T>(
  userId: string | null | undefined,
  key: string,
  data: T | null | undefined
): void {
  const lastPersistedRef = useRef<PersistedSnapshotRef<T> | null>(null);

  useEffect(() => {
    if (!userId || data === null || data === undefined) return;
    if (typeof window === "undefined") return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;

    const prev = lastPersistedRef.current;
    if (
      prev &&
      Object.is(prev.userId, userId) &&
      Object.is(prev.key, key) &&
      Object.is(prev.data, data)
    ) {
      return;
    }

    let cancelled = false;
    const persist = () => {
      if (cancelled) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }
      lastPersistedRef.current = { userId, key, data };
      void putSnapshot(userId, key, data, new Date().toISOString()).catch(
        () => {
          // Ignore blocked or unavailable IndexedDB storage (Invariant #6)
        }
      );
    };

    const win = window as IdleCallbackWindow;
    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(persist, {
        timeout: SNAPSHOT_IDLE_TIMEOUT_MS,
      });
      return () => {
        cancelled = true;
        if (typeof win.cancelIdleCallback === "function") {
          win.cancelIdleCallback(idleId);
        }
      };
    }

    const timeoutId = setTimeout(persist, 0);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [userId, key, data]);
}
