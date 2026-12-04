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
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Info,
  Redo2,
  Undo2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastKind = "success" | "error" | "info" | "undo";
export type ToastChannel = "copy" | "undo" | "sync" | "mutation";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ShowToastOptions {
  channel?: ToastChannel;
  kind: ToastKind;
  title: string;
  detail?: string;
  srDetail?: string;
  monoDetail?: boolean;
  undoDirection?: "undo" | "redo";
  action?: ToastAction;
  durationMs?: number;
  dismissible?: boolean;
}

interface ToastItem extends ShowToastOptions {
  id: number;
}

interface ToastContextValue {
  showToast: (options: ShowToastOptions) => number;
  dismissToast: (id: number) => void;
  setSuppressed: (suppressed: boolean) => void;
}

const NOOP_CONTEXT: ToastContextValue = {
  showToast: () => 0,
  dismissToast: () => {},
  setSuppressed: () => {},
};

const ToastContext = createContext<ToastContextValue>(NOOP_CONTEXT);

const DEFAULT_DURATIONS: Record<ToastChannel, number> = {
  copy: 1800,
  undo: 4500,
  sync: 3500,
  mutation: 3500,
};

const MAX_VISIBLE_TOASTS = 2;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [suppressed, setSuppressedState] = useState(false);

  const suppressedRef = useRef(false);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const clearTimer = useCallback((id: number) => {
    const handle = timersRef.current.get(id);
    if (handle !== undefined) {
      window.clearTimeout(handle);
      timersRef.current.delete(id);
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const handle of timersRef.current.values()) {
      window.clearTimeout(handle);
    }
    timersRef.current.clear();
  }, []);

  const dismissToast = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer]
  );

  const setSuppressed = useCallback(
    (next: boolean) => {
      suppressedRef.current = next;
      setSuppressedState(next);
      if (next) {
        clearAllTimers();
        setToasts([]);
      }
    },
    [clearAllTimers]
  );

  const showToast = useCallback(
    (options: ShowToastOptions): number => {
      if (suppressedRef.current) return 0;

      const id = nextIdRef.current++;
      const channel = options.channel ?? "mutation";
      const durationMs =
        options.durationMs ??
        (options.kind === "error" && !options.channel
          ? 5000
          : DEFAULT_DURATIONS[channel]);

      setToasts((prev) => {
        // Deduplicate by channel so rapid events replace the same channel slot
        const replaced = options.channel
          ? prev.filter((item) => {
              if (item.channel === options.channel) {
                clearTimer(item.id);
                return false;
              }
              return true;
            })
          : prev;

        const nextList = [...replaced, { ...options, id }];
        if (nextList.length > MAX_VISIBLE_TOASTS) {
          const evicted = nextList.slice(
            0,
            nextList.length - MAX_VISIBLE_TOASTS
          );
          for (const item of evicted) {
            clearTimer(item.id);
          }
          return nextList.slice(-MAX_VISIBLE_TOASTS);
        }
        return nextList;
      });

      if (durationMs > 0 && typeof window !== "undefined") {
        const handle = window.setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((item) => item.id !== id));
        }, durationMs);
        timersRef.current.set(id, handle);
      }

      return id;
    },
    [clearTimer]
  );

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers]);

  const contextValue = useMemo<ToastContextValue>(
    () => ({ showToast, dismissToast, setSuppressed }),
    [showToast, dismissToast, setSuppressed]
  );

  const politeToasts = toasts.filter((t) => t.kind !== "error");
  const assertiveToasts = toasts.filter((t) => t.kind === "error");

  const renderToastCard = (toast: ToastItem) => {
    const isError = toast.kind === "error";
    const isCopy = toast.channel === "copy";
    const dismissible = toast.dismissible ?? !isCopy;

    return (
      <div
        key={toast.id}
        className={cn(
          "pointer-events-auto inline-flex max-w-full items-center gap-2 border px-3.5 py-2 text-xs shadow-lg backdrop-blur-md transition-opacity duration-150 sm:max-w-md",
          isCopy ? "rounded-full" : "rounded-2xl",
          isError
            ? "border-rose-600/80 bg-rose-700/95 text-white"
            : toast.channel === "sync"
              ? "border-emerald-700/70 bg-slate-900/95 text-slate-100"
              : "border-slate-700/80 bg-slate-900/95 text-slate-100 dark:border-slate-700 dark:bg-slate-800/95"
        )}
      >
        {isError ? (
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        ) : toast.kind === "undo" ? (
          toast.undoDirection === "redo" ? (
            <Redo2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          ) : (
            <Undo2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          )
        ) : toast.kind === "info" ? (
          <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />
        ) : isCopy ? (
          <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.75] text-emerald-400" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        )}

        <span
          className={cn(
            "font-semibold",
            toast.detail ? "shrink-0" : "min-w-0 flex-1"
          )}
        >
          {toast.title}
        </span>

        {toast.detail && (
          <>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span
              className={cn(
                "min-w-0 truncate",
                toast.monoDetail
                  ? "font-mono font-bold tabular-nums text-white"
                  : isError
                    ? "text-rose-100"
                    : "text-slate-200"
              )}
            >
              {toast.detail}
            </span>
          </>
        )}

        {toast.srDetail && <span className="sr-only"> ({toast.srDetail})</span>}

        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
            }}
            className="ml-1 shrink-0 rounded-lg bg-white/15 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/25"
          >
            {toast.action.label}
          </button>
        )}

        {dismissible && (
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Fechar aviso"
            className={cn(
              "shrink-0 rounded-md p-0.5 transition-colors",
              isError
                ? "text-rose-100 hover:bg-white/15 hover:text-white"
                : "text-slate-400 hover:bg-white/10 hover:text-white"
            )}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <ToastContext.Provider value={contextValue}>
      {children}

      {!suppressed && (
        <div className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-[65] flex w-full max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-col-reverse items-center gap-2 lg:bottom-6">
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="flex w-full flex-col-reverse items-center gap-2"
          >
            {politeToasts.map(renderToastCard)}
          </div>
          <div
            role="alert"
            aria-live="assertive"
            aria-atomic="true"
            className="flex w-full flex-col-reverse items-center gap-2"
          >
            {assertiveToasts.map(renderToastCard)}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
