/**
 * Offline mutation queue (Outbox) types and pure helpers.
 * Monetary values are stored in structured `displayMeta` so UI drawers and toasts
 * dynamically respect Privacy Mode without leaking sensitive values.
 */

export type OfflinePillar = "TODAY" | "TOMORROW" | "LONG_TERM";

export type OfflineMutationKind =
  | "MONTHLY_TOGGLE_INCOME"
  | "MONTHLY_TOGGLE_EXPENSE"
  | "MONTHLY_TOGGLE_ALLOCATION"
  | "MONTHLY_CREATE_INCOME"
  | "MONTHLY_CREATE_EXPENSE"
  | "MONTHLY_CREATE_ALLOCATION"
  | "MONTHLY_UPDATE_BALANCE"
  | "MONTHLY_UPDATE_NOTES"
  | "SAVINGS_CREATE_MOVEMENT"
  | "TRANSACTION_CREATE"
  | "PENDING_LAUNCH_CREATE";

export type OfflineMutationStatus =
  | "PENDING"
  | "SYNCING"
  | "CONFLICT"
  | "FAILED";

export interface OfflineMutationDisplayMeta {
  /** Short verb/action label in pt-BR, e.g. "Marcar despesa como paga" */
  actionLabel: string;
  /** Entity name or ticker, e.g. "Aluguel" or "ITUB4" */
  entityLabel: string;
  /** Optional BRL amount formatted through maskBRL when rendered */
  amountBRL?: number;
  /** Optional USD amount formatted through maskUSD when rendered */
  amountUSD?: number;
  /** Optional extra context, e.g. "12/2026" */
  contextLabel?: string;
}

export interface OfflineMutationItem {
  /** Unique client ID (UUID) also sent as X-Idempotency-Key */
  id: string;
  userId: string;
  pillar: OfflinePillar;
  kind: OfflineMutationKind;
  endpoint: string;
  method: "POST" | "PATCH";
  payload: Record<string, unknown>;
  displayMeta: OfflineMutationDisplayMeta;
  /** Optional local optimistic entity ID (e.g. offline_<uuid>) */
  localTempId?: string;
  /** Optional metadata to associate mutation with a specific period/key */
  scopeKey?: string;
  createdAt: string;
  status: OfflineMutationStatus;
  attempts: number;
  nextRetryAt?: string | null;
  lastError?: string | null;
  httpStatus?: number | null;
}

export const MAX_AUTO_RETRY_ATTEMPTS = 5;

const RETRY_BACKOFF_MS = [5_000, 15_000, 45_000, 120_000, 300_000] as const;

export function generateOfflineId(prefix = "off"): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

export function computeNextRetryDelayMs(attempts: number): number {
  const index = Math.max(0, Math.min(attempts - 1, RETRY_BACKOFF_MS.length - 1));
  return RETRY_BACKOFF_MS[index];
}

export function createOutboxItem(params: {
  userId: string;
  pillar: OfflinePillar;
  kind: OfflineMutationKind;
  endpoint: string;
  method: "POST" | "PATCH";
  payload: Record<string, unknown>;
  displayMeta: OfflineMutationDisplayMeta;
  localTempId?: string;
  scopeKey?: string;
  nowIso?: string;
}): OfflineMutationItem {
  return {
    id: generateOfflineId("idem"),
    userId: params.userId,
    pillar: params.pillar,
    kind: params.kind,
    endpoint: params.endpoint,
    method: params.method,
    payload: params.payload,
    displayMeta: params.displayMeta,
    localTempId: params.localTempId,
    scopeKey: params.scopeKey,
    createdAt: params.nowIso ?? new Date().toISOString(),
    status: "PENDING",
    attempts: 0,
    nextRetryAt: null,
    lastError: null,
    httpStatus: null,
  };
}

/**
 * Returns mutations eligible for automatic FIFO sync right now.
 */
export function selectSyncableMutations(
  items: OfflineMutationItem[],
  nowMs = Date.now(),
  options?: { includeFailed?: boolean }
): OfflineMutationItem[] {
  const includeFailed = options?.includeFailed ?? false;
  return items
    .filter((item) => {
      if (item.status === "PENDING") {
        if (!item.nextRetryAt) return true;
        const retryMs = Date.parse(item.nextRetryAt);
        return !Number.isFinite(retryMs) || retryMs <= nowMs;
      }
      if (includeFailed && item.status === "FAILED") {
        return true;
      }
      return false;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function summarizeOutboxCounts(items: OfflineMutationItem[]): {
  total: number;
  pending: number;
  syncing: number;
  conflicts: number;
  failed: number;
} {
  let pending = 0;
  let syncing = 0;
  let conflicts = 0;
  let failed = 0;

  for (const item of items) {
    if (item.status === "PENDING") pending += 1;
    else if (item.status === "SYNCING") syncing += 1;
    else if (item.status === "CONFLICT") conflicts += 1;
    else if (item.status === "FAILED") failed += 1;
  }

  return {
    total: items.length,
    pending,
    syncing,
    conflicts,
    failed,
  };
}

export const OUTBOX_SYNCED_EVENT = "rupees:outbox-synced";
export const OUTBOX_CHANGED_EVENT = "rupees:outbox-changed";

export interface OutboxSyncedEventDetail {
  syncedCount: number;
  pillars: OfflinePillar[];
}

export function emitOutboxChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OUTBOX_CHANGED_EVENT));
}

export function emitOutboxSynced(detail: OutboxSyncedEventDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OutboxSyncedEventDetail>(OUTBOX_SYNCED_EVENT, { detail })
  );
}

export function subscribeOutboxSynced(
  listener: (detail: OutboxSyncedEventDetail) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<OutboxSyncedEventDetail>;
    if (custom.detail) {
      listener(custom.detail);
    }
  };
  window.addEventListener(OUTBOX_SYNCED_EVENT, handler);
  return () => window.removeEventListener(OUTBOX_SYNCED_EVENT, handler);
}

export function subscribeOutboxChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(OUTBOX_CHANGED_EVENT, listener);
  return () => window.removeEventListener(OUTBOX_CHANGED_EVENT, listener);
}
