/**
 * Offline cache pre-warming and Service Worker bridge utilities.
 * - Background pre-warming warms the 5 essential routes (`/`, `/mes`, `/caixinhas`,
 *   `/carteira`, `/aporte`) sequentially on good connections (respecting `saveData`,
 *   2G/slow-2G hints, user toggle, and a 30-minute cooldown).
 * - Manual pre-warming (triggered from `/configuracoes`) warms all primary routes
 *   and reports real-time progress.
 */

import { readPrewarmMeta, writePrewarmMeta } from "@/lib/offline/db";
import {
  type ConnectionHint,
  isConnectionHintSlow,
  readOfflinePrewarmEnabled,
} from "@/lib/offline/network-state";

export const CORE_PREWARM_ROUTES = [
  "/",
  "/mes",
  "/caixinhas",
  "/carteira",
  "/aporte",
] as const;

export const FULL_PREWARM_ROUTES = [
  "/",
  "/mes",
  "/caixinhas",
  "/carteira",
  "/aporte",
  "/lancamentos",
  "/objetivos",
  "/evolucao",
  "/proventos",
  "/previdencia",
  "/configuracoes",
  "/sobre",
] as const;

export const PREWARM_COOLDOWN_MS = 30 * 60 * 1000;

export interface ShouldAutoPrewarmParams {
  isOnline: boolean;
  isLockedOffline: boolean;
  prewarmEnabled: boolean;
  connectionHint: ConnectionHint | null;
  lastPrewarmAt: string | null;
  nowMs?: number;
}

/**
 * Pure guard deciding whether automatic background pre-warming should run now.
 */
export function shouldRunAutoPrewarm(params: ShouldAutoPrewarmParams): boolean {
  const {
    isOnline,
    isLockedOffline,
    prewarmEnabled,
    connectionHint,
    lastPrewarmAt,
    nowMs = Date.now(),
  } = params;

  if (!isOnline || isLockedOffline || !prewarmEnabled) {
    return false;
  }

  if (isConnectionHintSlow(connectionHint)) {
    return false;
  }

  if (lastPrewarmAt) {
    const lastMs = Date.parse(lastPrewarmAt);
    if (Number.isFinite(lastMs) && nowMs - lastMs < PREWARM_COOLDOWN_MS) {
      return false;
    }
  }

  return true;
}

/**
 * Posts a message to the active/controlling Service Worker if available.
 */
export async function postMessageToServiceWorker(
  message: Record<string, unknown>
): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }
  try {
    const controller = navigator.serviceWorker.controller;
    if (controller) {
      controller.postMessage(message);
      return true;
    }
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (reg?.active) {
      reg.active.postMessage(message);
      return true;
    }
  } catch {
    // Ignore SW messaging failures
  }
  return false;
}

export async function purgeServiceWorkerUserCaches(
  userId?: string
): Promise<void> {
  await postMessageToServiceWorker({
    type: "PURGE_USER_CACHES",
    userId: userId ?? null,
  });

  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter(
          (name) =>
            name.startsWith("rupees-pages-") || name.startsWith("rupees-api-")
        )
        .map((name) => caches.delete(name))
    );
  } catch {
    // Ignore CacheStorage errors in restricted environments
  }
}

export async function listCachedRoutesFromCacheStorage(
  userId: string
): Promise<string[]> {
  if (typeof caches === "undefined") return [];
  try {
    const names = await caches.keys();
    const pageCaches = names.filter((n) =>
      n.startsWith(`rupees-pages-${userId}-`)
    );
    const routes = new Set<string>();
    for (const cacheName of pageCaches) {
      const cache = await caches.open(cacheName);
      const keys = await cache.keys();
      for (const req of keys) {
        try {
          const url = new URL(req.url);
          routes.add(url.pathname);
        } catch {
          // Ignore invalid URL
        }
      }
    }
    return Array.from(routes).sort();
  } catch {
    return [];
  }
}

export interface PrewarmProgress {
  completed: number;
  total: number;
  currentRoute: string;
  succeededRoutes: string[];
}

/**
 * Sequentially fetches routes as HTML documents (so the Service Worker caches
 * their full SSR HTML responses under `rupees-pages-<userId>-<version>`).
 */
export async function prewarmOfflineRoutes(params: {
  routes: readonly string[];
  signal?: AbortSignal;
  onProgress?: (progress: PrewarmProgress) => void;
  fetchImpl?: typeof fetch;
}): Promise<string[]> {
  const { routes, signal, onProgress, fetchImpl = fetch } = params;
  const succeeded: string[] = [];

  for (let i = 0; i < routes.length; i += 1) {
    if (signal?.aborted) break;
    if (typeof navigator !== "undefined" && navigator.onLine === false) break;

    const route = routes[i];
    onProgress?.({
      completed: i,
      total: routes.length,
      currentRoute: route,
      succeededRoutes: [...succeeded],
    });

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);
      const onOuterAbort = () => controller.abort();
      signal?.addEventListener("abort", onOuterAbort, { once: true });

      try {
        const res = await fetchImpl(route, {
          method: "GET",
          credentials: "same-origin",
          headers: {
            Accept: "text/html,application/xhtml+xml",
            "X-Rupees-Prewarm": "1",
          },
          signal: controller.signal,
        });

        if (res.ok && !res.redirected) {
          succeeded.push(route);
        } else if (res.status === 401 || res.status === 423) {
          break;
        }
      } finally {
        clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onOuterAbort);
      }
    } catch {
      // Skip failing route without breaking remaining prewarm items
    }
  }

  onProgress?.({
    completed: routes.length,
    total: routes.length,
    currentRoute: "",
    succeededRoutes: [...succeeded],
  });

  if (succeeded.length > 0) {
    const prev = await readPrewarmMeta();
    const merged = Array.from(new Set([...prev.cachedRoutes, ...succeeded])).sort();
    await writePrewarmMeta({
      lastPrewarmAt: new Date().toISOString(),
      cachedRoutes: merged,
    });
  }

  return succeeded;
}

export async function maybeRunBackgroundPrewarm(params: {
  isOnline: boolean;
  isLockedOffline: boolean;
  connectionHint: ConnectionHint | null;
  signal?: AbortSignal;
}): Promise<string[]> {
  const prewarmEnabled = readOfflinePrewarmEnabled();
  const meta = await readPrewarmMeta();

  if (
    !shouldRunAutoPrewarm({
      isOnline: params.isOnline,
      isLockedOffline: params.isLockedOffline,
      prewarmEnabled,
      connectionHint: params.connectionHint,
      lastPrewarmAt: meta.lastPrewarmAt,
    })
  ) {
    return [];
  }

  return prewarmOfflineRoutes({
    routes: CORE_PREWARM_ROUTES,
    signal: params.signal,
  });
}
