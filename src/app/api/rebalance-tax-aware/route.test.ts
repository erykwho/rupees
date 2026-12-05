import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireUserMock,
  loadUserPortfolioMock,
  computeTaxAwareRebalancePlanMock,
} = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
  loadUserPortfolioMock: vi.fn(),
  computeTaxAwareRebalancePlanMock: vi.fn(),
}));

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

vi.mock("@/lib/portfolio-loader", () => ({
  loadCachedUserPortfolio: loadUserPortfolioMock,
}));

vi.mock("@/lib/domain/calculations", () => ({
  computeTaxAwareRebalancePlan: computeTaxAwareRebalancePlanMock,
}));

import { POST } from "@/app/api/rebalance-tax-aware/route";

const USER_A = { id: "user-a", email: "a@example.com" };

function postReq(body: unknown): Request {
  return new Request("http://localhost/api/rebalance-tax-aware", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("API POST /api/rebalance-tax-aware", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER_A);
  });

  it("returns 401 when unauthenticated and 423 when App Lock is locked", async () => {
    requireUserMock.mockRejectedValueOnce(new Error("UNAUTHORIZED"));
    expect((await POST(postReq({ newCashBRL: 0 }))).status).toBe(401);

    requireUserMock.mockRejectedValueOnce(new Error("APP_LOCKED"));
    expect((await POST(postReq({ newCashBRL: 0 }))).status).toBe(423);
  });

  it("validates payload with Zod (400 on negative cash or invalid targetMode)", async () => {
    expect((await POST(postReq({ newCashBRL: -50 }))).status).toBe(400);
    expect(
      (await POST(postReq({ newCashBRL: 0, targetMode: "INVALID" }))).status
    ).toBe(400);
    expect(loadUserPortfolioMock).not.toHaveBeenCalled();
  });

  it("scopes portfolio load strictly by userId and forwards defaults and explicit flags", async () => {
    const mockSummary = { totalInvestedValueBRL: 100_000 };
    const mockTaxContext = {
      referenceDateISO: "2026-11-29",
      referenceMonthISO: "2026-11",
      brStockMonthlySoldBRL: 0,
      brStockExemptionLimitBRL: 20_000,
      brStockExemptionRemainingBRL: 20_000,
      fixedIncomeFirstBuyDateByAssetId: {},
    };
    const mockPlan = { totalGrossSellBRL: 0, totalEstimatedTaxBRL: 0 };

    loadUserPortfolioMock.mockResolvedValue({
      summary: mockSummary,
      taxContext: mockTaxContext,
    });
    computeTaxAwareRebalancePlanMock.mockReturnValue(mockPlan);

    const res = await POST(
      postReq({
        newCashBRL: 2000,
        targetMode: "EXACT_TARGET",
        zeroTaxOnly: true,
        respectSectorGoals: false,
      })
    );

    expect(res.status).toBe(200);
    expect(loadUserPortfolioMock).toHaveBeenCalledWith(USER_A.id);
    expect(computeTaxAwareRebalancePlanMock).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: mockSummary,
        taxContext: mockTaxContext,
        newCashBRL: 2000,
        targetMode: "EXACT_TARGET",
        zeroTaxOnly: true,
        respectBr20kExemption: true,
        includeExitPlannedSells: true,
        includeFixedIncomeSells: false,
        reserveTaxFromProceeds: true,
        respectSectorGoals: false,
      })
    );
  });
});
