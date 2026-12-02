/**
 * Lightweight, zero-dependency IndexedDB wrapper (`rupees-offline-v1`) for:
 * - `meta`: session & App Lock fail-closed metadata shared with the Service Worker
 * - `snapshots`: user-scoped read snapshots for offline rendering and timestamps
 * - `outbox`: user-scoped FIFO offline mutation queue
 *
 * Gracefully degrades to safe no-ops when IndexedDB is unavailable (SSR, private
 * browsing with blocked storage, or Node unit tests without polyfills).
 */

import type { OfflineMutationItem } from "@/lib/offline/outbox";

export const OFFLINE_DB_NAME = "rupees-offline-v1";
export const OFFLINE_DB_VERSION = 1;

export const STORE_META = "meta";
export const STORE_SNAPSHOTS = "snapshots";
export const STORE_OUTBOX = "outbox";

export const SNAPSHOT_SCHEMA_VERSION = 1;

export interface OfflineSessionMeta {
  activeUserId: string;
  appLockEnabled: boolean;
  appLockExpiresAtMs: number | null;
  updatedAt: string;
}

export interface OfflinePrewarmMeta {
  lastPrewarmAt: string | null;
  cachedRoutes: string[];
}

export interface OfflineSnapshotRecord<T = unknown> {
  id: string;
  userId: string;
  key: string;
  data: T;
  updatedAt: string;
  schemaVersion: number;
}

interface MetaRecord {
  key: string;
  value: unknown;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isIndexedDbSupported(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

export function resetOfflineDbHandleForTests(): void {
  dbPromise = null;
}

export function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          const snapStore = db.createObjectStore(STORE_SNAPSHOTS, {
            keyPath: "id",
          });
          snapStore.createIndex("by_userId", "userId", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          const outboxStore = db.createObjectStore(STORE_OUTBOX, {
            keyPath: "id",
          });
          outboxStore.createIndex("by_userId", "userId", { unique: false });
          outboxStore.createIndex("by_createdAt", "createdAt", {
            unique: false,
          });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function runTransaction<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openOfflineDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
        tx.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

export async function readMetaValue<T>(key: string): Promise<T | null> {
  const record = await runTransaction<MetaRecord | undefined>(
    STORE_META,
    "readonly",
    (store) => store.get(key)
  );
  return record ? (record.value as T) : null;
}

export async function writeMetaValue(key: string, value: unknown): Promise<void> {
  await runTransaction(STORE_META, "readwrite", (store) =>
    store.put({ key, value })
  );
}

export async function deleteMetaValue(key: string): Promise<void> {
  await runTransaction(STORE_META, "readwrite", (store) => store.delete(key));
}

export async function readSessionMeta(): Promise<OfflineSessionMeta | null> {
  return readMetaValue<OfflineSessionMeta>("session");
}

export async function writeSessionMeta(meta: OfflineSessionMeta): Promise<void> {
  const previous = await readSessionMeta();
  if (previous && previous.activeUserId && previous.activeUserId !== meta.activeUserId) {
    // Strict multi-tenant isolation: purge prior user's snapshots and outbox on account switch
    await clearAllUserOfflineRecords(previous.activeUserId);
  }
  await writeMetaValue("session", meta);
}

export async function readPrewarmMeta(): Promise<OfflinePrewarmMeta> {
  const meta = await readMetaValue<OfflinePrewarmMeta>("prewarm");
  return {
    lastPrewarmAt: meta?.lastPrewarmAt ?? null,
    cachedRoutes: Array.isArray(meta?.cachedRoutes) ? meta.cachedRoutes : [],
  };
}

export async function writePrewarmMeta(meta: OfflinePrewarmMeta): Promise<void> {
  await writeMetaValue("prewarm", meta);
}

export function buildSnapshotId(userId: string, key: string): string {
  return `${userId}:${key}`;
}

export async function putSnapshot<T>(
  userId: string,
  key: string,
  data: T,
  updatedAt = new Date().toISOString()
): Promise<void> {
  const record: OfflineSnapshotRecord<T> = {
    id: buildSnapshotId(userId, key),
    userId,
    key,
    data,
    updatedAt,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
  };
  await runTransaction(STORE_SNAPSHOTS, "readwrite", (store) =>
    store.put(record)
  );
}

export async function getSnapshot<T>(
  userId: string,
  key: string
): Promise<OfflineSnapshotRecord<T> | null> {
  const record = await runTransaction<OfflineSnapshotRecord<T> | undefined>(
    STORE_SNAPSHOTS,
    "readonly",
    (store) => store.get(buildSnapshotId(userId, key))
  );
  if (
    !record ||
    record.userId !== userId ||
    record.schemaVersion !== SNAPSHOT_SCHEMA_VERSION
  ) {
    return null;
  }
  return record;
}

export async function listSnapshotsForUser(
  userId: string
): Promise<OfflineSnapshotRecord[]> {
  const db = await openOfflineDb();
  if (!db) return [];

  return new Promise<OfflineSnapshotRecord[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const index = store.index("by_userId");
      const req = index.getAll(userId);
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteSnapshotsForUser(userId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const index = store.index("by_userId");
      const req = index.openCursor(IDBKeyRange.only(userId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function enqueueMutation(item: OfflineMutationItem): Promise<void> {
  await runTransaction(STORE_OUTBOX, "readwrite", (store) => store.put(item));
}

export async function updateMutation(item: OfflineMutationItem): Promise<void> {
  await runTransaction(STORE_OUTBOX, "readwrite", (store) => store.put(item));
}

export async function removeMutation(id: string): Promise<void> {
  await runTransaction(STORE_OUTBOX, "readwrite", (store) => store.delete(id));
}

export async function listMutationsForUser(
  userId: string
): Promise<OfflineMutationItem[]> {
  const db = await openOfflineDb();
  if (!db) return [];

  return new Promise<OfflineMutationItem[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readonly");
      const store = tx.objectStore(STORE_OUTBOX);
      const index = store.index("by_userId");
      const req = index.getAll(userId);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result)
          ? (req.result as OfflineMutationItem[])
          : [];
        rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function clearMutationsForUser(userId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readwrite");
      const store = tx.objectStore(STORE_OUTBOX);
      const index = store.index("by_userId");
      const req = index.openCursor(IDBKeyRange.only(userId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllUserOfflineRecords(userId: string): Promise<void> {
  await Promise.all([
    deleteSnapshotsForUser(userId),
    clearMutationsForUser(userId),
    deleteMetaValue("prewarm"),
  ]);
}

export async function purgeEntireOfflineStore(): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(
        [STORE_META, STORE_SNAPSHOTS, STORE_OUTBOX],
        "readwrite"
      );
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_SNAPSHOTS).clear();
      tx.objectStore(STORE_OUTBOX).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
