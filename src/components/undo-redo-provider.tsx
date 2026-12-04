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
import { AlertCircle, Redo2, Undo2, X } from "lucide-react";
import {
  type AuditEntityTypeKey,
  type UndoRedoEntryDTO,
  type UndoRedoStackResponse,
  type UndoRedoWatermark,
  buildUndoRedoEntrySummary,
} from "@/lib/domain/audit";
import {
  UNDO_VISIBILITY_THROTTLE_MS,
  areUndoStacksEqual,
  emitAuditHistoryApplied,
  readSessionWatermark,
  resolveInitialSessionWatermark,
  shouldIgnoreUndoShortcut,
  subscribeAuditHistoryChanged,
  writeSessionWatermark,
} from "@/lib/undo-history-bus";
import { usePrivacy } from "@/components/privacy-provider";
import { cn } from "@/lib/utils";

type PendingDirection = "undo" | "redo" | null;

interface UndoRedoToastState {
  id: number;
  kind: "success" | "error";
  direction: "undo" | "redo";
  entry?: UndoRedoEntryDTO;
  errorMessage?: string;
}

export interface UndoRedoContextValue {
  undoStack: UndoRedoEntryDTO[];
  redoStack: UndoRedoEntryDTO[];
  undoCount: number;
  redoCount: number;
  nextUndo: UndoRedoEntryDTO | null;
  nextRedo: UndoRedoEntryDTO | null;
  canUndo: boolean;
  canRedo: boolean;
  pendingAction: PendingDirection;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  refreshStack: () => Promise<void>;
}

const NOOP_CONTEXT: UndoRedoContextValue = {
  undoStack: [],
  redoStack: [],
  undoCount: 0,
  redoCount: 0,
  nextUndo: null,
  nextRedo: null,
  canUndo: false,
  canRedo: false,
  pendingAction: null,
  undo: async () => {},
  redo: async () => {},
  refreshStack: async () => {},
};

const UndoRedoContext = createContext<UndoRedoContextValue>(NOOP_CONTEXT);

const TOAST_DURATION_MS = 4500;

interface UndoRedoProviderProps {
  userKey: string;
  serverNowIso?: string;
  children: ReactNode;
}

export function UndoRedoProvider({
  userKey,
  serverNowIso,
  children,
}: UndoRedoProviderProps) {
  const router = useRouter();
  const { isPrivate } = usePrivacy();

  const [undoStack, setUndoStack] = useState<UndoRedoEntryDTO[]>([]);
  const [redoStack, setRedoStack] = useState<UndoRedoEntryDTO[]>([]);
  const [pendingAction, setPendingAction] = useState<PendingDirection>(null);
  const [toast, setToast] = useState<UndoRedoToastState | null>(null);

  const watermarkRef = useRef<UndoRedoWatermark | null>(null);
  const undoStackRef = useRef<UndoRedoEntryDTO[]>([]);
  const redoStackRef = useRef<UndoRedoEntryDTO[]>([]);
  const inFlightRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const lastVisibilitySyncAtRef = useRef(0);
  const needsReconnectRefreshRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const nextToastIdRef = useRef(1);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearToastTimer();
    setToast(null);
  }, [clearToastTimer]);

  const showToast = useCallback(
    (next: Omit<UndoRedoToastState, "id">) => {
      clearToastTimer();
      const id = nextToastIdRef.current++;
      setToast({ ...next, id });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
        toastTimerRef.current = null;
      }, TOAST_DURATION_MS);
    },
    [clearToastTimer]
  );

  const refreshStack = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      needsReconnectRefreshRef.current = true;
      return;
    }

    const seq = ++fetchSeqRef.current;

    if (!watermarkRef.current) {
      watermarkRef.current = readSessionWatermark(userKey);
    }

    const watermark = watermarkRef.current;
    const params = new URLSearchParams();
    if (watermark) {
      params.set("sinceCreatedAt", watermark.createdAt);
      if (watermark.id) {
        params.set("sinceId", watermark.id);
      }
    }

    const query = params.toString();
    const url = query
      ? `/api/events/undo-stack?${query}`
      : "/api/events/undo-stack";

    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as UndoRedoStackResponse;
      if (seq !== fetchSeqRef.current) return;

      lastVisibilitySyncAtRef.current = Date.now();
      needsReconnectRefreshRef.current = false;

      if (!watermarkRef.current && data.watermark) {
        watermarkRef.current = data.watermark;
        writeSessionWatermark(userKey, data.watermark);
      }

      const nextUndoStack = Array.isArray(data.undoStack) ? data.undoStack : [];
      const nextRedoStack = Array.isArray(data.redoStack) ? data.redoStack : [];

      if (!areUndoStacksEqual(undoStackRef.current, nextUndoStack)) {
        undoStackRef.current = nextUndoStack;
        setUndoStack(nextUndoStack);
      }
      if (!areUndoStacksEqual(redoStackRef.current, nextRedoStack)) {
        redoStackRef.current = nextRedoStack;
        setRedoStack(nextRedoStack);
      }
    } catch {
      // Ignore transient network errors when syncing session stack
    }
  }, [userKey]);

  const executeStep = useCallback(
    async (direction: "undo" | "redo") => {
      if (inFlightRef.current) return;

      const targetStack =
        direction === "undo" ? undoStackRef.current : redoStackRef.current;
      const target =
        targetStack.length > 0 ? targetStack[targetStack.length - 1] : null;
      if (!target) return;

      if (!target.canRevert) {
        showToast({
          kind: "error",
          direction,
          errorMessage:
            target.cannotRevertReason ??
            (direction === "undo"
              ? "Esta ação não pode ser desfeita no momento."
              : "Esta ação não pode ser refeita no momento."),
        });
        return;
      }

      inFlightRef.current = true;
      setPendingAction(direction);

      try {
        const res = await fetch(`/api/events/${target.id}/revert`, {
          method: "POST",
        });

        const payload = (await res.json().catch(() => null)) as {
          reverted?: boolean;
          revertEventId?: string;
          entityType?: AuditEntityTypeKey;
          error?: string;
        } | null;

        if (!res.ok) {
          showToast({
            kind: "error",
            direction,
            errorMessage:
              payload?.error ??
              (direction === "undo"
                ? "Não foi possível desfazer a última alteração."
                : "Não foi possível refazer a alteração."),
          });
          await refreshStack();
          return;
        }

        await refreshStack();

        emitAuditHistoryApplied({
          direction,
          entityType: payload?.entityType ?? target.entityType,
          revertEventId: payload?.revertEventId ?? target.id,
        });
        router.refresh();

        showToast({
          kind: "success",
          direction,
          entry: target,
        });
      } catch {
        showToast({
          kind: "error",
          direction,
          errorMessage:
            direction === "undo"
              ? "Erro de conexão ao desfazer alteração."
              : "Erro de conexão ao refazer alteração.",
        });
      } finally {
        inFlightRef.current = false;
        setPendingAction(null);
      }
    },
    [refreshStack, router, showToast]
  );

  const undo = useCallback(() => executeStep("undo"), [executeStep]);
  const redo = useCallback(() => executeStep("redo"), [executeStep]);

  // Initial watermark setup + bus subscription + throttled visibility & reconnect resync
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const stored = readSessionWatermark(userKey);
      const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine !== false : true;
      const resolved = resolveInitialSessionWatermark({
        storedWatermark: stored,
        serverNowIso,
        isOnline,
      });

      watermarkRef.current = resolved.watermark;
      if (resolved.shouldPersist) {
        writeSessionWatermark(userKey, resolved.watermark);
      }
      needsReconnectRefreshRef.current = resolved.needsReconnectRefresh;

      if (resolved.shouldSkipMountFetch) {
        lastVisibilitySyncAtRef.current = Date.now();
        return;
      }

      void refreshStack();
    });

    const unsubscribe = subscribeAuditHistoryChanged(() => {
      void refreshStack();
    });

    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (!watermarkRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }
      const now = Date.now();
      if (now - lastVisibilitySyncAtRef.current < UNDO_VISIBILITY_THROTTLE_MS) {
        return;
      }
      lastVisibilitySyncAtRef.current = now;
      void refreshStack();
    }

    function handleOnline() {
      if (needsReconnectRefreshRef.current) {
        needsReconnectRefreshRef.current = false;
        void refreshStack();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);
    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
      clearToastTimer();
    };
  }, [clearToastTimer, refreshStack, serverNowIso, userKey]);

  // Desktop keyboard shortcuts: Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z or Ctrl+Y (Redo)
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey) return;
      const isModifier = event.metaKey || event.ctrlKey;
      if (!isModifier) return;

      const key = event.key.toLowerCase();
      const isUndoShortcut = key === "z" && !event.shiftKey;
      const isRedoShortcut =
        (key === "z" && event.shiftKey) || (key === "y" && event.ctrlKey && !event.metaKey);

      if (!isUndoShortcut && !isRedoShortcut) return;

      const hasOpenModal = Boolean(
        document.querySelector('[role="dialog"][aria-modal="true"]')
      );
      if (
        shouldIgnoreUndoShortcut(
          event.target,
          document.activeElement,
          hasOpenModal
        )
      ) {
        return;
      }

      if (isUndoShortcut && undoStackRef.current.length > 0) {
        event.preventDefault();
        void executeStep("undo");
      } else if (isRedoShortcut && redoStackRef.current.length > 0) {
        event.preventDefault();
        void executeStep("redo");
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [executeStep]);

  const nextUndo =
    undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
  const nextRedo =
    redoStack.length > 0 ? redoStack[redoStack.length - 1] : null;

  const canUndo = Boolean(nextUndo && nextUndo.canRevert && !pendingAction);
  const canRedo = Boolean(nextRedo && nextRedo.canRevert && !pendingAction);

  const contextValue = useMemo<UndoRedoContextValue>(
    () => ({
      undoStack,
      redoStack,
      undoCount: undoStack.length,
      redoCount: redoStack.length,
      nextUndo,
      nextRedo,
      canUndo,
      canRedo,
      pendingAction,
      undo,
      redo,
      refreshStack,
    }),
    [
      undoStack,
      redoStack,
      nextUndo,
      nextRedo,
      canUndo,
      canRedo,
      pendingAction,
      undo,
      redo,
      refreshStack,
    ]
  );

  const toastSummary =
    toast?.kind === "success" && toast.entry
      ? buildUndoRedoEntrySummary(toast.direction, toast.entry, isPrivate)
      : null;

  const oppositeActionAvailable =
    toast?.kind === "success"
      ? toast.direction === "undo"
        ? canRedo
        : canUndo
      : false;

  return (
    <UndoRedoContext.Provider value={contextValue}>
      {children}

      {/* Floating mobile-first Undo/Redo toast positioned above bottom nav */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-[61] flex w-full max-w-[calc(100vw-1.5rem)] -translate-x-1/2 justify-center lg:bottom-6"
      >
        {toast && (
          <div
            key={toast.id}
            className={cn(
              "pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs shadow-lg backdrop-blur-md transition-opacity duration-150 sm:max-w-md",
              toast.kind === "success"
                ? "border-slate-700/80 bg-slate-900/95 text-slate-100 dark:border-slate-700 dark:bg-slate-800/95"
                : "border-rose-600/80 bg-rose-700/95 text-white"
            )}
          >
            {toast.kind === "success" ? (
              <>
                {toast.direction === "undo" ? (
                  <Undo2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <Redo2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                )}
                <span className="shrink-0 font-semibold">
                  {toast.direction === "undo" ? "Desfeito" : "Refeito"}
                </span>
                {toastSummary && (
                  <>
                    <span aria-hidden="true" className="opacity-45">
                      ·
                    </span>
                    <span className="min-w-0 truncate text-slate-200">
                      {toastSummary}
                    </span>
                  </>
                )}
                {oppositeActionAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      void (toast.direction === "undo" ? redo() : undo());
                    }}
                    className="ml-1 shrink-0 rounded-lg bg-white/15 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/25"
                  >
                    {toast.direction === "undo" ? "Refazer" : "Desfazer"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={dismissToast}
                  aria-label="Fechar aviso"
                  className="shrink-0 rounded-md p-0.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <>
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 flex-1 font-medium">
                  {toast.errorMessage}
                </span>
                <button
                  type="button"
                  onClick={dismissToast}
                  aria-label="Fechar aviso"
                  className="shrink-0 rounded-md p-0.5 text-rose-100 transition-colors hover:bg-white/15 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </UndoRedoContext.Provider>
  );
}

export function useUndoRedo(): UndoRedoContextValue {
  return useContext(UndoRedoContext);
}
