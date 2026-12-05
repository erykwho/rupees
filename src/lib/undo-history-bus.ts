import type {
  AuditEntityTypeKey,
  UndoRedoWatermark,
} from "@/lib/domain/audit";

export const UNDO_SESSION_STORAGE_KEY = "rupees-undo-session-v1";

export interface AuditHistoryAppliedDetail {
  direction: "undo" | "redo";
  entityType: AuditEntityTypeKey;
  revertEventId: string;
}

type HistoryChangedListener = () => void;
type HistoryAppliedListener = (detail: AuditHistoryAppliedDetail) => void;

const changedListeners = new Set<HistoryChangedListener>();
const appliedListeners = new Set<HistoryAppliedListener>();

export function emitAuditHistoryChanged(): void {
  changedListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Never let a single subscriber break other listeners
    }
  });
}

export function subscribeAuditHistoryChanged(
  listener: HistoryChangedListener
): () => void {
  changedListeners.add(listener);
  return () => {
    changedListeners.delete(listener);
  };
}

export function emitAuditHistoryApplied(
  detail: AuditHistoryAppliedDetail
): void {
  appliedListeners.forEach((listener) => {
    try {
      listener(detail);
    } catch {
      // Never let a single subscriber break other listeners
    }
  });
}

export function subscribeAuditHistoryApplied(
  listener: HistoryAppliedListener
): () => void {
  appliedListeners.add(listener);
  return () => {
    appliedListeners.delete(listener);
  };
}

interface StoredWatermarkPayload {
  version: 1;
  userKey: string;
  id: string | null;
  createdAt: string;
}

export function parseSessionWatermark(
  raw: string | null | undefined,
  expectedUserKey: string
): UndoRedoWatermark | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredWatermarkPayload> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.version !== 1 ||
      parsed.userKey !== expectedUserKey ||
      typeof parsed.createdAt !== "string"
    ) {
      return null;
    }

    const parsedTime = Date.parse(parsed.createdAt);
    if (!Number.isFinite(parsedTime)) {
      return null;
    }

    const id =
      parsed.id === null ||
      (typeof parsed.id === "string" && parsed.id.trim().length > 0)
        ? parsed.id
        : null;

    return {
      id,
      createdAt: new Date(parsedTime).toISOString(),
    };
  } catch {
    return null;
  }
}

export function readSessionWatermark(
  userKey: string
): UndoRedoWatermark | null {
  if (typeof window === "undefined") return null;
  try {
    return parseSessionWatermark(
      window.sessionStorage.getItem(UNDO_SESSION_STORAGE_KEY),
      userKey
    );
  } catch {
    return null;
  }
}

export function writeSessionWatermark(
  userKey: string,
  watermark: UndoRedoWatermark
): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredWatermarkPayload = {
      version: 1,
      userKey,
      id: watermark.id,
      createdAt: watermark.createdAt,
    };
    window.sessionStorage.setItem(
      UNDO_SESSION_STORAGE_KEY,
      JSON.stringify(payload)
    );
  } catch {
    // Ignore storage errors in restricted / private browsing contexts
  }
}

export const UNDO_WATERMARK_FRESHNESS_MS = 60_000;
export const UNDO_VISIBILITY_THROTTLE_MS = 30_000;

export interface ResolveInitialWatermarkResult {
  watermark: UndoRedoWatermark;
  /** True when clean tab initialized locally from fresh online serverNowIso and mount fetch can be skipped. */
  shouldSkipMountFetch: boolean;
  /** True when watermark should be written to sessionStorage. */
  shouldPersist: boolean;
  /** True when a refresh should run once connectivity returns. */
  needsReconnectRefresh: boolean;
}

/**
 * Resolves the session Undo/Redo watermark on mount with a mandatory freshness
 * guard (< 60s and online) so stale Service Worker cached HTML served hours
 * later offline never pulls prior-session mutations into a fresh tab's stack.
 */
export function resolveInitialSessionWatermark(params: {
  storedWatermark: UndoRedoWatermark | null;
  serverNowIso?: string | null;
  isOnline: boolean;
  nowMs?: number;
}): ResolveInitialWatermarkResult {
  const { storedWatermark, serverNowIso, isOnline, nowMs = Date.now() } = params;

  if (storedWatermark) {
    return {
      watermark: storedWatermark,
      shouldSkipMountFetch: !isOnline,
      shouldPersist: false,
      needsReconnectRefresh: !isOnline,
    };
  }

  const parsedServerMs =
    typeof serverNowIso === "string" ? Date.parse(serverNowIso) : Number.NaN;
  const isFreshServerNow =
    isOnline &&
    Number.isFinite(parsedServerMs) &&
    Math.abs(nowMs - parsedServerMs) < UNDO_WATERMARK_FRESHNESS_MS;

  if (isFreshServerNow) {
    return {
      watermark: {
        id: null,
        createdAt: new Date(parsedServerMs).toISOString(),
      },
      shouldSkipMountFetch: true,
      shouldPersist: true,
      needsReconnectRefresh: false,
    };
  }

  // Offline or stale/missing serverNowIso: initialize locally with current clock
  // and refresh on reconnect (or immediately if online with stale/missing serverNowIso).
  return {
    watermark: {
      id: null,
      createdAt: new Date(nowMs).toISOString(),
    },
    shouldSkipMountFetch: !isOnline,
    shouldPersist: true,
    needsReconnectRefresh: !isOnline,
  };
}

export function areUndoStacksEqual(
  prev: readonly { id: string; canRevert?: boolean }[],
  next: readonly { id: string; canRevert?: boolean }[]
): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i].id !== next[i].id || prev[i].canRevert !== next[i].canRevert) {
      return false;
    }
  }
  return true;
}

function isEditableElement(node: EventTarget | null | undefined): boolean {
  if (!node || typeof node !== "object") return false;
  const el = node as {
    tagName?: unknown;
    isContentEditable?: unknown;
    closest?: (selector: string) => unknown;
  };

  if (el.isContentEditable === true) return true;

  if (typeof el.tagName === "string") {
    const tag = el.tagName.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }
  }

  if (typeof el.closest === "function") {
    if (
      el.closest(
        'input, textarea, select, [contenteditable="true"], [contenteditable=""]'
      )
    ) {
      return true;
    }
  }

  return false;
}

export function shouldIgnoreUndoShortcut(
  target: EventTarget | null,
  activeElement?: Element | null,
  hasOpenModal?: boolean
): boolean {
  if (hasOpenModal) return true;
  if (isEditableElement(target) || isEditableElement(activeElement)) {
    return true;
  }
  return false;
}
