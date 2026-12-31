/**
 * Offline cache pre-warming and Service Worker bridge utilities.
 * - Background pre-warming warms all 14 readable screens in two lightweight tiers
 *   (Tier 1: 5 core routes `/`, `/mes`, `/caixinhas`, `/carteira`, `/aporte` with
 *   concurrency 2; Tier 2: remaining 9 screens including `/pendentes` and `/eventos`
 *   with concurrency 1 and 200ms yield), low fetch priority, missing-route detection
 *   across deploys, and a 30-minute full-refresh cooldown (respecting `saveData`,
 *   2G/slow-2G, and user toggle).
 * - Manual pre-warming (triggered from `/configuracoes`) refreshes all 14 routes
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
  "/pendentes",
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
export const TIER2_PREWARM_CONCURRENCY = 1;
export const TIER2_PREWARM_YIELD_MS = 200;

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

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timerId);
      resolve();
    };
    const timerId = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function runPrewarmBatch(params: {
  routes: readonly string[];
  concurrency: number;
  pauseWhenHidden: boolean;
  interItemDelayMs: number;
  signal?: AbortSignal;
  onProgress?: (progress: PrewarmProgress) => void;
  fetchImpl: typeof fetch;
}): Promise<{ succeeded: string[]; abortedForAuthOrNetwork: boolean }> {
  const {
    routes,
    concurrency,
    pauseWhenHidden,
    interItemDelayMs,
    signal,
    onProgress,
    fetchImpl,
  } = params;

  if (routes.length === 0) {
    return { succeeded: [], abortedForAuthOrNetwork: false };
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

      if (
        interItemDelayMs > 0 &&
        nextIndex < routes.length &&
        !abortedForAuthOrNetwork &&
        !signal?.aborted
      ) {
        await waitWithAbort(interItemDelayMs, signal);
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

  return { succeeded, abortedForAuthOrNetwork };
}

/**
 * Fetches routes as HTML documents with bounded concurrency (default 2) and low
 * priority so the Service Worker caches their full SSR HTML and `/_next/static/**`
 * subresources under `rupees-pages-<userId>-<version>` and `rupees-static-<version>`.
 *
 * Pass `markComplete: false` for single-route opportunistic caching (e.g., current
 * page on initial load) so it does not stamp `lastPrewarmAt` and skip full prewarm.
 * When `liveCachedRoutes` or `userId` is provided, real Cache Storage entries are
 * merged into `meta.prewarm` so skipped already-cached routes never prevent
 * `allFullRoutesCached` or the 30-minute cooldown from completing.
 */
export async function prewarmOfflineRoutes(params: {
  routes: readonly string[];
  userId?: string;
  liveCachedRoutes?: readonly string[];
  concurrency?: number;
  interItemDelayMs?: number;
  markComplete?: boolean;
  pauseWhenHidden?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: PrewarmProgress) => void;
  fetchImpl?: typeof fetch;
}): Promise<string[]> {
  const {
    routes,
    userId,
    liveCachedRoutes,
    concurrency = DEFAULT_PREWARM_CONCURRENCY,
    interItemDelayMs = 0,
    markComplete = true,
    pauseWhenHidden = false,
    signal,
    onProgress,
    fetchImpl = fetch,
  } = params;

  if (routes.length === 0) {
    return [];
  }

  const { succeeded, abortedForAuthOrNetwork } = await runPrewarmBatch({
    routes,
    concurrency,
    pauseWhenHidden,
    interItemDelayMs,
    signal,
    onProgress,
    fetchImpl,
  });

  if (succeeded.length > 0) {
    const [prev, freshLiveCached] = await Promise.all([
      readPrewarmMeta(),
      liveCachedRoutes !== undefined
        ? Promise.resolve(liveCachedRoutes)
        : userId
          ? listCachedRoutesFromCacheStorage(userId)
          : Promise.resolve<readonly string[]>([]),
    ]);
    const merged = Array.from(
      new Set([...prev.cachedRoutes, ...freshLiveCached, ...succeeded])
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
  skipRoutes?: readonly string[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  tier2YieldMs?: number;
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

  const skipSet = new Set(params.skipRoutes ?? []);
  const liveSet = liveCachedRoutes ? new Set(liveCachedRoutes) : null;
  // Only skip a route in skipRoutes when it is genuinely present in live Cache Storage
  // (or when live Cache Storage inspection is unavailable and it is in meta.cachedRoutes).
  const filteredRoutes = routesToWarm.filter((route) => {
    if (!skipSet.has(route)) return true;
    if (liveSet) return !liveSet.has(route);
    return !meta.cachedRoutes.includes(route);
  });

  const fetchImpl = params.fetchImpl ?? fetch;

  if (filteredRoutes.length === 0) {
    const merged = Array.from(
      new Set([...meta.cachedRoutes, ...(liveCachedRoutes ?? [])])
    ).sort();
    const allFullRoutesCached = FULL_PREWARM_ROUTES.every((r) =>
      merged.includes(r)
    );
    if (allFullRoutesCached) {
      await writePrewarmMeta({
        lastPrewarmAt: new Date().toISOString(),
        cachedRoutes: merged,
      });
    }
    return [];
  }

  const coreSet = new Set<string>(CORE_PREWARM_ROUTES);
  const tier1Routes = filteredRoutes.filter((r) => coreSet.has(r));
  const tier2Routes = filteredRoutes.filter((r) => !coreSet.has(r));

  const tier1 = await runPrewarmBatch({
    routes: tier1Routes,
    concurrency: DEFAULT_PREWARM_CONCURRENCY,
    pauseWhenHidden: true,
    interItemDelayMs: 0,
    signal: params.signal,
    fetchImpl,
  });

  let tier2 = {
    succeeded: [] as string[],
    abortedForAuthOrNetwork: false,
  };
  if (
    !tier1.abortedForAuthOrNetwork &&
    !params.signal?.aborted &&
    tier2Routes.length > 0
  ) {
    tier2 = await runPrewarmBatch({
      routes: tier2Routes,
      concurrency: TIER2_PREWARM_CONCURRENCY,
      pauseWhenHidden: true,
      interItemDelayMs: params.tier2YieldMs ?? TIER2_PREWARM_YIELD_MS,
      signal: params.signal,
      fetchImpl,
    });
  }

  const allSucceeded = [...tier1.succeeded, ...tier2.succeeded];
  const aborted =
    tier1.abortedForAuthOrNetwork ||
    tier2.abortedForAuthOrNetwork ||
    Boolean(params.signal?.aborted);

  if (allSucceeded.length > 0) {
    const prev = await readPrewarmMeta();
    const merged = Array.from(
      new Set([
        ...prev.cachedRoutes,
        ...(liveCachedRoutes ?? []),
        ...allSucceeded,
      ])
    ).sort();
    const allFullRoutesCached = FULL_PREWARM_ROUTES.every((r) =>
      merged.includes(r)
    );
    await writePrewarmMeta({
      lastPrewarmAt:
        !aborted && allFullRoutesCached
          ? new Date().toISOString()
          : prev.lastPrewarmAt,
      cachedRoutes: merged,
    });
  }

  return allSucceeded;
}
