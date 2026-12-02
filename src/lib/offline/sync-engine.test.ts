import { describe, expect, it, vi } from "vitest";
import {
  MAX_AUTO_RETRY_ATTEMPTS,
  type OfflineMutationItem,
  createOutboxItem,
} from "@/lib/offline/outbox";
import {
  type SyncStorageAdapter,
  runOutboxSync,
} from "@/lib/offline/sync-engine";

function createMemoryStorage(initial: OfflineMutationItem[]): {
  adapter: SyncStorageAdapter;
  items: Map<string, OfflineMutationItem>;
} {
  const items = new Map(initial.map((item) => [item.id, item]));
  return {
    items,
    adapter: {
      list: async (userId) =>
        Array.from(items.values())
          .filter((i) => i.userId === userId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      update: async (item) => {
        items.set(item.id, item);
      },
      remove: async (id) => {
        items.delete(id);
      },
    },
  };
}

describe("Offline Outbox FIFO SyncEngine", () => {
  it("syncs pending items in strict FIFO order with X-Idempotency-Key and removes succeeded items", async () => {
    const first = createOutboxItem({
      userId: "u1",
      pillar: "TODAY",
      kind: "MONTHLY_UPDATE_BALANCE",
      endpoint: "/api/monthly-budget/b1",
      method: "PATCH",
      payload: { checkingBalance: 1200 },
      displayMeta: { actionLabel: "Saldo", entityLabel: "Dez/2026", amountBRL: 1200 },
      nowIso: "2026-12-02T10:00:00.000Z",
    });
    const second = createOutboxItem({
      userId: "u1",
      pillar: "TOMORROW",
      kind: "SAVINGS_CREATE_MOVEMENT",
      endpoint: "/api/savings/movements",
      method: "POST",
      payload: { mode: "DEPOSIT", goalId: "g1", vehicleId: "v1", date: "2026-12-02", amount: 500 },
      displayMeta: { actionLabel: "Depósito", entityLabel: "Reserva", amountBRL: 500 },
      nowIso: "2026-12-02T10:01:00.000Z",
    });
    const otherUserItem = createOutboxItem({
      userId: "u2",
      pillar: "LONG_TERM",
      kind: "TRANSACTION_CREATE",
      endpoint: "/api/transactions",
      method: "POST",
      payload: {},
      displayMeta: { actionLabel: "Compra", entityLabel: "ITUB4" },
      nowIso: "2026-12-02T09:00:00.000Z",
    });

    const { adapter, items } = createMemoryStorage([second, first, otherUserItem]);
    const calls: Array<{ url: string; key: string | null }> = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      calls.push({
        url: String(input),
        key: new Headers(init?.headers).get("x-idempotency-key"),
      });
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    });

    const result = await runOutboxSync({
      userId: "u1",
      storage: adapter,
      fetchImpl: mockFetch,
    });

    expect(result).toMatchObject({
      syncedCount: 2,
      conflictCount: 0,
      failedCount: 0,
      pausedForAuthOrLock: false,
    });
    expect(result?.pillarsSynced).toEqual(["TODAY", "TOMORROW"]);
    expect(calls).toEqual([
      { url: "/api/monthly-budget/b1", key: first.id },
      { url: "/api/savings/movements", key: second.id },
    ]);
    // u1 items removed, u2 untouched (multi-tenant isolation)
    expect(items.has(first.id)).toBe(false);
    expect(items.has(second.id)).toBe(false);
    expect(items.has(otherUserItem.id)).toBe(true);
  });

  it("marks 404/409 server responses as CONFLICT without blocking subsequent unrelated items", async () => {
    const deletedExpense = createOutboxItem({
      userId: "u1",
      pillar: "TODAY",
      kind: "MONTHLY_TOGGLE_EXPENSE",
      endpoint: "/api/monthly-budget/expenses/missing",
      method: "PATCH",
      payload: { isPaid: true },
      displayMeta: { actionLabel: "Pagar", entityLabel: "Internet" },
      nowIso: "2026-12-02T10:00:00.000Z",
    });
    const validTx = createOutboxItem({
      userId: "u1",
      pillar: "LONG_TERM",
      kind: "TRANSACTION_CREATE",
      endpoint: "/api/transactions",
      method: "POST",
      payload: { assetId: "a1", date: "2026-12-02", type: "BUY", quantity: 10, unitPrice: 30 },
      displayMeta: { actionLabel: "Compra", entityLabel: "ITUB4", amountBRL: 300 },
      nowIso: "2026-12-02T10:01:00.000Z",
    });

    const { adapter, items } = createMemoryStorage([deletedExpense, validTx]);
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      if (String(input).includes("missing")) {
        return new Response(
          JSON.stringify({ error: "Despesa não encontrada" }),
          { status: 404 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    });

    const result = await runOutboxSync({
      userId: "u1",
      storage: adapter,
      fetchImpl: mockFetch,
    });

    expect(result).toMatchObject({
      syncedCount: 1,
      conflictCount: 1,
      failedCount: 0,
    });
    expect(items.get(deletedExpense.id)?.status).toBe("CONFLICT");
    expect(items.get(deletedExpense.id)?.lastError).toBe("Despesa não encontrada");
    expect(items.has(validTx.id)).toBe(false);
  });

  it("pauses sync on 423 APP_LOCKED while preserving pending items", async () => {
    const item = createOutboxItem({
      userId: "u1",
      pillar: "TODAY",
      kind: "MONTHLY_UPDATE_BALANCE",
      endpoint: "/api/monthly-budget/b1",
      method: "PATCH",
      payload: { checkingBalance: 800 },
      displayMeta: { actionLabel: "Saldo", entityLabel: "Dez/2026" },
    });

    const { adapter, items } = createMemoryStorage([item]);
    const mockFetch: typeof fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ code: "APP_LOCKED" }), { status: 423 })
    );

    const result = await runOutboxSync({
      userId: "u1",
      storage: adapter,
      fetchImpl: mockFetch,
    });

    expect(result?.pausedForAuthOrLock).toBe(true);
    expect(result?.syncedCount).toBe(0);
    expect(items.get(item.id)?.status).toBe("PENDING");
    expect(items.get(item.id)?.httpStatus).toBe(423);
  });

  it("applies backoff on network failure and marks FAILED after MAX_AUTO_RETRY_ATTEMPTS", async () => {
    const item = {
      ...createOutboxItem({
        userId: "u1",
        pillar: "TOMORROW",
        kind: "SAVINGS_CREATE_MOVEMENT",
        endpoint: "/api/savings/movements",
        method: "POST",
        payload: {},
        displayMeta: { actionLabel: "Depósito", entityLabel: "Reserva" },
      }),
      attempts: MAX_AUTO_RETRY_ATTEMPTS - 1,
    };

    const { adapter, items } = createMemoryStorage([item]);
    const mockFetch: typeof fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    const result = await runOutboxSync({
      userId: "u1",
      storage: adapter,
      fetchImpl: mockFetch,
    });

    expect(result?.failedCount).toBe(1);
    expect(items.get(item.id)?.status).toBe("FAILED");
    expect(items.get(item.id)?.attempts).toBe(MAX_AUTO_RETRY_ATTEMPTS);
  });
});
