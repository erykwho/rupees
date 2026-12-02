/**
 * FIFO Offline Outbox Sync Engine.
 * - Uses Web Locks (`navigator.locks`) with an in-memory mutex fallback so multiple
 *   tabs never double-submit queued mutations.
 * - Sends `X-Idempotency-Key: item.id` so weak-network retries cannot duplicate
 *   financial mutations on the server.
 * - Handles 401/423 (fail-closed pause without losing queued items on lock),
 *   400/404/409 (marks CONFLICT with server message and continues unrelated items),
 *   and network/5xx errors (exponential backoff up to MAX_AUTO_RETRY_ATTEMPTS).
 */

import {
  listMutationsForUser,
  removeMutation,
  updateMutation,
} from "@/lib/offline/db";
import {
  MAX_AUTO_RETRY_ATTEMPTS,
  type OfflineMutationItem,
  type OfflinePillar,
  computeNextRetryDelayMs,
  emitOutboxChanged,
  emitOutboxSynced,
  selectSyncableMutations,
} from "@/lib/offline/outbox";
import {
  OfflineFetchError,
  resilientFetch,
} from "@/lib/offline/resilient-fetch";
import { emitAuditHistoryChanged } from "@/lib/undo-history-bus";

export interface SyncRunResult {
  syncedCount: number;
  conflictCount: number;
  failedCount: number;
  pausedForAuthOrLock: boolean;
  pillarsSynced: OfflinePillar[];
}

export interface SyncStorageAdapter {
  list: (userId: string) => Promise<OfflineMutationItem[]>;
  update: (item: OfflineMutationItem) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const defaultStorageAdapter: SyncStorageAdapter = {
  list: listMutationsForUser,
  update: updateMutation,
  remove: removeMutation,
};

let inMemoryLock = false;

async function withSyncLock<T>(fn: () => Promise<T>): Promise<T | null> {
  if (
    typeof navigator !== "undefined" &&
    "locks" in navigator &&
    typeof navigator.locks?.request === "function"
  ) {
    return navigator.locks.request(
      "rupees-outbox-sync",
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return null;
        return fn();
      }
    );
  }

  if (inMemoryLock) return null;
  inMemoryLock = true;
  try {
    return await fn();
  } finally {
    inMemoryLock = false;
  }
}

export async function runOutboxSync(params: {
  userId: string;
  includeFailed?: boolean;
  storage?: SyncStorageAdapter;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<SyncRunResult | null> {
  const {
    userId,
    includeFailed = false,
    storage = defaultStorageAdapter,
    fetchImpl,
    nowMs = Date.now(),
  } = params;

  return withSyncLock(async () => {
    const allItems = await storage.list(userId);
    const queue = selectSyncableMutations(allItems, nowMs, { includeFailed });

    const result: SyncRunResult = {
      syncedCount: 0,
      conflictCount: 0,
      failedCount: 0,
      pausedForAuthOrLock: false,
      pillarsSynced: [],
    };

    if (queue.length === 0) {
      return result;
    }

    const syncedPillars = new Set<OfflinePillar>();
    let syncedAuditedMutation = false;

    for (const item of queue) {
      const syncingItem: OfflineMutationItem = {
        ...item,
        status: "SYNCING",
        lastError: null,
      };
      await storage.update(syncingItem);
      emitOutboxChanged();

      try {
        const res = await resilientFetch(item.endpoint, {
          method: item.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload),
          idempotencyKey: item.id,
          retries: 0,
          timeoutMs: 15_000,
          fetchImpl,
        });

        if (res.status === 401 || res.status === 423) {
          // Restore PENDING so item is preserved while user unlocks or re-authenticates
          await storage.update({
            ...item,
            status: "PENDING",
            httpStatus: res.status,
            lastError:
              res.status === 423
                ? "Aplicativo bloqueado. Desbloqueie para sincronizar."
                : "Sessão expirada. Faça login novamente para sincronizar.",
          });
          emitOutboxChanged();
          result.pausedForAuthOrLock = true;
          break;
        }

        if (res.ok) {
          await storage.remove(item.id);
          result.syncedCount += 1;
          syncedPillars.add(item.pillar);
          if (
            item.pillar === "TOMORROW" ||
            item.pillar === "LONG_TERM" ||
            item.kind === "MONTHLY_UPDATE_BALANCE"
          ) {
            syncedAuditedMutation = true;
          }
          emitOutboxChanged();
          continue;
        }

        const payload = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        const serverError =
          payload?.error ??
          `Não foi possível aplicar esta alteração (HTTP ${res.status}).`;

        if (res.status >= 400 && res.status < 500) {
          // Client/domain conflict (400, 404, 409): mark CONFLICT and continue unrelated items
          await storage.update({
            ...item,
            status: "CONFLICT",
            attempts: item.attempts + 1,
            httpStatus: res.status,
            lastError: serverError,
            nextRetryAt: null,
          });
          result.conflictCount += 1;
          emitOutboxChanged();
          continue;
        }

        // 5xx transient server error: backoff and pause current cycle
        const nextAttempts = item.attempts + 1;
        const exhausted = nextAttempts >= MAX_AUTO_RETRY_ATTEMPTS;
        const delayMs = computeNextRetryDelayMs(nextAttempts);
        await storage.update({
          ...item,
          status: exhausted ? "FAILED" : "PENDING",
          attempts: nextAttempts,
          httpStatus: res.status,
          lastError: serverError,
          nextRetryAt: exhausted
            ? null
            : new Date(Date.now() + delayMs).toISOString(),
        });
        result.failedCount += 1;
        emitOutboxChanged();
        break;
      } catch (err) {
        const nextAttempts = item.attempts + 1;
        const exhausted = nextAttempts >= MAX_AUTO_RETRY_ATTEMPTS;
        const delayMs = computeNextRetryDelayMs(nextAttempts);
        const errorMessage =
          err instanceof OfflineFetchError
            ? err.message
            : "Sem conexão para sincronizar. Tentaremos novamente ao reconectar.";

        await storage.update({
          ...item,
          status: exhausted ? "FAILED" : "PENDING",
          attempts: nextAttempts,
          httpStatus: null,
          lastError: errorMessage,
          nextRetryAt: exhausted
            ? null
            : new Date(Date.now() + delayMs).toISOString(),
        });
        result.failedCount += 1;
        emitOutboxChanged();
        break;
      }
    }

    result.pillarsSynced = Array.from(syncedPillars);

    if (result.syncedCount > 0) {
      emitOutboxSynced({
        syncedCount: result.syncedCount,
        pillars: result.pillarsSynced,
      });
      if (syncedAuditedMutation) {
        emitAuditHistoryChanged();
      }
    }

    return result;
  });
}

/**
 * Registers a Background Sync tag (`rupees-outbox-sync`) when supported by the
 * browser (Android Chrome/Edge PWA). Silently no-ops on unsupported platforms (iOS Safari).
 */
export async function requestBackgroundOutboxSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const syncManager = (
      registration as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      }
    ).sync;
    if (syncManager && typeof syncManager.register === "function") {
      await syncManager.register("rupees-outbox-sync");
    }
  } catch {
    // Background Sync not supported or blocked by browser settings
  }
}
