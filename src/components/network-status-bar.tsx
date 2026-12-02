"use client";

import {
  AlertTriangle,
  CloudUpload,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useNetworkStatus } from "@/components/network-status-provider";
import { formatCachedTimestampPtBR } from "@/lib/offline/network-state";
import { cn } from "@/lib/utils";

/**
 * Compact, single-row mobile-first connectivity and offline sync banner.
 * Stays completely hidden when online with zero pending/conflicting outbox items.
 */
export function NetworkStatusBar() {
  const {
    isOffline,
    isSlow,
    isSyncing,
    pendingCount,
    conflictCount,
    failedCount,
    lastPrewarmAt,
    setOutboxDrawerOpen,
    triggerSync,
    probeConnection,
  } = useNetworkStatus();

  const totalAttention = pendingCount + conflictCount + failedCount;
  const shouldShow = isOffline || isSlow || isSyncing || totalAttention > 0;

  if (!shouldShow) {
    return null;
  }

  const cachedLabel = formatCachedTimestampPtBR(lastPrewarmAt);

  const variant: "conflict" | "offline" | "syncing" | "slow" | "pending" =
    conflictCount > 0 || failedCount > 0
      ? "conflict"
      : isSyncing
        ? "syncing"
        : isOffline
          ? "offline"
          : isSlow
            ? "slow"
            : "pending";

  const barClass = cn(
    "mb-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium shadow-2xs transition-colors",
    variant === "conflict" &&
      "border-rose-200 bg-rose-50/95 text-rose-800 dark:border-rose-900/80 dark:bg-rose-950/50 dark:text-rose-200",
    variant === "offline" &&
      "border-amber-200 bg-amber-50/95 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200",
    variant === "slow" &&
      "border-amber-200/80 bg-amber-50/75 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
    variant === "syncing" &&
      "border-brand-200 bg-brand-50/90 text-brand-800 dark:border-brand-900/70 dark:bg-brand-950/50 dark:text-brand-200",
    variant === "pending" &&
      "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
  );

  return (
    <div role="status" aria-live="polite" className={barClass}>
      <div className="flex min-w-0 items-center gap-2">
        {variant === "conflict" ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        ) : variant === "offline" ? (
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
        ) : variant === "syncing" ? (
          <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
        ) : variant === "slow" ? (
          <Wifi className="h-3.5 w-3.5 shrink-0 opacity-75" />
        ) : (
          <CloudUpload className="h-3.5 w-3.5 shrink-0" />
        )}

        <span className="truncate">
          {variant === "conflict" &&
            (conflictCount + failedCount === 1
              ? "1 alteração offline precisa de atenção"
              : `${conflictCount + failedCount} alterações offline precisam de atenção`)}
          {variant === "syncing" &&
            (pendingCount === 1
              ? "Sincronizando 1 alteração..."
              : `Sincronizando ${pendingCount || totalAttention} alterações...`)}
          {variant === "offline" &&
            (cachedLabel
              ? `Sem internet · Cache ${cachedLabel}`
              : "Sem internet · Modo offline")}
          {variant === "slow" && "Conexão instável · Usando cache quando possível"}
          {variant === "pending" &&
            (pendingCount === 1
              ? "1 alteração pronta para enviar"
              : `${pendingCount} alterações prontas para enviar`)}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {totalAttention > 0 && (
          <button
            type="button"
            onClick={() => setOutboxDrawerOpen(true)}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors",
              variant === "conflict"
                ? "bg-rose-600 text-white hover:bg-rose-700"
                : "bg-slate-900/10 text-current hover:bg-slate-900/15 dark:bg-white/10 dark:hover:bg-white/15"
            )}
          >
            <span>
              {totalAttention === 1
                ? "1 pendente"
                : `${totalAttention} pendentes`}
            </span>
          </button>
        )}

        {!isOffline && totalAttention > 0 && !isSyncing && (
          <button
            type="button"
            onClick={() => void triggerSync({ includeFailed: true })}
            title="Sincronizar agora"
            aria-label="Sincronizar agora"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-slate-900/10 text-current transition-colors hover:bg-slate-900/15 dark:bg-white/10 dark:hover:bg-white/15"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        )}

        {isOffline && (
          <button
            type="button"
            onClick={() => void probeConnection()}
            title="Verificar conexão"
            aria-label="Verificar conexão"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-slate-900/10 text-current transition-colors hover:bg-slate-900/15 dark:bg-white/10 dark:hover:bg-white/15"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
