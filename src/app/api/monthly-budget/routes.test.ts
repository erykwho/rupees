import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireUserMock,
  loadUserMonthlyBudgetPageDataMock,
  recordAuditEventMock,
  invalidateUserMonthlyBudgetCachesMock,
  invalidateUserSavingsCachesMock,
  prismaMock,
  txMock,
} = vi.hoisted(() => {
  const tx = {
    monthlyBudget: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    monthlyIncome: {
      findFirst: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    monthlyExpense: {
      findFirst: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    monthlyAllocation: {
      findFirst: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    savingsGoal: {
      findMany: vi.fn(),
    },
    savingsMovement: {
      create: vi.fn(),
    },
  };
  return {
    requireUserMock: vi.fn(),
    loadUserMonthlyBudgetPageDataMock: vi.fn(),
    recordAuditEventMock: vi.fn(),
    invalidateUserMonthlyBudgetCachesMock: vi.fn(),
    invalidateUserSavingsCachesMock: vi.fn(),
    txMock: tx,
    prismaMock: {
      monthlyBudget: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      monthlyIncome: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      monthlyExpense: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      monthlyAllocation: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      savingsGoal: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
      },
      savingsVehicle: {
        findFirst: vi.fn(),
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
vi.mock("@/lib/monthly-budget-loader", () => ({
  loadUserMonthlyBudgetPageData: loadUserMonthlyBudgetPageDataMock,
  loadCachedUserMonthlyBudgetPageData: loadUserMonthlyBudgetPageDataMock,
}));
vi.mock("@/lib/audit-service", () => ({
  recordAuditEvent: recordAuditEventMock,
  toSavingsMovementSnapshot: vi.fn((m) => ({
    id: m.id,
    goalId: m.goalId,
    goalName: m.goal?.name ?? "Reserva",
    vehicleId: m.vehicleId,
    vehicleName: m.vehicle?.name ?? "Selic",
    date: m.date.toISOString(),
    type: m.type,
    signedAmount: Number(m.signedAmount),
    transferGroupId: null,
    notes: m.notes ?? null,
  })),
  buildSavingsMovementEntityLabel: vi.fn(() => "Reserva (Aporte)"),
  toMonthlyBudgetSnapshot: vi.fn((b) => ({
    id: b.id,
    year: b.year,
    month: b.month,
    checkingBalance: Number(b.checkingBalance),
    reportDate: b.reportDate.toISOString(),
    notes: b.notes ?? null,
  })),
  buildMonthlyBudgetEntityLabel: vi.fn(
    (b: { year: number; month: number }) => `Caixa · ${b.month}/${b.year}`
  ),
}));
vi.mock("@/lib/server-cache", () => ({
  invalidateUserMonthlyBudgetCaches: invalidateUserMonthlyBudgetCachesMock,
  invalidateUserSavingsCaches: invalidateUserSavingsCachesMock,
}));

import { GET as getMonthly, POST as createMonthly } from "@/app/api/monthly-budget/route";
import { PATCH as patchMonthlyBudget } from "@/app/api/monthly-budget/[id]/route";
import { POST as createIncome } from "@/app/api/monthly-budget/[id]/incomes/route";
import { PATCH as patchIncome } from "@/app/api/monthly-budget/incomes/[itemId]/route";
import { POST as createExpense } from "@/app/api/monthly-budget/[id]/expenses/route";
import { PATCH as patchExpense } from "@/app/api/monthly-budget/expenses/[itemId]/route";
import { POST as createAllocation } from "@/app/api/monthly-budget/[id]/allocations/route";
import { PATCH as patchAllocation } from "@/app/api/monthly-budget/allocations/[itemId]/route";
import { POST as executeToSavings } from "@/app/api/monthly-budget/allocations/[itemId]/execute-to-savings/route";
import { PUT as reorderMonthly } from "@/app/api/monthly-budget/[id]/reorder/route";
import { POST as moveMonthlyItem } from "@/app/api/monthly-budget/move-item/route";

const USER_A = { id: "user-a", email: "a@example.com" };

function jsonRequest(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("API /api/monthly-budget/**", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER_A);
    recordAuditEventMock.mockResolvedValue(undefined);
    loadUserMonthlyBudgetPageDataMock.mockResolvedValue({
      selectedYear: 2026,
      selectedMonth: 12,
      budget: null,
      availableMonths: [],
      activeSavingsGoals: [],
      activeSavingsVehicles: [],
    });
  });

  it("returns 401 unauthenticated and 400 on invalid query params", async () => {
    requireUserMock.mockRejectedValueOnce(new Error("UNAUTHORIZED"));
    expect(
      (await getMonthly(new Request("http://localhost/api/monthly-budget"))).status
    ).toBe(401);

    const badRes = await getMonthly(
      new Request("http://localhost/api/monthly-budget?year=2026&month=13")
    );
    expect(badRes.status).toBe(400);
  });

  it("prevents IDOR when patching another user's monthly income item (404)", async () => {
    prismaMock.monthlyIncome.findFirst.mockResolvedValueOnce(null);
    const res = await patchIncome(
      jsonRequest("http://localhost/api/monthly-budget/incomes/other-id", "PATCH", {
        isReceived: true,
      }),
      { params: Promise.resolve({ itemId: "other-id" }) }
    );
    expect(res.status).toBe(404);
  });

  it("atomically subtracts checkingBalance when marking an expense paid with adjustCheckingBalance=true and is idempotent on repeat", async () => {
    prismaMock.monthlyExpense.findFirst.mockResolvedValueOnce({
      id: "e1",
      budgetId: "b-nov",
      amount: 4600,
      isPaid: false,
    });
    txMock.monthlyExpense.update.mockResolvedValueOnce({
      id: "e1",
      name: "Aluguel",
      category: "BILL",
      amount: 4600,
      isUnexpected: false,
      isPaid: true,
      isRecurring: true,
      sortOrder: 0,
    });
    txMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-nov",
      checkingBalance: 10000,
    });
    txMock.monthlyBudget.update.mockResolvedValueOnce({
      checkingBalance: 5400,
    });

    const res = await patchExpense(
      jsonRequest("http://localhost/api/monthly-budget/expenses/e1", "PATCH", {
        isPaid: true,
        adjustCheckingBalance: true,
      }),
      { params: Promise.resolve({ itemId: "e1" }) }
    );

    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.checkingBalance).toBe(5400);
    expect(payload.checkingBalanceDelta).toBe(-4600);
    expect(txMock.monthlyBudget.findFirst).toHaveBeenCalledWith({
      where: { id: "b-nov", userId: USER_A.id },
      select: { id: true, checkingBalance: true },
    });
    expect(txMock.monthlyBudget.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "b-nov" },
        data: expect.objectContaining({ checkingBalance: 5400 }),
      })
    );
    expect(invalidateUserMonthlyBudgetCachesMock).toHaveBeenCalledWith(USER_A.id);

    // Repeat request when already paid MUST NOT adjust checkingBalance again
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER_A);
    prismaMock.monthlyExpense.findFirst.mockResolvedValueOnce({
      id: "e1",
      budgetId: "b-nov",
      amount: 4600,
      isPaid: true,
    });
    prismaMock.monthlyExpense.update.mockResolvedValueOnce({
      id: "e1",
      name: "Aluguel",
      category: "BILL",
      amount: 4600,
      isUnexpected: false,
      isPaid: true,
      isRecurring: true,
      sortOrder: 0,
    });

    const repeatRes = await patchExpense(
      jsonRequest("http://localhost/api/monthly-budget/expenses/e1", "PATCH", {
        isPaid: true,
        adjustCheckingBalance: true,
      }),
      { params: Promise.resolve({ itemId: "e1" }) }
    );
    expect(repeatRes.status).toBe(200);
    const repeatPayload = await repeatRes.json();
    expect(repeatPayload.checkingBalanceDelta).toBeUndefined();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("atomically adds checkingBalance when marking an income received with adjustCheckingBalance=true", async () => {
    prismaMock.monthlyIncome.findFirst.mockResolvedValueOnce({
      id: "i1",
      budgetId: "b-nov",
      amount: 9562.98,
      isReceived: false,
    });
    txMock.monthlyIncome.update.mockResolvedValueOnce({
      id: "i1",
      name: "Salário",
      amount: 9562.98,
      isReceived: true,
      isRecurring: true,
      sortOrder: 0,
    });
    txMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-nov",
      checkingBalance: 300,
    });
    txMock.monthlyBudget.update.mockResolvedValueOnce({
      checkingBalance: 9862.98,
    });

    const res = await patchIncome(
      jsonRequest("http://localhost/api/monthly-budget/incomes/i1", "PATCH", {
        isReceived: true,
        adjustCheckingBalance: true,
      }),
      { params: Promise.resolve({ itemId: "i1" }) }
    );

    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.checkingBalance).toBe(9862.98);
    expect(payload.checkingBalanceDelta).toBe(9562.98);
    expect(txMock.monthlyBudget.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "b-nov" },
        data: expect.objectContaining({ checkingBalance: 9862.98 }),
      })
    );
  });

  it("atomically subtracts checkingBalance when completing a long-term allocation with adjustCheckingBalance=true", async () => {
    prismaMock.monthlyAllocation.findFirst.mockResolvedValueOnce({
      id: "a-lt",
      userId: USER_A.id,
      budgetId: "b-nov",
      kind: "LONG_TERM_DEPOSIT",
      name: "Longo prazo",
      savingsGoalId: null,
      amount: 500,
      isExecuted: false,
      linkedMovementId: null,
      isRecurring: true,
      sortOrder: 0,
    });
    txMock.monthlyAllocation.update.mockResolvedValueOnce({
      id: "a-lt",
      kind: "LONG_TERM_DEPOSIT",
      name: "Longo prazo",
      savingsGoalId: null,
      savingsGoal: null,
      amount: 500,
      isExecuted: true,
      linkedMovementId: null,
      isRecurring: true,
      sortOrder: 0,
    });
    txMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-nov",
      checkingBalance: 2500,
    });
    txMock.monthlyBudget.update.mockResolvedValueOnce({
      checkingBalance: 2000,
    });

    const res = await patchAllocation(
      jsonRequest("http://localhost/api/monthly-budget/allocations/a-lt", "PATCH", {
        isExecuted: true,
        adjustCheckingBalance: true,
      }),
      { params: Promise.resolve({ itemId: "a-lt" }) }
    );

    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.checkingBalance).toBe(2000);
    expect(payload.checkingBalanceDelta).toBe(-500);
  });

  it("clones recurring items when creating a new month from a previous month", async () => {
    prismaMock.monthlyBudget.findUnique.mockResolvedValueOnce(null);
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-nov",
      userId: USER_A.id,
      incomes: [
        { id: "i1", name: "Salário", amount: 9000, isReceived: true, isRecurring: true, sortOrder: 0 },
        { id: "i2", name: "Extra", amount: 500, isReceived: true, isRecurring: false, sortOrder: 1 },
      ],
      expenses: [
        { id: "e1", name: "Aluguel", category: "BILL", amount: 4600, isUnexpected: false, isPaid: true, isRecurring: true, sortOrder: 0 },
        { id: "e2", name: "Fornecedores", category: "BILL", amount: 18000, isUnexpected: true, isPaid: true, isRecurring: true, sortOrder: 1 },
      ],
      allocations: [
        { id: "a1", kind: "SAVINGS_DEPOSIT", name: "Reserva", savingsGoalId: "g-active", amount: 500, isExecuted: true, linkedMovementId: "m1", isRecurring: true, sortOrder: 0 },
        { id: "a2", kind: "SAVINGS_DEPOSIT", name: "Fechada", savingsGoalId: "g-closed", amount: 200, isExecuted: true, linkedMovementId: "m2", isRecurring: true, sortOrder: 1 },
      ],
    });
    prismaMock.savingsGoal.findMany.mockResolvedValueOnce([{ id: "g-active" }]);
    txMock.monthlyBudget.create.mockResolvedValueOnce({
      id: "b-dec",
      year: 2026,
      month: 12,
    });

    const res = await createMonthly(
      jsonRequest("http://localhost/api/monthly-budget", "POST", {
        year: 2026,
        month: 12,
        cloneFromBudgetId: "b-nov",
      })
    );

    expect(res.status).toBe(201);
    expect(txMock.monthlyIncome.createMany).toHaveBeenCalledTimes(1);
    expect(txMock.monthlyExpense.createMany).toHaveBeenCalledTimes(1);
    expect(txMock.monthlyAllocation.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: USER_A.id,
          budgetId: "b-dec",
          savingsGoalId: "g-active",
          isExecuted: false,
          linkedMovementId: null,
        }),
      ],
    });
    expect(invalidateUserMonthlyBudgetCachesMock).toHaveBeenCalledWith(USER_A.id);
  });

  it("executes a monthly savings allocation into Caixinhas atomically with AuditEvent, links movementId, and adjusts checkingBalance when requested", async () => {
    prismaMock.monthlyAllocation.findFirst.mockResolvedValueOnce({
      id: "a-res",
      userId: USER_A.id,
      budgetId: "b-nov",
      kind: "SAVINGS_DEPOSIT",
      name: "Reserva de Emergência",
      savingsGoalId: "g-res",
      amount: 500,
      isExecuted: false,
      linkedMovementId: null,
      budget: { year: 2026, month: 11 },
    });
    prismaMock.savingsGoal.findFirst.mockResolvedValueOnce({
      id: "g-res",
      name: "Reserva de Emergência",
    });
    prismaMock.savingsVehicle.findFirst.mockResolvedValueOnce({ id: "v-selic" });

    txMock.savingsMovement.create.mockResolvedValueOnce({
      id: "mov-new",
      goalId: "g-res",
      vehicleId: "v-selic",
      date: new Date("2026-11-15T12:00:00.000Z"),
      type: "DEPOSIT",
      signedAmount: 500,
      notes: "Aporte via Controle de Nov/2026",
      goal: { id: "g-res", name: "Reserva de Emergência" },
      vehicle: { id: "v-selic", name: "Tesouro Selic 2031" },
    });
    txMock.monthlyAllocation.update.mockResolvedValueOnce({
      id: "a-res",
      kind: "SAVINGS_DEPOSIT",
      name: "Reserva de Emergência",
      savingsGoalId: "g-res",
      savingsGoal: { id: "g-res", name: "Reserva de Emergência" },
      amount: 500,
      isExecuted: true,
      linkedMovementId: "mov-new",
      isRecurring: true,
      sortOrder: 0,
    });
    txMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-nov",
      checkingBalance: 1500,
    });
    txMock.monthlyBudget.update.mockResolvedValueOnce({
      checkingBalance: 1000,
    });

    const res = await executeToSavings(
      jsonRequest(
        "http://localhost/api/monthly-budget/allocations/a-res/execute-to-savings",
        "POST",
        {
          vehicleId: "v-selic",
          date: "2026-11-15",
          adjustCheckingBalance: true,
        }
      ),
      { params: Promise.resolve({ itemId: "a-res" }) }
    );

    expect(res.status).toBe(201);
    const payload = await res.json();
    expect(payload.checkingBalance).toBe(1000);
    expect(payload.checkingBalanceDelta).toBe(-500);
    expect(txMock.savingsMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: USER_A.id,
          goalId: "g-res",
          vehicleId: "v-selic",
          type: "DEPOSIT",
          signedAmount: 500,
        }),
      })
    );
    expect(txMock.monthlyBudget.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "b-nov" },
        data: expect.objectContaining({ checkingBalance: 1000 }),
      })
    );
    expect(recordAuditEventMock).toHaveBeenCalledTimes(1);
    expect(invalidateUserSavingsCachesMock).toHaveBeenCalledWith(USER_A.id);
  });

  it("blocks double execution when linkedMovementId is already present (409)", async () => {
    prismaMock.monthlyAllocation.findFirst.mockResolvedValueOnce({
      id: "a-res",
      userId: USER_A.id,
      budgetId: "b-nov",
      kind: "SAVINGS_DEPOSIT",
      name: "Reserva",
      savingsGoalId: "g-res",
      amount: 500,
      isExecuted: true,
      linkedMovementId: "mov-already",
      budget: { year: 2026, month: 11 },
    });

    const res = await executeToSavings(
      jsonRequest(
        "http://localhost/api/monthly-budget/allocations/a-res/execute-to-savings",
        "POST",
        {
          vehicleId: "v-selic",
          date: "2026-11-15",
        }
      ),
      { params: Promise.resolve({ itemId: "a-res" }) }
    );
    expect(res.status).toBe(409);
  });

  it("reorders monthly incomes, expenses, and allocations by section with strict IDOR & validation checks", async () => {
    // 401 unauthenticated and 423 app locked
    requireUserMock.mockRejectedValueOnce(new Error("UNAUTHORIZED"));
    expect(
      (
        await reorderMonthly(
          jsonRequest("http://localhost/api/monthly-budget/b-nov/reorder", "PUT", {
            section: "INCOMES",
            orderedIds: ["i1"],
          }),
          { params: Promise.resolve({ id: "b-nov" }) }
        )
      ).status
    ).toBe(401);

    requireUserMock.mockRejectedValueOnce(new Error("APP_LOCKED"));
    expect(
      (
        await reorderMonthly(
          jsonRequest("http://localhost/api/monthly-budget/b-nov/reorder", "PUT", {
            section: "INCOMES",
            orderedIds: ["i1"],
          }),
          { params: Promise.resolve({ id: "b-nov" }) }
        )
      ).status
    ).toBe(423);

    // 400 invalid section / duplicate IDs
    const dupRes = await reorderMonthly(
      jsonRequest("http://localhost/api/monthly-budget/b-nov/reorder", "PUT", {
        section: "REGULAR_EXPENSES",
        orderedIds: ["e1", "e1"],
      }),
      { params: Promise.resolve({ id: "b-nov" }) }
    );
    expect(dupRes.status).toBe(400);

    // 404 budget owned by another user (IDOR)
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce(null);
    const foreignBudgetRes = await reorderMonthly(
      jsonRequest("http://localhost/api/monthly-budget/b-other/reorder", "PUT", {
        section: "INCOMES",
        orderedIds: ["i1"],
      }),
      { params: Promise.resolve({ id: "b-other" }) }
    );
    expect(foreignBudgetRes.status).toBe(404);

    // 404 cross-section ID (unexpected expense ID passed to REGULAR_EXPENSES)
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({ id: "b-nov" });
    prismaMock.monthlyExpense.findMany.mockResolvedValueOnce([
      { id: "e-reg-1", isUnexpected: false, sortOrder: 0 },
      { id: "e-unexp-1", isUnexpected: true, sortOrder: 1 },
    ]);
    const crossSectionRes = await reorderMonthly(
      jsonRequest("http://localhost/api/monthly-budget/b-nov/reorder", "PUT", {
        section: "REGULAR_EXPENSES",
        orderedIds: ["e-unexp-1"],
      }),
      { params: Promise.resolve({ id: "b-nov" }) }
    );
    expect(crossSectionRes.status).toBe(404);
    expect(txMock.monthlyExpense.updateMany).not.toHaveBeenCalled();

    // 200 valid REGULAR_EXPENSES reorder preserves unexpected partition and updates only changed rows
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({ id: "b-nov" });
    prismaMock.monthlyExpense.findMany.mockResolvedValueOnce([
      { id: "e1", isUnexpected: false, sortOrder: 0 },
      { id: "e2", isUnexpected: false, sortOrder: 1 },
      { id: "u1", isUnexpected: true, sortOrder: 2 },
    ]);
    const expRes = await reorderMonthly(
      jsonRequest("http://localhost/api/monthly-budget/b-nov/reorder", "PUT", {
        section: "REGULAR_EXPENSES",
        orderedIds: ["e2", "e1"],
      }),
      { params: Promise.resolve({ id: "b-nov" }) }
    );
    expect(expRes.status).toBe(200);
    expect(txMock.monthlyExpense.updateMany).toHaveBeenCalledTimes(2);
    expect(txMock.monthlyExpense.updateMany).toHaveBeenCalledWith({
      where: { id: "e2", budgetId: "b-nov", userId: USER_A.id },
      data: { sortOrder: 0 },
    });
    expect(txMock.monthlyExpense.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", budgetId: "b-nov", userId: USER_A.id },
      data: { sortOrder: 1 },
    });
    expect(invalidateUserMonthlyBudgetCachesMock).toHaveBeenCalledWith(USER_A.id);

    // 200 valid DEPOSIT_ALLOCATIONS reorder preserves withdrawals
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({ id: "b-nov" });
    prismaMock.monthlyAllocation.findMany.mockResolvedValueOnce([
      { id: "a1", kind: "LONG_TERM_DEPOSIT", sortOrder: 0 },
      { id: "a2", kind: "SAVINGS_DEPOSIT", sortOrder: 1 },
      { id: "w1", kind: "SAVINGS_WITHDRAWAL", sortOrder: 2 },
    ]);
    const allocRes = await reorderMonthly(
      jsonRequest("http://localhost/api/monthly-budget/b-nov/reorder", "PUT", {
        section: "DEPOSIT_ALLOCATIONS",
        orderedIds: ["a2", "a1"],
      }),
      { params: Promise.resolve({ id: "b-nov" }) }
    );
    expect(allocRes.status).toBe(200);
    expect(txMock.monthlyAllocation.updateMany).toHaveBeenCalledTimes(2);
    expect(txMock.monthlyAllocation.updateMany).toHaveBeenCalledWith({
      where: { id: "a2", budgetId: "b-nov", userId: USER_A.id },
      data: { sortOrder: 0 },
    });
    expect(txMock.monthlyAllocation.updateMany).toHaveBeenCalledWith({
      where: { id: "a1", budgetId: "b-nov", userId: USER_A.id },
      data: { sortOrder: 1 },
    });

    // 200 valid INCOMES reorder
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({ id: "b-nov" });
    prismaMock.monthlyIncome.findMany.mockResolvedValueOnce([
      { id: "i1", sortOrder: 0 },
      { id: "i2", sortOrder: 1 },
    ]);
    const incRes = await reorderMonthly(
      jsonRequest("http://localhost/api/monthly-budget/b-nov/reorder", "PUT", {
        section: "INCOMES",
        orderedIds: ["i2", "i1"],
      }),
      { params: Promise.resolve({ id: "b-nov" }) }
    );
    expect(incRes.status).toBe(200);
    expect(txMock.monthlyIncome.updateMany).toHaveBeenCalledTimes(2);
    expect(recordAuditEventMock).not.toHaveBeenCalled();
  });

  it("audits checkingBalance updates atomically on PATCH /api/monthly-budget/[id], skips no-ops, and blocks IDOR", async () => {
    // 404 for another user's budget
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce(null);
    const idorRes = await patchMonthlyBudget(
      jsonRequest("http://localhost/api/monthly-budget/b-other", "PATCH", {
        checkingBalance: 2500,
      }),
      { params: Promise.resolve({ id: "b-other" }) }
    );
    expect(idorRes.status).toBe(404);
    expect(recordAuditEventMock).not.toHaveBeenCalled();

    // 200 meaningful checkingBalance change -> records MONTHLY_BUDGET AuditEvent
    const beforeDate = new Date("2026-12-01T12:00:00.000Z");
    const afterDate = new Date("2026-12-02T12:00:00.000Z");
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-dec",
      year: 2026,
      month: 12,
      checkingBalance: 5000,
      reportDate: beforeDate,
      notes: null,
    });
    txMock.monthlyBudget.update.mockResolvedValueOnce({
      id: "b-dec",
      year: 2026,
      month: 12,
      checkingBalance: 4200,
      reportDate: afterDate,
      notes: null,
    });

    const updateRes = await patchMonthlyBudget(
      jsonRequest("http://localhost/api/monthly-budget/b-dec", "PATCH", {
        checkingBalance: 4200,
      }),
      { params: Promise.resolve({ id: "b-dec" }) }
    );
    expect(updateRes.status).toBe(200);
    const updateBody = await updateRes.json();
    expect(updateBody.budget.checkingBalance).toBe(4200);
    expect(recordAuditEventMock).toHaveBeenCalledTimes(1);
    expect(recordAuditEventMock).toHaveBeenCalledWith(
      txMock,
      expect.objectContaining({
        userId: USER_A.id,
        entityType: "MONTHLY_BUDGET",
        entityId: "b-dec",
        action: "UPDATE",
        beforeState: expect.objectContaining({ checkingBalance: 5000 }),
        afterState: expect.objectContaining({ checkingBalance: 4200 }),
      })
    );
    expect(invalidateUserMonthlyBudgetCachesMock).toHaveBeenCalledWith(
      USER_A.id
    );

    // 200 no-op same checkingBalance -> does NOT record redundant AuditEvent
    recordAuditEventMock.mockClear();
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-dec",
      year: 2026,
      month: 12,
      checkingBalance: 4200,
      reportDate: afterDate,
      notes: null,
    });
    txMock.monthlyBudget.update.mockResolvedValueOnce({
      id: "b-dec",
      year: 2026,
      month: 12,
      checkingBalance: 4200,
      reportDate: afterDate,
      notes: null,
    });

    const noopRes = await patchMonthlyBudget(
      jsonRequest("http://localhost/api/monthly-budget/b-dec", "PATCH", {
        checkingBalance: 4200,
      }),
      { params: Promise.resolve({ id: "b-dec" }) }
    );
    expect(noopRes.status).toBe(200);
    expect(recordAuditEventMock).not.toHaveBeenCalled();
  });

  it("enforces auth, app lock, validation, IDOR, open-only, and future-month guards on POST /api/monthly-budget/move-item", async () => {
    // 401 unauthenticated
    requireUserMock.mockRejectedValueOnce(new Error("UNAUTHORIZED"));
    expect(
      (
        await moveMonthlyItem(
          jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
            itemType: "EXPENSE",
            itemId: "e1",
            targetYear: 2027,
            targetMonth: 1,
          })
        )
      ).status
    ).toBe(401);

    // 423 app locked
    requireUserMock.mockRejectedValueOnce(new Error("APP_LOCKED"));
    expect(
      (
        await moveMonthlyItem(
          jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
            itemType: "EXPENSE",
            itemId: "e1",
            targetYear: 2027,
            targetMonth: 1,
          })
        )
      ).status
    ).toBe(423);

    // 400 invalid payload
    expect(
      (
        await moveMonthlyItem(
          jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
            itemType: "EXPENSE",
            itemId: "e1",
            targetYear: 2027,
            targetMonth: 13,
          })
        )
      ).status
    ).toBe(400);

    // 404 IDOR (item not owned by user)
    txMock.monthlyExpense.findFirst.mockResolvedValueOnce(null);
    const idorRes = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "EXPENSE",
        itemId: "e-other",
        targetYear: 2027,
        targetMonth: 1,
      })
    );
    expect(idorRes.status).toBe(404);
    expect(txMock.monthlyExpense.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "e-other", userId: USER_A.id },
      })
    );

    // 409 already completed expense
    txMock.monthlyExpense.findFirst.mockResolvedValueOnce({
      id: "e-paid",
      name: "Aluguel",
      isPaid: true,
      budget: { id: "b-dec", year: 2026, month: 12 },
    });
    const completedRes = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "EXPENSE",
        itemId: "e-paid",
        targetYear: 2027,
        targetMonth: 1,
      })
    );
    expect(completedRes.status).toBe(409);
    expect((await completedRes.json()).code).toBe("ITEM_ALREADY_COMPLETED");

    // 409 linked/executed allocation
    txMock.monthlyAllocation.findFirst.mockResolvedValueOnce({
      id: "a-linked",
      name: "Reserva",
      isExecuted: false,
      linkedMovementId: "mov-1",
      budget: { id: "b-dec", year: 2026, month: 12 },
    });
    const linkedRes = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "ALLOCATION",
        itemId: "a-linked",
        targetYear: 2027,
        targetMonth: 1,
      })
    );
    expect(linkedRes.status).toBe(409);
    expect((await linkedRes.json()).code).toBe("ITEM_ALREADY_COMPLETED");

    // 400 same or past target month
    txMock.monthlyExpense.findFirst.mockResolvedValueOnce({
      id: "e-open",
      name: "Gasto extra",
      isPaid: false,
      budget: { id: "b-dec", year: 2026, month: 12 },
    });
    const pastRes = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "EXPENSE",
        itemId: "e-open",
        targetYear: 2026,
        targetMonth: 12,
      })
    );
    expect(pastRes.status).toBe(400);
  });

  it("returns 409 TARGET_MONTH_NOT_FOUND when future month does not exist and createTargetMonth is false", async () => {
    txMock.monthlyExpense.findFirst.mockResolvedValueOnce({
      id: "e-extra",
      name: "Troca de pneus",
      isPaid: false,
      budget: { id: "b-dec", year: 2026, month: 12 },
    });
    txMock.monthlyBudget.findUnique.mockResolvedValueOnce(null);

    const res = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "EXPENSE",
        itemId: "e-extra",
        targetYear: 2027,
        targetMonth: 1,
        createTargetMonth: false,
      })
    );

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("TARGET_MONTH_NOT_FOUND");
    expect(body.targetYear).toBe(2027);
    expect(body.targetMonth).toBe(1);
    expect(txMock.monthlyBudget.create).not.toHaveBeenCalled();
    expect(txMock.monthlyExpense.update).not.toHaveBeenCalled();
  });

  it("moves an open expense to an existing future month and appends sortOrder", async () => {
    txMock.monthlyExpense.findFirst
      .mockResolvedValueOnce({
        id: "e-extra",
        name: "Troca de pneus",
        isPaid: false,
        budget: { id: "b-dec", year: 2026, month: 12 },
      })
      .mockResolvedValueOnce({ sortOrder: 4 });
    txMock.monthlyBudget.findUnique.mockResolvedValueOnce({
      id: "b-jan",
      year: 2027,
      month: 1,
    });
    txMock.monthlyExpense.update.mockResolvedValueOnce({ id: "e-extra" });

    const res = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "EXPENSE",
        itemId: "e-extra",
        targetYear: 2027,
        targetMonth: 1,
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      itemType: "EXPENSE",
      itemId: "e-extra",
      itemName: "Troca de pneus",
      sourceYear: 2026,
      sourceMonth: 12,
      targetBudget: {
        id: "b-jan",
        year: 2027,
        month: 1,
        labelShort: "Jan/2027",
      },
      createdTargetMonth: false,
      clonedFromBudget: false,
    });
    expect(txMock.monthlyExpense.update).toHaveBeenCalledWith({
      where: { id: "e-extra" },
      data: { budgetId: "b-jan", sortOrder: 5 },
    });
    expect(invalidateUserMonthlyBudgetCachesMock).toHaveBeenCalledWith(
      USER_A.id
    );
    expect(recordAuditEventMock).not.toHaveBeenCalled();
  });

  it("creates missing future month by cloning recurring items (without duplicating moved recurring item) and moves the item atomically", async () => {
    txMock.monthlyExpense.findFirst
      .mockResolvedValueOnce({
        id: "e-aluguel",
        name: "Aluguel",
        isPaid: false,
        budget: { id: "b-dec", year: 2026, month: 12 },
      })
      .mockResolvedValueOnce({ sortOrder: 0 });
    txMock.monthlyBudget.findUnique.mockResolvedValueOnce(null);
    txMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-dec",
      incomes: [
        {
          id: "i1",
          name: "Salário",
          amount: 10000,
          isReceived: true,
          isRecurring: true,
          sortOrder: 0,
        },
      ],
      expenses: [
        {
          id: "e-aluguel",
          name: "Aluguel",
          category: "BILL",
          amount: 4600,
          isUnexpected: false,
          isPaid: false,
          isRecurring: true,
          sortOrder: 0,
        },
        {
          id: "e-net",
          name: "Internet",
          category: "BILL",
          amount: 150,
          isUnexpected: false,
          isPaid: true,
          isRecurring: true,
          notes: "Débito automático dia 15",
          sortOrder: 1,
        },
      ],
      allocations: [
        {
          id: "a1",
          kind: "SAVINGS_DEPOSIT",
          name: "Reserva",
          savingsGoalId: "g-active",
          amount: 500,
          isExecuted: true,
          linkedMovementId: "mov-1",
          isRecurring: true,
          sortOrder: 0,
        },
      ],
    });
    txMock.savingsGoal.findMany.mockResolvedValueOnce([{ id: "g-active" }]);
    txMock.monthlyBudget.create.mockResolvedValueOnce({
      id: "b-jan",
      year: 2027,
      month: 1,
    });
    txMock.monthlyExpense.update.mockResolvedValueOnce({ id: "e-aluguel" });

    const res = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "EXPENSE",
        itemId: "e-aluguel",
        targetYear: 2027,
        targetMonth: 1,
        createTargetMonth: true,
        cloneFromBudgetId: "b-dec",
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.createdTargetMonth).toBe(true);
    expect(body.clonedFromBudget).toBe(true);
    expect(body.targetBudget).toEqual({
      id: "b-jan",
      year: 2027,
      month: 1,
      labelShort: "Jan/2027",
    });

    // Cloned expenses MUST exclude e-aluguel so it is not duplicated when moved
    expect(txMock.monthlyExpense.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: USER_A.id,
          budgetId: "b-jan",
          name: "Internet",
          notes: "Débito automático dia 15",
          isPaid: false,
        }),
      ],
    });
    expect(txMock.monthlyIncome.createMany).toHaveBeenCalledTimes(1);
    expect(txMock.monthlyAllocation.createMany).toHaveBeenCalledTimes(1);
    expect(txMock.monthlyExpense.update).toHaveBeenCalledWith({
      where: { id: "e-aluguel" },
      data: { budgetId: "b-jan", sortOrder: 1 },
    });
    expect(invalidateUserMonthlyBudgetCachesMock).toHaveBeenCalledWith(
      USER_A.id
    );
  });

  it("creates a blank future month when cloneFromBudgetId is null and moves an open income", async () => {
    txMock.monthlyIncome.findFirst
      .mockResolvedValueOnce({
        id: "i-bonus",
        name: "Reembolso",
        isReceived: false,
        budget: { id: "b-dec", year: 2026, month: 12 },
      })
      .mockResolvedValueOnce(null);
    txMock.monthlyBudget.findUnique.mockResolvedValueOnce(null);
    txMock.monthlyBudget.create.mockResolvedValueOnce({
      id: "b-jan",
      year: 2027,
      month: 1,
    });
    txMock.monthlyIncome.update.mockResolvedValueOnce({ id: "i-bonus" });

    const res = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "INCOME",
        itemId: "i-bonus",
        targetYear: 2027,
        targetMonth: 1,
        createTargetMonth: true,
        cloneFromBudgetId: null,
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.createdTargetMonth).toBe(true);
    expect(body.clonedFromBudget).toBe(false);
    expect(txMock.monthlyIncome.createMany).not.toHaveBeenCalled();
    expect(txMock.monthlyIncome.update).toHaveBeenCalledWith({
      where: { id: "i-bonus" },
      data: { budgetId: "b-jan", sortOrder: 0 },
    });
  });

  it("blocks IDOR on cloneFromBudgetId when creating a missing future month (404)", async () => {
    txMock.monthlyAllocation.findFirst.mockResolvedValueOnce({
      id: "a-open",
      name: "Viagem",
      isExecuted: false,
      linkedMovementId: null,
      budget: { id: "b-dec", year: 2026, month: 12 },
    });
    txMock.monthlyBudget.findUnique.mockResolvedValueOnce(null);
    txMock.monthlyBudget.findFirst.mockResolvedValueOnce(null);
    txMock.savingsGoal.findMany.mockResolvedValueOnce([]);

    const res = await moveMonthlyItem(
      jsonRequest("http://localhost/api/monthly-budget/move-item", "POST", {
        itemType: "ALLOCATION",
        itemId: "a-open",
        targetYear: 2027,
        targetMonth: 1,
        createTargetMonth: true,
        cloneFromBudgetId: "other-user-budget",
      })
    );

    expect(res.status).toBe(404);
    expect(txMock.monthlyBudget.create).not.toHaveBeenCalled();
    expect(txMock.monthlyAllocation.update).not.toHaveBeenCalled();
  });

  it("creates income, expense, and allocation with normalized notes and rejects notes over 2000 chars (400)", async () => {
    prismaMock.monthlyBudget.findFirst.mockResolvedValue({ id: "b-dec" });
    prismaMock.monthlyIncome.findFirst.mockResolvedValueOnce({ sortOrder: 1 });
    prismaMock.monthlyIncome.create.mockResolvedValueOnce({
      id: "i-new",
      name: "Salário",
      amount: 9000,
      isReceived: false,
      isRecurring: true,
      notes: "Cai no 5º dia útil\nItaú",
      sortOrder: 2,
    });

    const incRes = await createIncome(
      jsonRequest("http://localhost/api/monthly-budget/b-dec/incomes", "POST", {
        name: "Salário",
        amount: 9000,
        notes: "  Cai no 5º dia útil\nItaú  ",
      }),
      { params: Promise.resolve({ id: "b-dec" }) }
    );
    expect(incRes.status).toBe(201);
    expect(prismaMock.monthlyIncome.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER_A.id,
        budgetId: "b-dec",
        notes: "Cai no 5º dia útil\nItaú",
      }),
    });
    expect((await incRes.json()).income.notes).toBe("Cai no 5º dia útil\nItaú");

    prismaMock.monthlyExpense.findFirst.mockResolvedValueOnce(null);
    prismaMock.monthlyExpense.create.mockResolvedValueOnce({
      id: "e-new",
      name: "Aluguel",
      category: "BILL",
      amount: 4600,
      isUnexpected: false,
      isPaid: false,
      isRecurring: true,
      notes: null,
      sortOrder: 0,
    });
    const expRes = await createExpense(
      jsonRequest("http://localhost/api/monthly-budget/b-dec/expenses", "POST", {
        name: "Aluguel",
        amount: 4600,
        notes: "   ",
      }),
      { params: Promise.resolve({ id: "b-dec" }) }
    );
    expect(expRes.status).toBe(201);
    expect(prismaMock.monthlyExpense.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        notes: null,
      }),
    });

    prismaMock.monthlyAllocation.findFirst.mockResolvedValueOnce(null);
    prismaMock.monthlyAllocation.create.mockResolvedValueOnce({
      id: "a-new",
      kind: "LONG_TERM_DEPOSIT",
      name: "Longo prazo",
      savingsGoalId: null,
      savingsGoal: null,
      amount: 1000,
      isExecuted: false,
      linkedMovementId: null,
      isRecurring: true,
      notes: "Foco em ETFs EUA",
      sortOrder: 0,
    });
    const allocRes = await createAllocation(
      jsonRequest(
        "http://localhost/api/monthly-budget/b-dec/allocations",
        "POST",
        {
          kind: "LONG_TERM_DEPOSIT",
          name: "Longo prazo",
          amount: 1000,
          notes: "Foco em ETFs EUA",
        }
      ),
      { params: Promise.resolve({ id: "b-dec" }) }
    );
    expect(allocRes.status).toBe(201);
    expect((await allocRes.json()).allocation.notes).toBe("Foco em ETFs EUA");

    const tooLongRes = await createExpense(
      jsonRequest("http://localhost/api/monthly-budget/b-dec/expenses", "POST", {
        name: "Aluguel",
        amount: 4600,
        notes: "x".repeat(2001),
      }),
      { params: Promise.resolve({ id: "b-dec" }) }
    );
    expect(tooLongRes.status).toBe(400);
  });

  it("updates only notes on PATCH without touching checkingBalance and preserves existing notes on status-only PATCH", async () => {
    // 1. Notes-only PATCH on expense
    prismaMock.monthlyExpense.findFirst.mockResolvedValueOnce({
      id: "e1",
      budgetId: "b-dec",
      amount: 4600,
      isPaid: false,
    });
    prismaMock.monthlyExpense.update.mockResolvedValueOnce({
      id: "e1",
      name: "Aluguel",
      category: "BILL",
      amount: 4600,
      isUnexpected: false,
      isPaid: false,
      isRecurring: true,
      notes: "Vence dia 10 · Pix CNPJ",
      sortOrder: 0,
    });

    const noteRes = await patchExpense(
      jsonRequest("http://localhost/api/monthly-budget/expenses/e1", "PATCH", {
        notes: "  Vence dia 10 · Pix CNPJ  ",
      }),
      { params: Promise.resolve({ itemId: "e1" }) }
    );
    expect(noteRes.status).toBe(200);
    expect(prismaMock.monthlyExpense.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { notes: "Vence dia 10 · Pix CNPJ" },
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect((await noteRes.json()).expense.notes).toBe("Vence dia 10 · Pix CNPJ");

    // 2. Clearing notes via empty string sets notes: null
    prismaMock.monthlyIncome.findFirst.mockResolvedValueOnce({
      id: "i1",
      budgetId: "b-dec",
      amount: 5000,
      isReceived: false,
    });
    prismaMock.monthlyIncome.update.mockResolvedValueOnce({
      id: "i1",
      name: "Salário",
      amount: 5000,
      isReceived: false,
      isRecurring: true,
      notes: null,
      sortOrder: 0,
    });
    const clearRes = await patchIncome(
      jsonRequest("http://localhost/api/monthly-budget/incomes/i1", "PATCH", {
        notes: "   ",
      }),
      { params: Promise.resolve({ itemId: "i1" }) }
    );
    expect(clearRes.status).toBe(200);
    expect(prismaMock.monthlyIncome.update).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { notes: null },
    });

    // 3. Status-only PATCH omits notes from Prisma update payload so existing notes stay intact
    prismaMock.monthlyAllocation.findFirst.mockResolvedValueOnce({
      id: "a1",
      budgetId: "b-dec",
      kind: "LONG_TERM_DEPOSIT",
      amount: 1000,
      isExecuted: false,
    });
    prismaMock.monthlyAllocation.update.mockResolvedValueOnce({
      id: "a1",
      kind: "LONG_TERM_DEPOSIT",
      name: "Longo prazo",
      savingsGoalId: null,
      savingsGoal: null,
      amount: 1000,
      isExecuted: true,
      linkedMovementId: null,
      isRecurring: true,
      notes: "Nota preservada",
      sortOrder: 0,
    });

    const toggleRes = await patchAllocation(
      jsonRequest(
        "http://localhost/api/monthly-budget/allocations/a1",
        "PATCH",
        { isExecuted: true }
      ),
      { params: Promise.resolve({ itemId: "a1" }) }
    );
    expect(toggleRes.status).toBe(200);
    const allocUpdateArgs = prismaMock.monthlyAllocation.update.mock.calls[0][0];
    expect(allocUpdateArgs.where).toEqual({ id: "a1" });
    expect(allocUpdateArgs.data).toMatchObject({ isExecuted: true });
    expect(allocUpdateArgs.data).not.toHaveProperty("notes");
    expect((await toggleRes.json()).allocation.notes).toBe("Nota preservada");
  });

  it("propagates recurring item notes when cloning a new month via POST /api/monthly-budget", async () => {
    prismaMock.monthlyBudget.findUnique.mockResolvedValueOnce(null);
    prismaMock.monthlyBudget.findFirst.mockResolvedValueOnce({
      id: "b-dec",
      incomes: [
        {
          id: "i1",
          name: "Salário",
          amount: 9000,
          isReceived: true,
          isRecurring: true,
          notes: "5º dia útil",
          sortOrder: 0,
        },
      ],
      expenses: [
        {
          id: "e1",
          name: "Aluguel",
          category: "BILL",
          amount: 4600,
          isUnexpected: false,
          isPaid: true,
          isRecurring: true,
          notes: "Reajuste em maio",
          sortOrder: 0,
        },
      ],
      allocations: [
        {
          id: "a1",
          kind: "SAVINGS_DEPOSIT",
          name: "Reserva",
          savingsGoalId: "g-res",
          amount: 500,
          isExecuted: true,
          linkedMovementId: "mov-1",
          isRecurring: true,
          notes: "Tesouro Selic",
          sortOrder: 0,
        },
      ],
    });
    prismaMock.savingsGoal.findMany.mockResolvedValueOnce([{ id: "g-res" }]);
    txMock.monthlyBudget.create.mockResolvedValueOnce({
      id: "b-jan",
      year: 2027,
      month: 1,
    });

    const res = await createMonthly(
      jsonRequest("http://localhost/api/monthly-budget", "POST", {
        year: 2027,
        month: 1,
        cloneFromBudgetId: "b-dec",
      })
    );

    expect(res.status).toBe(201);
    expect(txMock.monthlyIncome.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          name: "Salário",
          notes: "5º dia útil",
          isReceived: false,
        }),
      ],
    });
    expect(txMock.monthlyExpense.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          name: "Aluguel",
          notes: "Reajuste em maio",
          isPaid: false,
        }),
      ],
    });
    expect(txMock.monthlyAllocation.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          name: "Reserva",
          notes: "Tesouro Selic",
          isExecuted: false,
        }),
      ],
    });
  });
});
