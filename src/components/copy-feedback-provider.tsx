"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface CopyToastState {
  id: number;
  kind: "success" | "error";
  copiedText?: string;
  label?: string;
}

interface CopyFeedbackContextValue {
  notifyCopied: (payload: { copiedText: string; label?: string }) => void;
  notifyCopyError: () => void;
}

const NOOP_CONTEXT: CopyFeedbackContextValue = {
  notifyCopied: () => {},
  notifyCopyError: () => {},
};

const CopyFeedbackContext =
  createContext<CopyFeedbackContextValue>(NOOP_CONTEXT);

const TOAST_DURATION_MS = 1800;

export function CopyFeedbackProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<CopyToastState | null>(null);
  const timerRef = useRef<number | null>(null);
  const nextIdRef = useRef(1);

  const scheduleDismiss = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setToast(null);
      timerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  const notifyCopied = useCallback(
    ({ copiedText, label }: { copiedText: string; label?: string }) => {
      const id = nextIdRef.current++;
      setToast({ id, kind: "success", copiedText, label });
      scheduleDismiss();
    },
    [scheduleDismiss]
  );

  const notifyCopyError = useCallback(() => {
    const id = nextIdRef.current++;
    setToast({ id, kind: "error" });
    scheduleDismiss();
  }, [scheduleDismiss]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <CopyFeedbackContext.Provider value={{ notifyCopied, notifyCopyError }}>
      {children}

      {/* Floating mobile-first toast positioned above the bottom tab bar and modals */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-[60] flex w-full max-w-[calc(100vw-2rem)] -translate-x-1/2 justify-center lg:bottom-6"
      >
        {toast && (
          <div
            key={toast.id}
            className={cn(
              "inline-flex max-w-full items-center gap-2 rounded-full border px-3.5 py-2 text-xs shadow-lg backdrop-blur-md transition-opacity duration-150",
              toast.kind === "success"
                ? "border-slate-700/80 bg-slate-900/95 text-slate-100 dark:border-slate-700 dark:bg-slate-800/95"
                : "border-rose-600/80 bg-rose-700/95 text-white"
            )}
          >
            {toast.kind === "success" ? (
              <>
                <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.75] text-emerald-400" />
                <span className="shrink-0 font-semibold">Copiado</span>
                <span aria-hidden="true" className="opacity-45">
                  ·
                </span>
                <span className="truncate font-mono font-bold tabular-nums text-white">
                  {toast.copiedText}
                </span>
                {toast.label && (
                  <span className="sr-only"> ({toast.label})</span>
                )}
              </>
            ) : (
              <>
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold">
                  Não foi possível copiar o valor
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </CopyFeedbackContext.Provider>
  );
}

export function useCopyFeedback(): CopyFeedbackContextValue {
  return useContext(CopyFeedbackContext);
}
