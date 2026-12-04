import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireUserMock,
  loadUserPortfolioMock,
  loadCachedUserPortfolioMock,
  loadUserEvolutionMock,
  loadCachedUserEvolutionMock,
  loadUserFixedIncomeMock,
  loadCachedUserFixedIncomeMock,
  listAuditEventsMock,
  revertAuditEventMock,
  searchTickersForClassMock,
  computeContributionPlanMock,
  MockRevertConflictError,
} = vi.hoisted(() => {
  class RevertConflictError extends Error {
    status: number;
    constructor(message: string, status = 409) {
      super(message);
      this.status = status;
    }
  }
  return {
    requireUserMock: vi.fn(),
    loadUserPortfolioMock: vi.fn(),
    loadCachedUserPortfolioMock: vi.fn(),
    loadUserEvolutionMock: vi.fn(),
    loadCachedUserEvolutionMock: vi.fn(),
    loadUserFixedIncomeMock: vi.fn(),
    loadCachedUserFixedIncomeMock: vi.fn(),
    listAuditEventsMock: vi.fn(),
    revertAuditEventMock: vi.fn(),
    searchTickersForClassMock: vi.fn(),
    computeContributionPlanMock: vi.fn(),
    MockRevertConflictError: RevertConflictError,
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

vi.mock("@/lib/portfolio-loader", () => ({
  loadUserPortfolio: loadUserPortfolioMock,
  loadCachedUserPortfolio: loadCachedUserPortfolioMock,
}));
vi.mock("@/lib/evolution-loader", () => ({
  loadUserEvolution: loadUserEvolutionMock,
  loadCachedUserEvolution: loadCachedUserEvolutionMock,
}));
vi.mock("@/lib/fixed-income-loader", () => ({
  loadUserFixedIncome: loadUserFixedIncomeMock,
  loadCachedUserFixedIncome: loadCachedUserFixedIncomeMock,
}));
vi.mock("@/lib/audit-service", () => ({
  listAuditEvents: listAuditEventsMock,
  revertAuditEvent: revertAuditEventMock,
  RevertConflictError: MockRevertConflictError,
}));
vi.mock("@/lib/ticker-validator", () => ({
  searchTickersForClass: searchTickersForClassMock,
}));
vi.mock("@/lib/domain/calculations", () => ({
  computeContributionPlan: computeContributionPlanMock,
}));

import { GET as getPortfolio } from "@/app/api/portfolio/route";
import { GET as getEvolution } from "@/app/api/evolution/route";
import { GET as getFixedIncome } from "@/app/api/fixed-income/route";
import { POST as postContributionPlan } from "@/app/api/contribution-plan/route";
import { GET as getEvents } from "@/app/api/events/route";
import { POST as postRevertEvent } from "@/app/api/events/[id]/revert/route";
import { GET as getTickersSearch } from "@/app/api/tickers/search/route";

const USER_A = { id: "user-a", email: "a@example.com" };

describe("API Analytics, Contribution Plan, Events & Tickers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER_A);
  });

  it("retorna 401 quando não autenticado em todas as rotas analíticas e auxiliares", async () => {
    requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));

    expect(
      (await getPortfolio(new Request("http://localhost/api/portfolio"))).status
    ).toBe(401);
    expect(
      (await getEvolution(new Request("http://localhost/api/evolution"))).status
    ).toBe(401);
    expect(
      (await getFixedIncome(new Request("http://localhost/api/fixed-income")))
        .status
    ).toBe(401);
    expect(
      (
        await postContributionPlan(
          new Request("http://localhost/api/contribution-plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amountBRL: 1000 }),
          })
        )
      ).status
    ).toBe(401);
    expect(
      (await getEvents(new Request("http://localhost/api/events"))).status
    ).toBe(401);
    expect(
      (
        await postRevertEvent(
          new Request("http://localhost/api/events/e1/revert", {
            method: "POST",
          }),
          { params: Promise.resolve({ id: "e1" }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await getTickersSearch(
          new Request(
            "http://localhost/api/tickers/search?q=ITUB&assetClass=BR_STOCK"
          )
        )
      ).status
    ).toBe(401);
  });

  it("retorna 423 quando App Lock está bloqueado", async () => {
    requireUserMock.mockRejectedValue(new Error("APP_LOCKED"));
    expect(
      (await getPortfolio(new Request("http://localhost/api/portfolio"))).status
    ).toBe(423);
  });

  it("escopa chamadas de portfolio, evolution, fixed-income e events estritamente por userId", async () => {
    loadUserPortfolioMock.mockResolvedValue({ summary: {} });
    loadUserEvolutionMock.mockResolvedValue({ series: [] });
    loadUserFixedIncomeMock.mockResolvedValue({ items: [] });
    listAuditEventsMock.mockResolvedValue({ events: [], nextCursor: null });

    await getPortfolio(new Request("http://localhost/api/portfolio?refresh=1"));
    expect(loadUserPortfolioMock).toHaveBeenCalledWith(USER_A.id, {
      forceRefreshQuotes: true,
    });

    await getEvolution(new Request("http://localhost/api/evolution?refresh=1"));
    expect(loadUserEvolutionMock).toHaveBeenCalledWith(USER_A.id, {
      forceRefresh: true,
      includePension: false,
    });

    // Normal reads go through the per-user cache (Invariant #8)
    loadCachedUserPortfolioMock.mockResolvedValue({ summary: {} });
    loadCachedUserEvolutionMock.mockResolvedValue({ series: [] });
    loadCachedUserFixedIncomeMock.mockResolvedValue({ items: [] });
    await getPortfolio(new Request("http://localhost/api/portfolio"));
    expect(loadCachedUserPortfolioMock).toHaveBeenCalledWith(USER_A.id);
    await getEvolution(
      new Request("http://localhost/api/evolution?includePension=1")
    );
    expect(loadCachedUserEvolutionMock).toHaveBeenCalledWith(USER_A.id, {
      includePension: true,
    });
    await getFixedIncome(new Request("http://localhost/api/fixed-income"));
    expect(loadCachedUserFixedIncomeMock).toHaveBeenCalledWith(USER_A.id);
    expect(loadUserPortfolioMock).toHaveBeenCalledTimes(1);
    expect(loadUserEvolutionMock).toHaveBeenCalledTimes(1);

    await getFixedIncome(
      new Request("http://localhost/api/fixed-income?refresh=true")
    );
    expect(loadUserFixedIncomeMock).toHaveBeenCalledWith(USER_A.id, {
      forceRefreshBenchmarks: true,
    });

    await getEvents(
      new Request("http://localhost/api/events?entityType=ASSET&action=CREATE")
    );
    expect(listAuditEventsMock).toHaveBeenCalledWith(
      USER_A.id,
      expect.objectContaining({
        entityType: "ASSET",
        action: "CREATE",
      })
    );
  });

  it("valida payload do /api/contribution-plan com Zod (400 em valor negativo, maxAssets ou strategy inválidos)", async () => {
    const res = await postContributionPlan(
      new Request("http://localhost/api/contribution-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountBRL: -100, maxAssets: 0 }),
      })
    );
    expect(res.status).toBe(400);
    expect(loadCachedUserPortfolioMock).not.toHaveBeenCalled();

    const invalidStrategyRes = await postContributionPlan(
      new Request("http://localhost/api/contribution-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountBRL: 1000, strategy: "UNKNOWN" }),
      })
    );
    expect(invalidStrategyRes.status).toBe(400);
    expect(loadCachedUserPortfolioMock).not.toHaveBeenCalled();
  });

  it("encaminha strategy padrão RELATIVE e opções explícitas em POST /api/contribution-plan", async () => {
    const mockSummary = { totalInvestedValueBRL: 10000 };
    loadCachedUserPortfolioMock.mockResolvedValue({ summary: mockSummary });
    computeContributionPlanMock.mockReturnValue({
      amountBRL: 1000,
      totalAllocatedBRL: 1000,
      remainingBRL: 0,
      usdBrl: 5.5,
      strategy: "RELATIVE",
      suggestions: [],
      classImpacts: [],
      totalDriftBeforePp: 0,
      totalDriftAfterPp: 0,
    });

    const defaultRes = await postContributionPlan(
      new Request("http://localhost/api/contribution-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountBRL: 1000 }),
      })
    );
    expect(defaultRes.status).toBe(200);
    expect(computeContributionPlanMock).toHaveBeenCalledWith({
      summary: mockSummary,
      amountBRL: 1000,
      maxAssets: 3,
      ignoredClasses: undefined,
      ignoredTickers: undefined,
      strategy: "RELATIVE",
      respectSectorGoals: true,
    });

    const explicitRes = await postContributionPlan(
      new Request("http://localhost/api/contribution-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountBRL: 2500,
          maxAssets: 5,
          ignoredClasses: ["US_REIT"],
          ignoredTickers: ["WEGE3"],
          strategy: "ABSOLUTE",
          respectSectorGoals: false,
        }),
      })
    );
    expect(explicitRes.status).toBe(200);
    expect(computeContributionPlanMock).toHaveBeenLastCalledWith({
      summary: mockSummary,
      amountBRL: 2500,
      maxAssets: 5,
      ignoredClasses: ["US_REIT"],
      ignoredTickers: ["WEGE3"],
      strategy: "ABSOLUTE",
      respectSectorGoals: false,
    });
  });

  it("propaga status de RevertConflictError em POST /api/events/[id]/revert", async () => {
    revertAuditEventMock.mockRejectedValue(
      new MockRevertConflictError("Evento não encontrado", 404)
    );

    const res = await postRevertEvent(
      new Request("http://localhost/api/events/foreign/revert", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "foreign" }) }
    );
    expect(res.status).toBe(404);
    expect(revertAuditEventMock).toHaveBeenCalledWith(USER_A.id, "foreign");
  });
});
