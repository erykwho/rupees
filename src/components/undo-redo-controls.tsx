"use client";

import { Loader2, Redo2, Undo2 } from "lucide-react";
import { buildUndoRedoEntrySummary } from "@/lib/domain/audit";
import { useNetworkStatus } from "@/components/network-status-provider";
import { usePrivacy } from "@/components/privacy-provider";
import { useUndoRedo } from "@/components/undo-redo-provider";
import { cn } from "@/lib/utils";

interface UndoRedoControlsProps {
  variant?: "compact" | "sidebar";
  stacked?: boolean;
  className?: string;
}

export function UndoRedoControls({
  variant = "compact",
  stacked = false,
  className,
}: UndoRedoControlsProps) {
  const { isPrivate } = usePrivacy();
  const { isOffline } = useNetworkStatus();
  const {
    undoCount,
    redoCount,
    nextUndo,
    nextRedo,
    canUndo,
    canRedo,
    pendingAction,
    undo,
    redo,
  } = useUndoRedo();

  const undoDisabled = !canUndo || isOffline;
  const redoDisabled = !canRedo || isOffline;

  const undoTitle = isOffline
    ? "Desfazer indisponível sem internet"
    : nextUndo
      ? nextUndo.canRevert
        ? `Desfazer: ${buildUndoRedoEntrySummary("undo", nextUndo, isPrivate)} (Ctrl+Z)`
        : `Não é possível desfazer: ${nextUndo.cannotRevertReason ?? "ação bloqueada"}`
      : "Nada para desfazer nesta sessão (Ctrl+Z)";

  const redoTitle = isOffline
    ? "Refazer indisponível sem internet"
    : nextRedo
      ? nextRedo.canRevert
        ? `Refazer: ${buildUndoRedoEntrySummary("redo", nextRedo, isPrivate)} (Ctrl+Shift+Z)`
        : `Não é possível refazer: ${nextRedo.cannotRevertReason ?? "ação bloqueada"}`
      : "Nada para refazer nesta sessão (Ctrl+Shift+Z)";

  if (variant === "sidebar") {
    return (
      <div
        role="group"
        aria-label="Desfazer e refazer alterações"
        className={cn("grid grid-cols-2 gap-1.5", className)}
      >
        <button
          type="button"
          onClick={() => void undo()}
          disabled={undoDisabled}
          title={undoTitle}
          aria-label={undoTitle}
          className={cn(
            "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors",
            undoDisabled
              ? "cursor-not-allowed border-slate-200/70 bg-slate-50/50 text-slate-400 opacity-50 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-600"
              : "border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-brand-300 hover:bg-brand-50/60 hover:text-brand-800 dark:border-slate-700/90 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-brand-700 dark:hover:bg-brand-950/50 dark:hover:text-brand-300"
          )}
        >
          {pendingAction === "undo" ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <Undo2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">Desfazer</span>
          {undoCount > 1 && (
            <span className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-brand-700 dark:bg-brand-950 dark:text-brand-300">
              {undoCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void redo()}
          disabled={redoDisabled}
          title={redoTitle}
          aria-label={redoTitle}
          className={cn(
            "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors",
            redoDisabled
              ? "cursor-not-allowed border-slate-200/70 bg-slate-50/50 text-slate-400 opacity-50 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-600"
              : "border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-brand-300 hover:bg-brand-50/60 hover:text-brand-800 dark:border-slate-700/90 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-brand-700 dark:hover:bg-brand-950/50 dark:hover:text-brand-300"
          )}
        >
          {pendingAction === "redo" ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <Redo2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">Refazer</span>
          {redoCount > 1 && (
            <span className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-brand-700 dark:bg-brand-950 dark:text-brand-300">
              {redoCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Desfazer e refazer alterações"
      className={cn(
        "inline-flex items-center overflow-hidden rounded-lg border border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/50",
        stacked && "flex-col",
        className
      )}
    >
      <button
        type="button"
        onClick={() => void undo()}
        disabled={undoDisabled}
        title={undoTitle}
        aria-label={undoTitle}
        className={cn(
          "relative inline-flex h-8 w-8 items-center justify-center transition-colors",
          undoDisabled
            ? "cursor-not-allowed text-slate-400 opacity-40 dark:text-slate-600"
            : "text-slate-700 hover:bg-brand-50 hover:text-brand-700 active:bg-brand-100 dark:text-slate-200 dark:hover:bg-brand-950/60 dark:hover:text-brand-300"
        )}
      >
        {pendingAction === "undo" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Undo2 className="h-4 w-4" />
        )}
        {!undoDisabled && undoCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-brand-500"
          />
        )}
      </button>

      <span
        aria-hidden="true"
        className={cn(
          "bg-slate-200/90 dark:bg-slate-700/80",
          stacked ? "h-px w-full" : "h-4 w-px"
        )}
      />

      <button
        type="button"
        onClick={() => void redo()}
        disabled={redoDisabled}
        title={redoTitle}
        aria-label={redoTitle}
        className={cn(
          "relative inline-flex h-8 w-8 items-center justify-center transition-colors",
          redoDisabled
            ? "cursor-not-allowed text-slate-400 opacity-40 dark:text-slate-600"
            : "text-slate-700 hover:bg-brand-50 hover:text-brand-700 active:bg-brand-100 dark:text-slate-200 dark:hover:bg-brand-950/60 dark:hover:text-brand-300"
        )}
      >
        {pendingAction === "redo" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Redo2 className="h-4 w-4" />
        )}
        {!redoDisabled && redoCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-brand-500"
          />
        )}
      </button>
    </div>
  );
}
