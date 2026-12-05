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
import { useToast } from "@/components/ui/toast-provider";

type PendingDirection = "undo" | "redo" | null;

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
  const { showToast: pushGlobalToast } = useToast();

  const [undoStack, setUndoStack] = useState<UndoRedoEntryDTO[]>([]);
  const [redoStack, setRedoStack] = useState<UndoRedoEntryDTO[]>([]);
  const [pendingAction, setPendingAction] = useState<PendingDirection>(null);

  const watermarkRef = useRef<UndoRedoWatermark | null>(null);
  const undoStackRef = useRef<UndoRedoEntryDTO[]>([]);
  const redoStackRef = useRef<UndoRedoEntryDTO[]>([]);
  const inFlightRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const lastVisibilitySyncAtRef = useRef(0);
  const needsReconnectRefreshRef = useRef(false);
  const executeStepRef = useRef<(direction: "undo" | "redo") => Promise<void>>(
    async () => {}
  );

  const showUndoToast = useCallback(
    (next: {
      kind: "success" | "error";
      direction: "undo" | "redo";
      entry?: UndoRedoEntryDTO;
      errorMessage?: string;
    }) => {
      if (next.kind === "error") {
        pushGlobalToast({
          channel: "undo",
          kind: "error",
          title:
            next.errorMessage ??
            (next.direction === "undo"
              ? "Não foi possível desfazer a última alteração."
              : "Não foi possível refazer a alteração."),
          durationMs: 4500,
        });
        return;
      }

      const summary = next.entry
        ? buildUndoRedoEntrySummary(next.direction, next.entry, isPrivate)
        : undefined;
      const oppositeDirection = next.direction === "undo" ? "redo" : "undo";
      const oppositeStack =
        oppositeDirection === "redo"
          ? redoStackRef.current
          : undoStackRef.current;
      const oppositeTop =
        oppositeStack.length > 0 ? oppositeStack[oppositeStack.length - 1] : null;
      const canTriggerOpposite = Boolean(oppositeTop && oppositeTop.canRevert);

      pushGlobalToast({
        channel: "undo",
        kind: "undo",
        undoDirection: next.direction,
        title: next.direction === "undo" ? "Desfeito" : "Refeito",
        detail: summary,
        durationMs: 4500,
        action: canTriggerOpposite
          ? {
              label: next.direction === "undo" ? "Refazer" : "Desfazer",
              onClick: () => {
                void executeStepRef.current(oppositeDirection);
              },
            }
          : undefined,
      });
    },
    [isPrivate, pushGlobalToast]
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
        showUndoToast({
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
          showUndoToast({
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

        showUndoToast({
          kind: "success",
          direction,
          entry: target,
        });
      } catch {
        showUndoToast({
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
    [refreshStack, router, showUndoToast]
  );

  useEffect(() => {
    executeStepRef.current = executeStep;
  }, [executeStep]);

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
    };
  }, [refreshStack, serverNowIso, userKey]);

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

  return (
    <UndoRedoContext.Provider value={contextValue}>
      {children}
    </UndoRedoContext.Provider>
  );
}

export function useUndoRedo(): UndoRedoContextValue {
  return useContext(UndoRedoContext);
}
