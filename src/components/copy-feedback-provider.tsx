"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { useToast } from "@/components/ui/toast-provider";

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

export function CopyFeedbackProvider({ children }: { children: ReactNode }) {
  const { showToast } = useToast();

  const notifyCopied = useCallback(
    ({ copiedText, label }: { copiedText: string; label?: string }) => {
      showToast({
        channel: "copy",
        kind: "success",
        title: "Copiado",
        detail: copiedText,
        srDetail: label,
        monoDetail: true,
        durationMs: 1800,
        dismissible: false,
      });
    },
    [showToast]
  );

  const notifyCopyError = useCallback(() => {
    showToast({
      channel: "copy",
      kind: "error",
      title: "Não foi possível copiar o valor",
      durationMs: 2200,
      dismissible: false,
    });
  }, [showToast]);

  const value = useMemo<CopyFeedbackContextValue>(
    () => ({ notifyCopied, notifyCopyError }),
    [notifyCopied, notifyCopyError]
  );

  return (
    <CopyFeedbackContext.Provider value={value}>
      {children}
    </CopyFeedbackContext.Provider>
  );
}

export function useCopyFeedback(): CopyFeedbackContextValue {
  return useContext(CopyFeedbackContext);
}
