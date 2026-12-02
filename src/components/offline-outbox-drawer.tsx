"use client";

import { useEffect } from "react";
import {
  AlertTriangle,
  Clock,
  CloudUpload,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useNetworkStatus } from "@/components/network-status-provider";
import { usePrivacy } from "@/components/privacy-provider";
import { formatCachedTimestampPtBR } from "@/lib/offline/network-state";
import type { OfflineMutationItem, OfflinePillar } from "@/lib/offline/outbox";
import { maskBRL, maskUSD } from "@/lib/privacy";
import { cn } from "@/lib/utils";

const PILLAR_LABELS: Record<OfflinePillar, { label: string; className: string }> =
  {
    TODAY: {
      label: "Hoje",
      className:
        "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
    },
    TOMORROW: {
      label: "Amanhã",
      className:
        "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
    LONG_TERM: {
      label: "Longo Prazo",
      className:
        "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
  };

function formatMutationAmount(
  item: OfflineMutationItem,
  isPrivate: boolean
): string | null {
  if (typeof item.displayMeta.amountBRL === "number") {
    return maskBRL(item.displayMeta.amountBRL, isPrivate);
  }
  if (typeof item.displayMeta.amountUSD === "number") {
    return maskUSD(item.displayMeta.amountUSD, isPrivate);
  }
  return null;
}

export function OfflineOutboxDrawer() {
  const {
    outboxDrawerOpen,
    setOutboxDrawerOpen,
    outboxItems,
    isOffline,
    isSyncing,
    triggerSync,
    retryOutboxItem,
    discardOutboxItem,
  } = useNetworkStatus();
  const { isPrivate } = usePrivacy();

  useEffect(() => {
    if (!outboxDrawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOutboxDrawerOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [outboxDrawerOpen, setOutboxDrawerOpen]);

  if (!outboxDrawerOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fila de sincronização offline"
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
    >
      <div
        onClick={() => setOutboxDrawerOpen(false)}
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs dark:bg-slate-950/70"
      />

      <div className="relative z-10 flex max-h-[85dvh] w-full flex-col rounded-t-2xl border border-slate-200/90 bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <CloudUpload className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alterações pendentes ({outboxItems.length})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isOffline
                  ? "Serão enviadas automaticamente assim que o sinal voltar."
                  : "Protegidas contra duplicação via chave de idempotência."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOutboxDrawerOpen(false)}
            aria-label="Fechar fila offline"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {outboxItems.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Tudo sincronizado!
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Nenhuma alteração aguardando envio neste dispositivo.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {outboxItems.map((item) => {
                const pillarBadge = PILLAR_LABELS[item.pillar];
                const amountText = formatMutationAmount(item, isPrivate);
                const createdLabel = formatCachedTimestampPtBR(item.createdAt);
                const isProblem =
                  item.status === "CONFLICT" || item.status === "FAILED";

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "rounded-xl border p-3 text-left",
                      isProblem
                        ? "border-rose-200 bg-rose-50/60 dark:border-rose-900/70 dark:bg-rose-950/30"
                        : "border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                              pillarBadge.className
                            )}
                          >
                            {pillarBadge.label}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {item.displayMeta.actionLabel}
                          </span>
                        </div>

                        <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.displayMeta.entityLabel}
                          {amountText && (
                            <span className="ml-1.5 font-mono text-xs font-medium text-slate-600 dark:text-slate-300">
                              · {amountText}
                            </span>
                          )}
                        </p>

                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            {isProblem ? (
                              <AlertTriangle className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                            ) : (
                              <Clock className="h-3 w-3" />
                            )}
                            {item.status === "SYNCING"
                              ? "Sincronizando..."
                              : item.status === "CONFLICT"
                                ? "Conflito no servidor"
                                : item.status === "FAILED"
                                  ? "Falha ao enviar"
                                  : "Aguardando sinal"}
                          </span>
                          {createdLabel && <span>· {createdLabel}</span>}
                          {item.displayMeta.contextLabel && (
                            <span>· {item.displayMeta.contextLabel}</span>
                          )}
                        </div>

                        {item.lastError && (
                          <p className="mt-1.5 rounded-lg bg-rose-100/70 px-2 py-1 text-[11px] text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                            {item.lastError}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {!isOffline && isProblem && (
                          <button
                            type="button"
                            onClick={() => void retryOutboxItem(item.id)}
                            title="Tentar novamente"
                            aria-label="Tentar novamente"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void discardOutboxItem(item.id)}
                          title="Descartar alteração pendente"
                          aria-label="Descartar alteração pendente"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="pb-safe flex items-center justify-between gap-2 border-t border-slate-200/80 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setOutboxDrawerOpen(false)}
            className="h-10 rounded-xl border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Fechar
          </button>

          {outboxItems.length > 0 && (
            <button
              type="button"
              disabled={isOffline || isSyncing}
              onClick={() => void triggerSync({ includeFailed: true })}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-50"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", isSyncing && "animate-spin")}
              />
              {isSyncing ? "Sincronizando..." : "Sincronizar agora"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
