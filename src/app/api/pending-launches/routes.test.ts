import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireUserMock,
  ensureAuditBackfillMock,
  recordAuditEventMock,
  loadCachedListMock,
  loadListMock,
  prismaMock,
  txMock,
} = vi.hoisted(() => {
  const tx = {
    pendingTransaction: {
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    pendingSavingsMovement: {
      deleteMany: vi.fn(),
    },
    transaction: {
      create: vi.fn(),
    },
    savingsMovement: {
      create: vi.fn(),
    },
  };
  return {
    requireUserMock: vi.fn(),
    ensureAuditBackfillMock: vi.fn(),
    recordAuditEventMock: vi.fn(),
    loadCachedListMock: vi.fn(),
    loadListMock: vi.fn(),
    txMock: tx,
    prismaMock: {
      asset: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      savingsGoal: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      savingsVehicle: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      pendingTransaction: {
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        deleteMany: vi.fn(),
      },
      pendingSavingsMovement: {
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        deleteMany: vi.fn(),
      },
      $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    },
  };
});

vi.mock("@/lib/auth", () => ({
  requireUser: requireUserMock,
  authErrorResponse: (err: unknown) => {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    }
    if (err instanceof Error && err.message === "APP_LOCKED") {
      return NextResponse.json(
        { error: "Aplicativo bloqueado", code: "APP_LOCKED" },
        { status: 423 }
      );
    }
    return null;
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/pending-launches-loader", () => ({
  loadCachedUserPendingLaunchesList: loadCachedListMock,
  loadUserPendingLaunchesList: loadListMock,
}));
vi.mock("@/lib/audit-service", () => ({
  ensureAuditBackfill: ensureAuditBackfillMock,
  recordAuditEvent: recordAuditEventMock,
  buildTransactionEntityLabel: vi.fn(() => "ITUB4 (Compra)"),
  toTransactionSnapshot: vi.fn((t) => ({ id: t.id, unitPrice: Number(t.unitPrice) })),
  buildSavingsMovementEntityLabel: vi.fn(() => "Reserva (Aporte)"),
  toSavingsMovementSnapshot: vi.fn((m, c) => ({
    id: m.id,
    signedAmount: Number(m.signedAmount),
    ...(c ? { counterpart: { id: c.id } } : {}),
  })),
}));

import { GET, POST } from "@/app/api/pending-launches/route";
import { POST as POST_BATCH } from "@/app/api/pending-launches/batch/route";
import { PATCH, DELETE } from "@/app/api/pending-launches/[id]/route";
import { POST as POST_CONFIRM } from "@/app/api/pending-launches/[id]/confirm/route";

const USER_A = { id: "user-a", email: "a@example.com" };

function jsonRequest(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("API /api/pending-launches/**", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER_A);
    ensureAuditBackfillMock.mockResolvedValue(undefined);
    recordAuditEventMock.mockResolvedValue(undefined);
    loadCachedListMock.mockResolvedValue({
      counts: { total: 0, longTerm: 0, savings: 0 },
      longTermItems: [],
      savingsItems: [],
    });
    loadListMock.mockResolvedValue({
      counts: { total: 0, longTerm: 0, savings: 0 },
      longTermItems: [],
      savingsItems: [],
    });
  });

  describe("Authentication (401) and App Lock (423)", () => {
    it("returns 401 when unauthenticated across all pending endpoints", async () => {
      requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));

      expect(
        (await GET(new Request("http://localhost/api/pending-launches"))).status
      ).toBe(401);
      expect(
        (
          await POST(
            jsonRequest("http://localhost/api/pending-launches", "POST", {})
          )
        ).status
      ).toBe(401);
      expect(
        (
          await POST_BATCH(
            jsonRequest("http://localhost/api/pending-launches/batch", "POST", {
              items: [],
            })
          )
        ).status
      ).toBe(401);
      expect(
        (
          await PATCH(
            jsonRequest("http://localhost/api/pending-launches/p1", "PATCH", {
              pillar: "LONG_TERM",
            }),
            { params: Promise.resolve({ id: "p1" }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await DELETE(
            new Request(
              "http://localhost/api/pending-launches/p1?pillar=LONG_TERM",
              { method: "DELETE" }
            ),
            { params: Promise.resolve({ id: "p1" }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await POST_CONFIRM(
            jsonRequest(
              "http://localhost/api/pending-launches/p1/confirm",
              "POST",
              { pillar: "LONG_TERM", date: "2026-12-31" }
            ),
            { params: Promise.resolve({ id: "p1" }) }
          )
        ).status
      ).toBe(401);
    });

    it("returns 423 when App Lock is locked", async () => {
      requireUserMock.mockRejectedValue(new Error("APP_LOCKED"));
      expect(
        (await GET(new Request("http://localhost/api/pending-launches"))).status
      ).toBe(423);
    });
  });

  describe("Multi-tenant isolation (Anti-IDOR)", () => {
    it("rejects scheduling a long-term launch for another user's asset (404)", async () => {
      prismaMock.asset.findFirst.mockResolvedValueOnce(null);

      const res = await POST(
        jsonRequest("http://localhost/api/pending-launches", "POST", {
          pillar: "LONG_TERM",
          assetId: "asset-of-user-b",
          type: "BUY",
          quantity: 10,
          unitPrice: 35,
        })
      );

      expect(res.status).toBe(404);
      expect(prismaMock.asset.findFirst).toHaveBeenCalledWith({
        where: { id: "asset-of-user-b", userId: USER_A.id },
      });
      expect(prismaMock.pendingTransaction.create).not.toHaveBeenCalled();
    });

    it("rejects batch scheduling if any asset does not belong to the user (404)", async () => {
      prismaMock.asset.findMany.mockResolvedValueOnce([
        { id: "a1", assetClass: "BR_STOCK" },
      ]);

      const res = await POST_BATCH(
        jsonRequest("http://localhost/api/pending-launches/batch", "POST", {
          items: [
            { assetId: "a1", type: "BUY", quantity: 10, unitPrice: 35 },
            { assetId: "a2-foreign", type: "BUY", quantity: 5, unitPrice: 20 },
          ],
        })
      );

      expect(res.status).toBe(404);
      expect(txMock.pendingTransaction.create).not.toHaveBeenCalled();
    });

    it("rejects deleting another user's pending launch (404)", async () => {
      prismaMock.pendingSavingsMovement.deleteMany.mockResolvedValueOnce({
        count: 0,
      });

      const res = await DELETE(
        new Request("http://localhost/api/pending-launches/p9?pillar=SAVINGS", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "p9" }) }
      );

      expect(res.status).toBe(404);
      expect(prismaMock.pendingSavingsMovement.deleteMany).toHaveBeenCalledWith({
        where: { id: "p9", userId: USER_A.id },
      });
    });
  });

  describe("Creating pending launches (single & batch)", () => {
    it("schedules a long-term pending buy without requiring a date", async () => {
      prismaMock.asset.findFirst.mockResolvedValueOnce({
        id: "a1",
        assetClass: "BR_STOCK",
      });
      prismaMock.pendingTransaction.create.mockResolvedValueOnce({
        id: "pt-1",
        userId: USER_A.id,
        assetId: "a1",
        type: "BUY",
        quantity: 10,
        unitPrice: 35.5,
        totalAmount: 355,
        fixedIncomeRate: null,
        scheduledDate: null,
        source: "CONTRIBUTION_PLAN",
        notes: "Aporte via Plano de Aporte",
        createdAt: new Date("2026-12-31T10:00:00.000Z"),
        updatedAt: new Date("2026-12-31T10:00:00.000Z"),
        asset: {
          id: "a1",
          ticker: "ITUB4",
          assetClass: "BR_STOCK",
          currency: "BRL",
          sector: "Financeiro",
          fixedIncomeIndex: null,
          fixedIncomeRate: null,
        },
      });

      const res = await POST(
        jsonRequest("http://localhost/api/pending-launches", "POST", {
          pillar: "LONG_TERM",
          assetId: "a1",
          type: "BUY",
          quantity: 10,
          unitPrice: 35.5,
          source: "CONTRIBUTION_PLAN",
          notes: "Aporte via Plano de Aporte",
        })
      );

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.item).toMatchObject({
        id: "pt-1",
        pillar: "LONG_TERM",
        quantity: 10,
        unitPrice: 35.5,
        totalAmount: 355,
        scheduledDate: null,
        source: "CONTRIBUTION_PLAN",
      });
    });

    it("rejects identical origin and destination on savings transfer (400)", async () => {
      const res = await POST(
        jsonRequest("http://localhost/api/pending-launches", "POST", {
          pillar: "SAVINGS",
          mode: "TRANSFER",
          sourceGoalId: "g1",
          sourceVehicleId: "v1",
          destGoalId: "g1",
          destVehicleId: "v1",
          amount: 200,
        })
      );

      expect(res.status).toBe(400);
    });

    it("schedules multiple contribution plan items atomically in batch", async () => {
      prismaMock.asset.findMany.mockResolvedValueOnce([
        { id: "a1", assetClass: "BR_STOCK" },
        { id: "a2", assetClass: "US_STOCK" },
      ]);
      txMock.pendingTransaction.create
        .mockResolvedValueOnce({
          id: "pt-1",
          userId: USER_A.id,
          assetId: "a1",
          type: "BUY",
          quantity: 10,
          unitPrice: 36,
          totalAmount: 360,
          fixedIncomeRate: null,
          scheduledDate: null,
          source: "CONTRIBUTION_PLAN",
          notes: null,
          createdAt: new Date("2026-12-31T10:00:00.000Z"),
          updatedAt: new Date("2026-12-31T10:00:00.000Z"),
          asset: {
            id: "a1",
            ticker: "ITUB4",
            assetClass: "BR_STOCK",
            currency: "BRL",
            sector: "Financeiro",
            fixedIncomeIndex: null,
            fixedIncomeRate: null,
          },
        })
        .mockResolvedValueOnce({
          id: "pt-2",
          userId: USER_A.id,
          assetId: "a2",
          type: "BUY",
          quantity: 0.5,
          unitPrice: 200,
          totalAmount: 100,
          fixedIncomeRate: null,
          scheduledDate: null,
          source: "CONTRIBUTION_PLAN",
          notes: null,
          createdAt: new Date("2026-12-31T10:00:00.000Z"),
          updatedAt: new Date("2026-12-31T10:00:00.000Z"),
          asset: {
            id: "a2",
            ticker: "AAPL",
            assetClass: "US_STOCK",
            currency: "USD",
            sector: "Tech",
            fixedIncomeIndex: null,
            fixedIncomeRate: null,
          },
        });

      const res = await POST_BATCH(
        jsonRequest("http://localhost/api/pending-launches/batch", "POST", {
          items: [
            { assetId: "a1", type: "BUY", quantity: 10, unitPrice: 36 },
            { assetId: "a2", type: "BUY", quantity: 0.5, unitPrice: 200 },
          ],
        })
      );

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.count).toBe(2);
      expect(body.items).toHaveLength(2);
    });
  });

  describe("Confirming pending launches atomically", () => {
    it("confirms a pending long-term buy with modified unitPrice, recalculates total, deletes pending row, and records AuditEvent", async () => {
      prismaMock.pendingTransaction.findFirst.mockResolvedValueOnce({
        id: "pt-1",
        userId: USER_A.id,
        assetId: "a1",
        type: "BUY",
        quantity: 10,
        unitPrice: 35,
        totalAmount: 350,
        fixedIncomeRate: null,
        scheduledDate: null,
        source: "CONTRIBUTION_PLAN",
        notes: "Aporte via Plano de Aporte",
        asset: {
          id: "a1",
          ticker: "ITUB4",
          assetClass: "BR_STOCK",
          currency: "BRL",
          sector: "Financeiro",
          fixedIncomeIndex: null,
          fixedIncomeRate: null,
        },
      });
      txMock.pendingTransaction.deleteMany.mockResolvedValueOnce({ count: 1 });
      txMock.transaction.create.mockResolvedValueOnce({
        id: "tx-new",
        userId: USER_A.id,
        assetId: "a1",
        date: new Date("2026-12-31T12:00:00.000Z"),
        type: "BUY",
        quantity: 10,
        unitPrice: 36.2,
        totalAmount: 362,
        fixedIncomeRate: null,
        notes: "Aporte via Plano de Aporte",
        asset: {
          id: "a1",
          ticker: "ITUB4",
          assetClass: "BR_STOCK",
          currency: "BRL",
          sector: "Financeiro",
          fixedIncomeIndex: null,
          fixedIncomeRate: null,
        },
      });

      const res = await POST_CONFIRM(
        jsonRequest(
          "http://localhost/api/pending-launches/pt-1/confirm",
          "POST",
          {
            pillar: "LONG_TERM",
            date: "2026-12-31",
            unitPrice: 36.2,
          }
        ),
        { params: Promise.resolve({ id: "pt-1" }) }
      );

      expect(res.status).toBe(201);
      expect(txMock.pendingTransaction.deleteMany).toHaveBeenCalledWith({
        where: { id: "pt-1", userId: USER_A.id },
      });
      expect(txMock.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            quantity: 10,
            unitPrice: 36.2,
            totalAmount: 362,
          }),
        })
      );
      expect(recordAuditEventMock).toHaveBeenCalledWith(
        txMock,
        expect.objectContaining({
          userId: USER_A.id,
          entityType: "TRANSACTION",
          entityId: "tx-new",
          action: "CREATE",
        })
      );
    });

    it("returns 409 if a concurrent request already confirmed/deleted the pending launch", async () => {
      prismaMock.pendingTransaction.findFirst.mockResolvedValueOnce({
        id: "pt-1",
        userId: USER_A.id,
        assetId: "a1",
        type: "BUY",
        quantity: 10,
        unitPrice: 35,
        totalAmount: 350,
        fixedIncomeRate: null,
        scheduledDate: null,
        source: "MANUAL",
        notes: null,
        asset: {
          id: "a1",
          ticker: "ITUB4",
          assetClass: "BR_STOCK",
          currency: "BRL",
          sector: "Financeiro",
          fixedIncomeIndex: null,
          fixedIncomeRate: null,
        },
      });
      txMock.pendingTransaction.deleteMany.mockResolvedValueOnce({ count: 0 });

      const res = await POST_CONFIRM(
        jsonRequest(
          "http://localhost/api/pending-launches/pt-1/confirm",
          "POST",
          {
            pillar: "LONG_TERM",
            date: "2026-12-31",
          }
        ),
        { params: Promise.resolve({ id: "pt-1" }) }
      );

      expect(res.status).toBe(409);
      expect(txMock.transaction.create).not.toHaveBeenCalled();
    });

    it("confirms a pending savings transfer into paired TRANSFER_OUT + TRANSFER_IN rows with single AuditEvent", async () => {
      prismaMock.pendingSavingsMovement.findFirst.mockResolvedValueOnce({
        id: "ps-1",
        userId: USER_A.id,
        mode: "TRANSFER",
        goalId: "g1",
        vehicleId: "v1",
        destGoalId: "g2",
        destVehicleId: "v1",
        amount: 500,
        scheduledDate: null,
        notes: "Realocação",
      });
      prismaMock.savingsGoal.findMany.mockResolvedValueOnce([
        { id: "g1" },
        { id: "g2" },
      ]);
      prismaMock.savingsVehicle.findMany.mockResolvedValueOnce([{ id: "v1" }]);
      txMock.pendingSavingsMovement.deleteMany.mockResolvedValueOnce({
        count: 1,
      });
      txMock.savingsMovement.create
        .mockResolvedValueOnce({
          id: "sm-out",
          signedAmount: -500,
          goal: { id: "g1", name: "Reserva" },
          vehicle: { id: "v1", name: "Selic" },
        })
        .mockResolvedValueOnce({
          id: "sm-in",
          signedAmount: 500,
          goal: { id: "g2", name: "Viagem" },
          vehicle: { id: "v1", name: "Selic" },
        });

      const res = await POST_CONFIRM(
        jsonRequest(
          "http://localhost/api/pending-launches/ps-1/confirm",
          "POST",
          {
            pillar: "SAVINGS",
            date: "2026-12-31",
            amount: 550,
          }
        ),
        { params: Promise.resolve({ id: "ps-1" }) }
      );

      expect(res.status).toBe(201);
      expect(txMock.savingsMovement.create).toHaveBeenCalledTimes(2);
      expect(recordAuditEventMock).toHaveBeenCalledWith(
        txMock,
        expect.objectContaining({
          userId: USER_A.id,
          entityType: "SAVINGS_MOVEMENT",
          entityId: "sm-out",
          action: "CREATE",
        })
      );
    });
  });
});
