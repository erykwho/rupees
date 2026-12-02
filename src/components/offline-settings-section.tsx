"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  CheckCircle2,
  CloudOff,
  DownloadCloud,
  HardDrive,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useNetworkStatus } from "@/components/network-status-provider";
import {
  OFFLINE_PREWARM_STORAGE_KEY,
  formatCachedTimestampPtBR,
  readOfflinePrewarmEnabled,
  writeOfflinePrewarmEnabled,
} from "@/lib/offline/network-state";
import { FULL_PREWARM_ROUTES } from "@/lib/offline/prewarm";
import { cn } from "@/lib/utils";

const prewarmPrefListeners = new Set<() => void>();

function emitPrewarmPrefChange() {
  prewarmPrefListeners.forEach((listener) => listener());
}

function subscribePrewarmPref(listener: () => void) {
  prewarmPrefListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === OFFLINE_PREWARM_STORAGE_KEY) {
      emitPrewarmPrefChange();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    prewarmPrefListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getClientPrewarmPref(): boolean {
  return readOfflinePrewarmEnabled();
}

function getServerPrewarmPref(): boolean {
  return true;
}

function formatBytesPtBR(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace(".", ",")} MB`;
}

export function OfflineSettingsSection() {
  const {
    status,
    isOffline,
    swReady,
    cachedRoutes,
    lastPrewarmAt,
    prewarmProgress,
    pendingCount,
    conflictCount,
    failedCount,
    setOutboxDrawerOpen,
    prewarmNow,
    clearOfflineData,
  } = useNetworkStatus();

  const prewarmEnabled = useSyncExternalStore(
    subscribePrewarmPref,
    getClientPrewarmPref,
    getServerPrewarmPref
  );

  const [storageUsageBytes, setStorageUsageBytes] = useState<number | null>(
    null
  );
  const [busyAction, setBusyAction] = useState<"prewarm" | "clear" | null>(
    null
  );
  const [confirmClearWithOutbox, setConfirmClearWithOutbox] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const totalPending = pendingCount + conflictCount + failedCount;

  useEffect(() => {
    let cancelled = false;
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.estimate === "function"
    ) {
      navigator.storage
        .estimate()
        .then((estimate) => {
          if (!cancelled && typeof estimate.usage === "number") {
            setStorageUsageBytes(estimate.usage);
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [cachedRoutes.length, lastPrewarmAt]);

  function handleTogglePrewarm() {
    writeOfflinePrewarmEnabled(!prewarmEnabled);
    emitPrewarmPrefChange();
  }

  async function handlePrewarmNow() {
    if (isOffline || busyAction) return;
    setBusyAction("prewarm");
    setFeedback(null);
    try {
      const warmed = await prewarmNow();
      setFeedback(
        warmed.length > 0
          ? `${warmed.length} telas salvas para acesso offline.`
          : "Não foi possível atualizar o cache agora."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleClearOffline(includeOutbox: boolean) {
    if (busyAction) return;
    setBusyAction("clear");
    setConfirmClearWithOutbox(false);
    setFeedback(null);
    try {
      await clearOfflineData({ includeOutbox });
      setFeedback("Cache offline limpo neste dispositivo.");
    } finally {
      setBusyAction(null);
    }
  }

  const lastUpdateLabel = formatCachedTimestampPtBR(lastPrewarmAt);

  return (
    <div className="space-y-3 px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
            {isOffline ? (
              <WifiOff className="h-4 w-4" />
            ) : (
              <DownloadCloud className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Modo offline e cache local
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Consulta e simuladores sem internet + fila de sincronização para o
              dia a dia.
            </p>
          </div>
        </div>

        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
            status === "offline"
              ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
              : status === "slow"
                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
          )}
        >
          {status === "offline"
            ? "Offline"
            : status === "slow"
              ? "Rede lenta"
              : "Online"}
        </span>
      </div>

      {/* Compact status metrics */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
            Telas salvas
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
            {cachedRoutes.length}/{FULL_PREWARM_ROUTES.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
            Pendentes
          </p>
          <button
            type="button"
            onClick={() => setOutboxDrawerOpen(true)}
            className="mt-0.5 text-left text-sm font-bold text-brand-700 underline-offset-2 hover:underline dark:text-brand-400"
          >
            {totalPending}
          </button>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
            <HardDrive className="h-3 w-3" />
            Uso local
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
            {formatBytesPtBR(storageUsageBytes)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          {swReady ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <CloudOff className="h-3.5 w-3.5 text-slate-400" />
          )}
          {swReady
            ? "Service Worker ativo"
            : "Service Worker aguardando ativação"}
        </span>
        <span>
          {lastUpdateLabel
            ? `Última sincronização: ${lastUpdateLabel}`
            : "Sincronizando em segundo plano"}
        </span>
      </div>

      {/* Auto pre-warming toggle */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/30">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Pré-carregar todas as telas automaticamente
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Salva em segundo plano as {FULL_PREWARM_ROUTES.length} telas do app
            ao abrir no Wi-Fi/4G, começando pelos pilares principais.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={prewarmEnabled}
          aria-label="Pré-carregar todas as telas automaticamente"
          onClick={handleTogglePrewarm}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
            prewarmEnabled
              ? "bg-brand-600 dark:bg-brand-500"
              : "bg-slate-200 dark:bg-slate-700"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform",
              prewarmEnabled ? "translate-x-5" : "translate-x-0"
            )}
          />
        </button>
      </div>

      {/* Progress bar during manual prewarm */}
      {prewarmProgress && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
            <span>Salvando {prewarmProgress.currentRoute || "telas"}...</span>
            <span>
              {prewarmProgress.completed}/{prewarmProgress.total}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-brand-600 transition-all duration-200"
              style={{
                width: `${Math.round(
                  (prewarmProgress.completed / Math.max(1, prewarmProgress.total)) *
                    100
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {feedback && (
        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedback}
        </p>
      )}

      {/* Confirm clear warning if outbox has unsynced items */}
      {confirmClearWithOutbox && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="font-semibold">
            Há {totalPending} alteração(ões) pendente(s) na fila offline.
          </p>
          <p className="mt-1 text-[11px] opacity-90">
            Você pode limpar apenas o cache de leitura (mantendo a fila) ou
            apagar tudo.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleClearOffline(false)}
              className="rounded-lg bg-amber-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
            >
              Limpar só cache
            </button>
            <button
              type="button"
              onClick={() => void handleClearOffline(true)}
              className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
            >
              Limpar tudo (inclui fila)
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearWithOutbox(false)}
              className="rounded-lg border border-amber-300 px-2.5 py-1.5 text-[11px] font-medium hover:bg-amber-100/60 dark:border-amber-800"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          disabled={isOffline || busyAction !== null}
          onClick={() => void handlePrewarmNow()}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-50"
        >
          <RefreshCw
            className={cn(
              "h-3.5 w-3.5",
              busyAction === "prewarm" && "animate-spin"
            )}
          />
          {busyAction === "prewarm"
            ? "Atualizando cache..."
            : "Atualizar cache offline agora"}
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => {
            if (totalPending > 0) {
              setConfirmClearWithOutbox(true);
            } else {
              void handleClearOffline(false);
            }
          }}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
          Limpar dados offline
        </button>
      </div>

      {isOffline && (
        <p className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
          <Wifi className="h-3.5 w-3.5 shrink-0" />
          Reconecte-se para atualizar o cache de todas as telas.
        </p>
      )}
    </div>
  );
}
