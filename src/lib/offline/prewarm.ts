/**
 * Offline cache pre-warming and Service Worker bridge utilities.
 * - Background pre-warming warms all 13 readable screens in two lightweight tiers
 *   (Tier 1: 5 core routes `/`, `/mes`, `/caixinhas`, `/carteira`, `/aporte`;
 *   Tier 2: remaining 8 screens including `/eventos`) with bounded concurrency (2),
 *   low fetch priority, missing-route detection across deploys, and a 30-minute
 *   full-refresh cooldown (respecting `saveData`, 2G/slow-2G, and user toggle).
 * - Manual pre-warming (triggered from `/configuracoes`) refreshes all 13 routes
 *   immediately and reports real-time progress.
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
  "/eventos",
  "/configuracoes",
  "/sobre",
] as const;

export const PREWARM_COOLDOWN_MS = 30 * 60 * 1000;
export const DEFAULT_PREWARM_CONCURRENCY = 2;

export interface ShouldAutoPrewarmParams {
  isOnline: boolean;
  isLockedOffline: boolean;
  prewarmEnabled: boolean;
  connectionHint: ConnectionHint | null;
  lastPrewarmAt: string | null;
  /** Routes currently present in Cache Storage for this user/build. */
  cachedRoutes?: readonly string[];
  nowMs?: number;
}

/**
 * Pure planner deciding which routes (if any) automatic background pre-warming
 * should fetch right now, always prioritizing Tier 1 (`CORE_PREWARM_ROUTES`)
 * before Tier 2 (remaining `FULL_PREWARM_ROUTES`).
 *
 * - Missing routes (e.g. first visit or right after a new deploy clears prior
 *   SW caches) bypass the 30-minute full-refresh cooldown so all 13 screens
 *   become available offline automatically without visiting them manually.
 * - Once all 13 routes are cached, respects `PREWARM_COOLDOWN_MS` before
 *   refreshing them again.
 */
export function computeRoutesToAutoPrewarm(
  params: ShouldAutoPrewarmParams
): string[] {
  const {
    isOnline,
    isLockedOffline,
    prewarmEnabled,
    connectionHint,
    lastPrewarmAt,
    cachedRoutes,
    nowMs = Date.now(),
  } = params;

  if (!isOnline || isLockedOffline || !prewarmEnabled) {
    return [];
  }

  if (isConnectionHintSlow(connectionHint)) {
    return [];
  }

  const withinCooldown = (() => {
    if (!lastPrewarmAt) return false;
    const lastMs = Date.parse(lastPrewarmAt);
    return Number.isFinite(lastMs) && nowMs - lastMs < PREWARM_COOLDOWN_MS;
  })();

  if (withinCooldown) {
    // Even within cooldown, fill any missing routes (e.g., after a deploy or partial run)
    if (!cachedRoutes) {
      return [];
    }
    const cachedSet = new Set(cachedRoutes);
    return FULL_PREWARM_ROUTES.filter((route) => !cachedSet.has(route));
  }

  // Cooldown expired or never completed: warm all 13 routes (Tier 1 first, then Tier 2)
  return [...FULL_PREWARM_ROUTES];
}

/**
 * Pure guard deciding whether automatic background pre-warming should run now.
 */
export function shouldRunAutoPrewarm(params: ShouldAutoPrewarmParams): boolean {
  return computeRoutesToAutoPrewarm(params).length > 0;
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
 * Fetches routes as HTML documents with bounded concurrency (default 2) and low
 * priority so the Service Worker caches their full SSR HTML and `/_next/static/**`
 * subresources under `rupees-pages-<userId>-<version>` and `rupees-static-<version>`.
 *
 * Pass `markComplete: false` for single-route opportunistic caching (e.g., current
 * page on initial load) so it does not stamp `lastPrewarmAt` and skip full prewarm.
 */
export async function prewarmOfflineRoutes(params: {
  routes: readonly string[];
  concurrency?: number;
  markComplete?: boolean;
  pauseWhenHidden?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: PrewarmProgress) => void;
  fetchImpl?: typeof fetch;
}): Promise<string[]> {
  const {
    routes,
    concurrency = DEFAULT_PREWARM_CONCURRENCY,
    markComplete = true,
    pauseWhenHidden = false,
    signal,
    onProgress,
    fetchImpl = fetch,
  } = params;

  if (routes.length === 0) {
    return [];
  }

  const effectiveConcurrency = Math.max(1, Math.min(concurrency, routes.length));
  const succeeded: string[] = [];
  let completed = 0;
  let nextIndex = 0;
  let abortedForAuthOrNetwork = false;

  async function worker() {
    while (true) {
      if (abortedForAuthOrNetwork || signal?.aborted) break;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        abortedForAuthOrNetwork = true;
        break;
      }
      if (
        pauseWhenHidden &&
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        abortedForAuthOrNetwork = true;
        break;
      }

      const idx = nextIndex;
      if (idx >= routes.length) break;
      nextIndex += 1;

      const route = routes[idx];
      onProgress?.({
        completed,
        total: routes.length,
        currentRoute: route,
        succeededRoutes: [...succeeded],
      });

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12_000);
        const onOuterAbort = () => controller.abort();
        signal?.addEventListener("abort", onOuterAbort, { once: true });

        try {
          const requestInit: RequestInit & { priority?: "low" | "auto" | "high" } = {
            method: "GET",
            credentials: "same-origin",
            headers: {
              Accept: "text/html,application/xhtml+xml",
              "X-Rupees-Prewarm": "1",
            },
            signal: controller.signal,
            priority: "low",
          };

          const res = await fetchImpl(route, requestInit);
          const isFallback =
            res.headers.get("X-Rupees-Offline-Fallback") === "1";

          if (res.ok && !res.redirected && !isFallback) {
            succeeded.push(route);
          } else if (res.status === 401 || res.status === 423) {
            abortedForAuthOrNetwork = true;
            break;
          }
        } finally {
          clearTimeout(timeoutId);
          signal?.removeEventListener("abort", onOuterAbort);
        }
      } catch {
        // Skip failing route without breaking remaining prewarm items
      } finally {
        completed += 1;
        onProgress?.({
          completed,
          total: routes.length,
          currentRoute: route,
          succeededRoutes: [...succeeded],
        });
      }
    }
  }

  await Promise.all(
    Array.from({ length: effectiveConcurrency }, () => worker())
  );

  onProgress?.({
    completed: routes.length,
    total: routes.length,
    currentRoute: "",
    succeededRoutes: [...succeeded],
  });

  if (succeeded.length > 0) {
    const prev = await readPrewarmMeta();
    const merged = Array.from(
      new Set([...prev.cachedRoutes, ...succeeded])
    ).sort();
    const allFullRoutesCached = FULL_PREWARM_ROUTES.every((r) =>
      merged.includes(r)
    );
    await writePrewarmMeta({
      lastPrewarmAt:
        markComplete && !abortedForAuthOrNetwork && allFullRoutesCached
          ? new Date().toISOString()
          : prev.lastPrewarmAt,
      cachedRoutes: merged,
    });
  }

  return succeeded;
}

export async function maybeRunBackgroundPrewarm(params: {
  userId?: string;
  isOnline: boolean;
  isLockedOffline: boolean;
  connectionHint: ConnectionHint | null;
  signal?: AbortSignal;
}): Promise<string[]> {
  const prewarmEnabled = readOfflinePrewarmEnabled();
  const [meta, liveCachedRoutes] = await Promise.all([
    readPrewarmMeta(),
    params.userId
      ? listCachedRoutesFromCacheStorage(params.userId)
      : Promise.resolve<string[] | undefined>(undefined),
  ]);

  const routesToWarm = computeRoutesToAutoPrewarm({
    isOnline: params.isOnline,
    isLockedOffline: params.isLockedOffline,
    prewarmEnabled,
    connectionHint: params.connectionHint,
    lastPrewarmAt: meta.lastPrewarmAt,
    cachedRoutes: liveCachedRoutes,
  });

  if (routesToWarm.length === 0) {
    return [];
  }

  return prewarmOfflineRoutes({
    routes: routesToWarm,
    concurrency: DEFAULT_PREWARM_CONCURRENCY,
    markComplete: true,
    pauseWhenHidden: true,
    signal: params.signal,
  });
}
