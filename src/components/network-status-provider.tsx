"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock, RefreshCw, X } from "lucide-react";
import {
  clearAllUserOfflineRecords,
  enqueueMutation,
  listMutationsForUser,
  purgeEntireOfflineStore,
  readPrewarmMeta,
  removeMutation,
  updateMutation,
  writeSessionMeta,
} from "@/lib/offline/db";
import {
  type ConnectionHint,
  type NetworkStatus,
  computeOfflineLockState,
  createInitialNetworkTelemetry,
  deriveNetworkStatus,
  recordRequestFailure,
  recordRequestSuccess,
} from "@/lib/offline/network-state";
import {
  type OfflineMutationDisplayMeta,
  type OfflineMutationItem,
  type OfflineMutationKind,
  type OfflinePillar,
  createOutboxItem,
  emitOutboxChanged,
  subscribeOutboxChanged,
  summarizeOutboxCounts,
} from "@/lib/offline/outbox";
import {
  FULL_PREWARM_ROUTES,
  type PrewarmProgress,
  listCachedRoutesFromCacheStorage,
  maybeRunBackgroundPrewarm,
  postMessageToServiceWorker,
  prewarmOfflineRoutes,
  purgeServiceWorkerUserCaches,
} from "@/lib/offline/prewarm";
import { subscribeFetchTelemetry } from "@/lib/offline/resilient-fetch";
import {
  type SyncRunResult,
  requestBackgroundOutboxSync,
  runOutboxSync,
} from "@/lib/offline/sync-engine";
import { RupeesLogo } from "@/components/rupees-logo";

interface NetworkInformationLike extends EventTarget {
  effectiveType?: string;
  rtt?: number;
  downlink?: number;
  saveData?: boolean;
}

function readBrowserConnectionHint(): ConnectionHint | null {
  if (typeof navigator === "undefined") return null;
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike })
    .connection;
  if (!conn) return null;
  return {
    effectiveType: conn.effectiveType ?? null,
    rtt: typeof conn.rtt === "number" ? conn.rtt : null,
    downlink: typeof conn.downlink === "number" ? conn.downlink : null,
    saveData: typeof conn.saveData === "boolean" ? conn.saveData : null,
  };
}

export interface EnqueueOfflineMutationInput {
  pillar: OfflinePillar;
  kind: OfflineMutationKind;
  endpoint: string;
  method: "POST" | "PATCH";
  payload: Record<string, unknown>;
  displayMeta: OfflineMutationDisplayMeta;
  localTempId?: string;
  scopeKey?: string;
}

export interface NetworkStatusContextValue {
  userId: string;
  status: NetworkStatus;
  isOffline: boolean;
  isSlow: boolean;
  isSyncing: boolean;
  isLockedOffline: boolean;
  swReady: boolean;
  outboxItems: OfflineMutationItem[];
  pendingCount: number;
  conflictCount: number;
  failedCount: number;
  cachedRoutes: string[];
  lastPrewarmAt: string | null;
  prewarmProgress: PrewarmProgress | null;
  outboxDrawerOpen: boolean;
  setOutboxDrawerOpen: (open: boolean) => void;
  enqueueOfflineMutation: (
    input: EnqueueOfflineMutationInput
  ) => Promise<OfflineMutationItem>;
  retryOutboxItem: (id: string) => Promise<void>;
  discardOutboxItem: (id: string) => Promise<void>;
  triggerSync: (options?: { includeFailed?: boolean }) => Promise<SyncRunResult | null>;
  probeConnection: () => Promise<boolean>;
  prewarmNow: () => Promise<string[]>;
  clearOfflineData: (options?: { includeOutbox?: boolean }) => Promise<void>;
  purgeForSignOut: () => Promise<void>;
  updateAppLockExpiration: (expiresAtMs: number | null) => void;
}

const NOOP_CONTEXT: NetworkStatusContextValue = {
  userId: "",
  status: "online",
  isOffline: false,
  isSlow: false,
  isSyncing: false,
  isLockedOffline: false,
  swReady: false,
  outboxItems: [],
  pendingCount: 0,
  conflictCount: 0,
  failedCount: 0,
  cachedRoutes: [],
  lastPrewarmAt: null,
  prewarmProgress: null,
  outboxDrawerOpen: false,
  setOutboxDrawerOpen: () => {},
  enqueueOfflineMutation: async () => {
    throw new Error("NetworkStatusProvider not mounted");
  },
  retryOutboxItem: async () => {},
  discardOutboxItem: async () => {},
  triggerSync: async () => null,
  probeConnection: async () => true,
  prewarmNow: async () => [],
  clearOfflineData: async () => {},
  purgeForSignOut: async () => {},
  updateAppLockExpiration: () => {},
};

const NetworkStatusContext =
  createContext<NetworkStatusContextValue>(NOOP_CONTEXT);

interface NetworkStatusProviderProps {
  userId: string;
  appLockEnabled: boolean;
  initialAppLockExpiresAtMs: number | null;
  children: ReactNode;
}

export function NetworkStatusProvider({
  userId,
  appLockEnabled,
  initialAppLockExpiresAtMs,
  children,
}: NetworkStatusProviderProps) {
  const router = useRouter();

  const [telemetry, setTelemetry] = useState(() =>
    createInitialNetworkTelemetry(true, null)
  );
  const [appLockExpiresAtMs, setAppLockExpiresAtMs] = useState<number | null>(
    initialAppLockExpiresAtMs
  );
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [swReady, setSwReady] = useState(false);
  const [outboxItems, setOutboxItems] = useState<OfflineMutationItem[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [outboxDrawerOpen, setOutboxDrawerOpen] = useState(false);
  const [cachedRoutes, setCachedRoutes] = useState<string[]>([]);
  const [lastPrewarmAt, setLastPrewarmAt] = useState<string | null>(null);
  const [prewarmProgress, setPrewarmProgress] =
    useState<PrewarmProgress | null>(null);
  const [syncToast, setSyncToast] = useState<string | null>(null);

  const probeInFlightRef = useRef(false);
  const syncToastTimerRef = useRef<number | null>(null);
  const lastSyncedSessionKeyRef = useRef<string | null>(null);
  const lastWrittenIdbSessionKeyRef = useRef<string | null>(null);
  const sessionUpdatedAtMsRef = useRef<number>(0);

  const status = deriveNetworkStatus(telemetry);
  const isOffline = status === "offline";
  const isSlow = status === "slow";

  const lockState = computeOfflineLockState({
    appLockEnabled,
    appLockExpiresAtMs,
    isOffline,
    nowMs: nowTickMs,
  });
  const isLockedOffline = lockState.isLockedOffline;

  const showSyncToast = useCallback((message: string) => {
    if (syncToastTimerRef.current !== null) {
      window.clearTimeout(syncToastTimerRef.current);
    }
    setSyncToast(message);
    syncToastTimerRef.current = window.setTimeout(() => {
      setSyncToast(null);
      syncToastTimerRef.current = null;
    }, 4000);
  }, []);

  const refreshOutbox = useCallback(async () => {
    const items = await listMutationsForUser(userId);
    setOutboxItems((prev) =>
      prev.length === 0 && items.length === 0 ? prev : items
    );
  }, [userId]);

  const refreshCacheStats = useCallback(async () => {
    const [fromCache, meta] = await Promise.all([
      listCachedRoutesFromCacheStorage(userId),
      readPrewarmMeta(),
    ]);
    setCachedRoutes(fromCache);
    setLastPrewarmAt(fromCache.length > 0 ? meta.lastPrewarmAt : null);
  }, [userId]);

  const syncSessionToStorageAndSw = useCallback(
    async (
      nextExpiresAtMs: number | null,
      slowMode: boolean,
      options?: { skipIdbWrite?: boolean; forceSwPost?: boolean }
    ) => {
      if (sessionUpdatedAtMsRef.current === 0) {
        sessionUpdatedAtMsRef.current = Date.now();
      }
      const idbKey = `${userId}|${appLockEnabled}|${nextExpiresAtMs ?? "null"}`;
      if (
        !options?.skipIdbWrite &&
        lastWrittenIdbSessionKeyRef.current !== idbKey
      ) {
        lastWrittenIdbSessionKeyRef.current = idbKey;
        await writeSessionMeta({
          activeUserId: userId,
          appLockEnabled,
          appLockExpiresAtMs: nextExpiresAtMs,
          updatedAt: new Date(sessionUpdatedAtMsRef.current).toISOString(),
        });
      }
      const swKey = `${idbKey}|${slowMode}`;
      if (options?.forceSwPost || lastSyncedSessionKeyRef.current !== swKey) {
        const delivered = await postMessageToServiceWorker({
          type: "SET_SESSION_CONTEXT",
          userId,
          appLockEnabled,
          appLockExpiresAtMs: nextExpiresAtMs,
          slowMode,
          sessionUpdatedAtMs: sessionUpdatedAtMsRef.current,
        });
        if (delivered) {
          lastSyncedSessionKeyRef.current = swKey;
        }
      }
    },
    [userId, appLockEnabled]
  );

  const updateAppLockExpiration = useCallback(
    (expiresAtMs: number | null) => {
      sessionUpdatedAtMsRef.current = Date.now();
      setAppLockExpiresAtMs(expiresAtMs);
      void syncSessionToStorageAndSw(expiresAtMs, isSlow);
    },
    [isSlow, syncSessionToStorageAndSw]
  );

  const triggerSync = useCallback(
    async (options?: { includeFailed?: boolean }) => {
      if (isLockedOffline) return null;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return null;
      }

      const pendingItems = await listMutationsForUser(userId);
      if (pendingItems.length === 0) {
        setOutboxItems((prev) => (prev.length === 0 ? prev : []));
        return null;
      }

      setIsSyncing(true);
      try {
        const result = await runOutboxSync({
          userId,
          includeFailed: options?.includeFailed ?? false,
        });
        await refreshOutbox();

        if (result && result.syncedCount > 0) {
          showSyncToast(
            result.syncedCount === 1
              ? "1 alteração offline sincronizada."
              : `${result.syncedCount} alterações offline sincronizadas.`
          );
          router.refresh();
        }
        return result;
      } finally {
        setIsSyncing(false);
      }
    },
    [isLockedOffline, refreshOutbox, router, showSyncToast, userId]
  );

  const probeConnection = useCallback(async (): Promise<boolean> => {
    if (probeInFlightRef.current) {
      return !isOffline;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setTelemetry((prev) => ({
        ...prev,
        navigatorOnline: false,
        probeReachable: false,
      }));
      return false;
    }

    probeInFlightRef.current = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const startedAt = Date.now();
    try {
      const res = await fetch("/api/health", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (res.ok) {
        const duration = Date.now() - startedAt;
        setTelemetry((prev) => recordRequestSuccess(prev, duration));
        return true;
      }
      setTelemetry((prev) => ({ ...prev, probeReachable: false }));
      return false;
    } catch {
      setTelemetry((prev) => ({ ...prev, probeReachable: false }));
      return false;
    } finally {
      window.clearTimeout(timer);
      probeInFlightRef.current = false;
    }
  }, [isOffline]);

  const appLockExpiresAtRef = useRef<number | null>(appLockExpiresAtMs);
  useEffect(() => {
    appLockExpiresAtRef.current = appLockExpiresAtMs;
  }, [appLockExpiresAtMs]);

  // Initial sync of browser state, SW registration, IndexedDB session meta, and outbox
  useEffect(() => {
    let cancelled = false;

    const collectLoadedStaticUrls = (): string[] => {
      if (typeof performance === "undefined" || typeof window === "undefined") {
        return [];
      }
      try {
        return performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .filter((name) => {
            try {
              const u = new URL(name);
              return (
                u.origin === window.location.origin &&
                u.pathname.startsWith("/_next/static/")
              );
            } catch {
              return false;
            }
          });
      } catch {
        return [];
      }
    };

    const onSwControlling = async () => {
      if (cancelled) return;
      await syncSessionToStorageAndSw(appLockExpiresAtRef.current, false);
      const staticUrls = collectLoadedStaticUrls();
      if (staticUrls.length > 0) {
        await postMessageToServiceWorker({
          type: "CACHE_STATIC_URLS",
          urls: staticUrls,
        });
      }
      if (!cancelled) {
        setSwReady(true);
      }
      // Opportunistically cache the currently open page only if it is not already in
      // Cache Storage (avoiding a duplicate SSR on normal loads), without stamping
      // lastPrewarmAt so the full 2-tier background prewarm still runs.
      if (
        !cancelled &&
        typeof window !== "undefined" &&
        navigator.onLine !== false
      ) {
        const currentPathname = window.location.pathname;
        const currentRoute = `${window.location.pathname}${window.location.search}`;
        if (currentPathname && currentPathname !== "/offline") {
          const existingCached = await listCachedRoutesFromCacheStorage(userId);
          if (!cancelled && !existingCached.includes(currentPathname)) {
            void prewarmOfflineRoutes({
              routes: [currentRoute],
              userId,
              concurrency: 1,
              markComplete: false,
            }).then(() => {
              if (!cancelled) {
                void refreshCacheStats();
              }
            });
          }
        }
      }
    };

    queueMicrotask(() => {
      if (cancelled) return;
      const onlineNow =
        typeof navigator !== "undefined" ? navigator.onLine : true;
      setTelemetry(
        createInitialNetworkTelemetry(onlineNow, readBrowserConnectionHint())
      );
      void syncSessionToStorageAndSw(appLockExpiresAtRef.current, false);
      void refreshOutbox();
      void refreshCacheStats();
    });

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const handleControllerChange = () => {
        lastSyncedSessionKeyRef.current = null;
        void onSwControlling();
      };
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        handleControllerChange
      );

      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(() => navigator.serviceWorker.ready)
        .then(() => {
          if (!cancelled && navigator.serviceWorker.controller) {
            void onSwControlling();
          }
        })
        .catch(() => {
          // Ignore SW registration failures in unsupported contexts
        });

      const handleSwMessage = (event: MessageEvent) => {
        if (event.data?.type === "TRIGGER_OUTBOX_SYNC") {
          void triggerSync();
        }
      };
      navigator.serviceWorker.addEventListener("message", handleSwMessage);

      return () => {
        cancelled = true;
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          handleControllerChange
        );
        navigator.serviceWorker.removeEventListener(
          "message",
          handleSwMessage
        );
      };
    }

    return () => {
      cancelled = true;
    };
  }, [
    refreshCacheStats,
    refreshOutbox,
    syncSessionToStorageAndSw,
    triggerSync,
    userId,
  ]);

  // Global capture-phase click interceptor: while offline, route ALL internal links
  // (including Next.js <Link> inside widgets/cards) through document navigation so the
  // Service Worker serves cached HTML cleanly instead of triggering a failing RSC fetch.
  useEffect(() => {
    function handleCaptureClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const offlineNow =
        isOffline ||
        (typeof navigator !== "undefined" && navigator.onLine === false);
      if (!offlineNow) return;

      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#")) return;

      try {
        const resolved = new URL(anchor.href, window.location.href);
        if (resolved.origin !== window.location.origin) return;
        const currentFull = `${window.location.pathname}${window.location.search}`;
        const nextFull = `${resolved.pathname}${resolved.search}`;
        if (currentFull === nextFull) return;

        event.preventDefault();
        event.stopPropagation();
        window.location.assign(resolved.href);
      } catch {
        // Ignore malformed hrefs
      }
    }

    document.addEventListener("click", handleCaptureClick, { capture: true });
    return () => {
      document.removeEventListener("click", handleCaptureClick, {
        capture: true,
      });
    };
  }, [isOffline]);

  // Keep SW informed when slow-mode or lock context changes (deduplicated)
  useEffect(() => {
    void syncSessionToStorageAndSw(appLockExpiresAtMs, isSlow, {
      skipIdbWrite: true,
    });
  }, [appLockExpiresAtMs, isSlow, syncSessionToStorageAndSw]);

  // Listen to browser online/offline, Network Information API, fetch telemetry, and outbox changes
  useEffect(() => {
    function handleOnline() {
      setTelemetry((prev) => ({
        ...prev,
        navigatorOnline: true,
        probeReachable: null,
        connectionHint: readBrowserConnectionHint(),
      }));
      void probeConnection().then((reachable) => {
        if (reachable) {
          void triggerSync();
        }
      });
    }

    function handleOffline() {
      setTelemetry((prev) => ({
        ...prev,
        navigatorOnline: false,
        probeReachable: false,
      }));
    }

    function handleConnectionChange() {
      setTelemetry((prev) => ({
        ...prev,
        connectionHint: readBrowserConnectionHint(),
      }));
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        if (appLockEnabled) {
          setNowTickMs(Date.now());
        }
        if (navigator.onLine) {
          void triggerSync();
        }
      }
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const conn = (
      navigator as Navigator & { connection?: NetworkInformationLike }
    ).connection;
    conn?.addEventListener?.("change", handleConnectionChange);

    const unsubscribeTelemetry = subscribeFetchTelemetry((event) => {
      if (event.type === "success") {
        setTelemetry((prev) =>
          recordRequestSuccess(prev, event.durationMs ?? 0)
        );
      } else if (event.type === "timeout") {
        setTelemetry((prev) => recordRequestFailure(prev, "timeout"));
      } else if (event.type === "network") {
        setTelemetry((prev) => recordRequestFailure(prev, "network"));
        void probeConnection();
      } else if (event.type === "app_locked") {
        sessionUpdatedAtMsRef.current = Date.now();
        setAppLockExpiresAtMs(0);
        void syncSessionToStorageAndSw(0, false);
      } else if (event.type === "unauthorized") {
        void purgeServiceWorkerUserCaches(userId);
        void clearAllUserOfflineRecords(userId);
      }
    });

    const unsubscribeOutbox = subscribeOutboxChanged(() => {
      void refreshOutbox();
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      conn?.removeEventListener?.("change", handleConnectionChange);
      unsubscribeTelemetry();
      unsubscribeOutbox();
    };
  }, [
    appLockEnabled,
    probeConnection,
    refreshOutbox,
    syncSessionToStorageAndSw,
    triggerSync,
    userId,
  ]);

  // App Lock offline expiration timer (fail-closed)
  useEffect(() => {
    if (!appLockEnabled) return;
    const intervalId = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(intervalId);
  }, [appLockEnabled]);

  // If App Lock expired while offline and connectivity returns, redirect immediately to /unlock
  useEffect(() => {
    if (
      appLockEnabled &&
      !isOffline &&
      typeof appLockExpiresAtMs === "number" &&
      appLockExpiresAtMs > 0 &&
      nowTickMs >= appLockExpiresAtMs
    ) {
      const target = `${window.location.pathname}${window.location.search}`;
      const nextParam =
        target && target !== "/" ? `?next=${encodeURIComponent(target)}` : "";
      window.location.replace(`/unlock${nextParam}`);
    }
  }, [appLockEnabled, appLockExpiresAtMs, isOffline, nowTickMs]);

  // Lightweight 2-tier background pre-warming of all 13 readable routes when online & idle
  useEffect(() => {
    if (isOffline || isSlow || isLockedOffline || !swReady) return;
    const controller = new AbortController();
    let idleId: number | null = null;

    const runPrewarm = () => {
      if (controller.signal.aborted) return;
      const currentPathname =
        typeof window !== "undefined" ? window.location.pathname : "";
      void maybeRunBackgroundPrewarm({
        userId,
        isOnline: !isOffline,
        isLockedOffline,
        connectionHint: readBrowserConnectionHint(),
        skipRoutes: currentPathname ? [currentPathname] : undefined,
        signal: controller.signal,
      }).then((warmed) => {
        if (warmed.length > 0) {
          void refreshCacheStats();
        }
      });
    };

    const timerId = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(runPrewarm, { timeout: 5000 });
      } else {
        runPrewarm();
      }
    }, 3500);

    return () => {
      window.clearTimeout(timerId);
      if (
        idleId !== null &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleId);
      }
      controller.abort();
    };
  }, [isLockedOffline, isOffline, isSlow, refreshCacheStats, swReady, userId]);

  // Clean up toast timer on unmount
  useEffect(() => {
    return () => {
      if (syncToastTimerRef.current !== null) {
        window.clearTimeout(syncToastTimerRef.current);
      }
    };
  }, []);

  const enqueueOfflineMutation = useCallback(
    async (input: EnqueueOfflineMutationInput): Promise<OfflineMutationItem> => {
      const item = createOutboxItem({
        userId,
        ...input,
      });
      await enqueueMutation(item);
      emitOutboxChanged();
      await refreshOutbox();
      void requestBackgroundOutboxSync();
      return item;
    },
    [refreshOutbox, userId]
  );

  const retryOutboxItem = useCallback(
    async (id: string) => {
      const item = outboxItems.find((entry) => entry.id === id);
      if (!item) return;
      await updateMutation({
        ...item,
        status: "PENDING",
        attempts: 0,
        nextRetryAt: null,
        lastError: null,
      });
      emitOutboxChanged();
      await refreshOutbox();
      await triggerSync({ includeFailed: true });
    },
    [outboxItems, refreshOutbox, triggerSync]
  );

  const discardOutboxItem = useCallback(
    async (id: string) => {
      await removeMutation(id);
      emitOutboxChanged();
      await refreshOutbox();
    },
    [refreshOutbox]
  );

  const prewarmNow = useCallback(async () => {
    if (isOffline || isLockedOffline) return [];
    const warmed = await prewarmOfflineRoutes({
      routes: FULL_PREWARM_ROUTES,
      onProgress: (progress) => {
        setPrewarmProgress(
          progress.completed < progress.total ? progress : null
        );
      },
    });
    setPrewarmProgress(null);
    await refreshCacheStats();
    return warmed;
  }, [isLockedOffline, isOffline, refreshCacheStats]);

  const clearOfflineData = useCallback(
    async (options?: { includeOutbox?: boolean }) => {
      const includeOutbox = options?.includeOutbox ?? false;
      await purgeServiceWorkerUserCaches(userId);
      if (includeOutbox) {
        await clearAllUserOfflineRecords(userId);
      } else {
        const { deleteSnapshotsForUser, deleteMetaValue } = await import(
          "@/lib/offline/db"
        );
        await Promise.all([
          deleteSnapshotsForUser(userId),
          deleteMetaValue("prewarm"),
        ]);
      }
      await refreshOutbox();
      await refreshCacheStats();
    },
    [refreshCacheStats, refreshOutbox, userId]
  );

  const purgeForSignOut = useCallback(async () => {
    await Promise.all([
      purgeServiceWorkerUserCaches(userId),
      purgeEntireOfflineStore(),
    ]);
  }, [userId]);

  const counts = useMemo(
    () => summarizeOutboxCounts(outboxItems),
    [outboxItems]
  );

  const contextValue = useMemo<NetworkStatusContextValue>(
    () => ({
      userId,
      status,
      isOffline,
      isSlow,
      isSyncing,
      isLockedOffline,
      swReady,
      outboxItems,
      pendingCount: counts.pending + counts.syncing,
      conflictCount: counts.conflicts,
      failedCount: counts.failed,
      cachedRoutes,
      lastPrewarmAt,
      prewarmProgress,
      outboxDrawerOpen,
      setOutboxDrawerOpen,
      enqueueOfflineMutation,
      retryOutboxItem,
      discardOutboxItem,
      triggerSync,
      probeConnection,
      prewarmNow,
      clearOfflineData,
      purgeForSignOut,
      updateAppLockExpiration,
    }),
    [
      userId,
      status,
      isOffline,
      isSlow,
      isSyncing,
      isLockedOffline,
      swReady,
      outboxItems,
      counts.pending,
      counts.syncing,
      counts.conflicts,
      counts.failed,
      cachedRoutes,
      lastPrewarmAt,
      prewarmProgress,
      outboxDrawerOpen,
      enqueueOfflineMutation,
      retryOutboxItem,
      discardOutboxItem,
      triggerSync,
      probeConnection,
      prewarmNow,
      clearOfflineData,
      purgeForSignOut,
      updateAppLockExpiration,
    ]
  );

  return (
    <NetworkStatusContext.Provider value={contextValue}>
      {isLockedOffline ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Aplicativo bloqueado offline"
          className="fixed inset-0 z-[90] flex min-h-dvh flex-col items-center justify-center bg-[var(--background)] px-6 text-center dark:bg-slate-950"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/60">
              <RupeesLogo className="h-9 w-9" />
            </div>
            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <Lock className="h-3.5 w-3.5" />
              <span>Tempo de desbloqueio expirado</span>
            </div>
            <h1 className="mt-3 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Aplicativo bloqueado offline
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              Por segurança, seus dados financeiros foram ocultados após o tempo
              de inatividade. Reconecte-se à internet para desbloquear com PIN
              ou biometria.
            </p>
            <button
              type="button"
              onClick={() => {
                void probeConnection().then((ok) => {
                  if (ok) {
                    const target = `${window.location.pathname}${window.location.search}`;
                    const nextParam =
                      target && target !== "/"
                        ? `?next=${encodeURIComponent(target)}`
                        : "";
                    window.location.replace(`/unlock${nextParam}`);
                  }
                });
              }}
              className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-xs font-semibold text-white transition-colors hover:bg-brand-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Verificar conexão e desbloquear
            </button>
          </div>
        </div>
      ) : (
        children
      )}

      {/* Brief floating toast after offline outbox sync */}
      {syncToast && !isLockedOffline && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-[62] flex w-full max-w-[calc(100vw-1.5rem)] -translate-x-1/2 justify-center lg:bottom-6"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-2xl border border-emerald-700/70 bg-slate-900/95 px-3.5 py-2 text-xs text-slate-100 shadow-lg backdrop-blur-md">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="font-medium">{syncToast}</span>
            <button
              type="button"
              onClick={() => setSyncToast(null)}
              aria-label="Fechar aviso de sincronização"
              className="rounded-md p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </NetworkStatusContext.Provider>
  );
}

export function useNetworkStatus(): NetworkStatusContextValue {
  return useContext(NetworkStatusContext);
}
