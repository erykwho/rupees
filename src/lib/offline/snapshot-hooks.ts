"use client";

import { useEffect, useState } from "react";
import { getSnapshot, putSnapshot } from "@/lib/offline/db";

/**
 * Persists a page's serialized financial snapshot into user-scoped IndexedDB
 * whenever fresh data arrives, and exposes the last saved timestamp for subtle
 * offline freshness indicators.
 */
export function usePersistOfflineSnapshot<T>(
  userId: string | null | undefined,
  key: string,
  data: T | null | undefined
): { savedAt: string | null } {
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || data === null || data === undefined) return;
    let cancelled = false;
    const nowIso = new Date().toISOString();

    void (async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        const existing = await getSnapshot<T>(userId, key);
        if (!cancelled && existing?.updatedAt) {
          setSavedAt(existing.updatedAt);
        }
        return;
      }

      await putSnapshot(userId, key, data, nowIso);
      if (!cancelled) {
        setSavedAt(nowIso);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, key, data]);

  return { savedAt };
}
