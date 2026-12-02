import { describe, expect, it } from "vitest";
import {
  ALL_DASHBOARD_WIDGET_IDS,
  areDashboardConfigsEqual,
  buildMonthlyPendingSnapshot,
  createDefaultDashboardConfig,
  dashboardConfigInputSchema,
  describeWidgetOptions,
  getRequiredPillars,
  moveDashboardWidget,
  normalizeDashboardConfig,
  selectSavingsGoalsForWidget,
  type DashboardConfig,
} from "@/lib/domain/dashboard-config";
import type { MonthlyBudgetSummary } from "@/lib/domain/monthly-budget";
import type { SavingsGoalSummary } from "@/lib/domain/savings";

describe("dashboard-config domain", () => {
  it("provides the balanced default preset with 4 active widgets across all 3 pillars", () => {
    const config = createDefaultDashboardConfig();

    expect(config.version).toBe(1);
    expect(config.showQuickTransactionButton).toBe(true);
    expect(config.widgets.map((w) => w.id)).toEqual(ALL_DASHBOARD_WIDGET_IDS);

    const enabledIds = config.widgets
      .filter((w) => w.enabled)
      .map((w) => w.id);
    expect(enabledIds).toEqual([
      "monthly_summary",
      "savings_summary",
      "portfolio_summary",
      "rebalance_next",
    ]);

    expect(getRequiredPillars(config)).toEqual({
      today: true,
      tomorrow: true,
      longTerm: true,
      dividends: false,
      pension: false,
    });
  });

  it("normalizes null, undefined, and malformed inputs back to the default config", () => {
    const fallback = createDefaultDashboardConfig();

    expect(normalizeDashboardConfig(null)).toEqual(fallback);
    expect(normalizeDashboardConfig(undefined)).toEqual(fallback);
    expect(normalizeDashboardConfig("corrupted")).toEqual(fallback);
    expect(normalizeDashboardConfig({ version: 1, widgets: [] })).toEqual(
      fallback
    );
    expect(
      normalizeDashboardConfig({
        version: 1,
        widgets: [{ id: "unknown_widget", enabled: true }],
      })
    ).toEqual(fallback);
  });

  it("deduplicates widgets, drops unknown IDs, preserves custom order, and appends missing catalog widgets disabled", () => {
    const normalized = normalizeDashboardConfig({
      version: 1,
      showQuickTransactionButton: false,
      widgets: [
        {
          id: "allocation_overview",
          enabled: true,
          options: { mode: "macro" },
        },
        {
          id: "does_not_exist",
          enabled: true,
        },
        {
          id: "allocation_overview",
          enabled: false,
          options: { mode: "class" },
        },
        {
          id: "monthly_summary",
          enabled: true,
          options: {
            metrics: ["finalSurplus", "finalSurplus", "invalidMetric"],
          },
        },
      ],
    });

    expect(normalized.showQuickTransactionButton).toBe(false);
    expect(normalized.widgets.map((w) => w.id)).toEqual([
      "allocation_overview",
      "monthly_summary",
      "savings_summary",
      "portfolio_summary",
      "rebalance_next",
      "monthly_pending",
      "savings_goals",
      "dividends_summary",
      "pension_summary",
    ]);

    expect(normalized.widgets[0]).toEqual({
      id: "allocation_overview",
      enabled: true,
      options: { mode: "macro" },
    });
    expect(normalized.widgets[1]).toEqual({
      id: "monthly_summary",
      enabled: true,
      options: { metrics: ["finalSurplus"] },
    });
    // Newly appended widgets default to disabled so existing layouts never expand unexpectedly
    for (const appended of normalized.widgets.slice(2)) {
      expect(appended.enabled).toBe(false);
    }
  });

  it("sanitizes invalid per-widget options safely without throwing", () => {
    const normalized = normalizeDashboardConfig({
      version: 1,
      showQuickTransactionButton: true,
      widgets: [
        {
          id: "monthly_pending",
          enabled: true,
          options: {
            includeExpenses: false,
            includeIncomes: false,
            includeAllocations: false,
            limit: 99,
          },
        },
        {
          id: "rebalance_next",
          enabled: true,
          options: { limit: 42 },
        },
        {
          id: "savings_goals",
          enabled: true,
          options: {
            limit: 100,
            includeEmergencyReserve: "yes",
            includeWithoutTarget: false,
          },
        },
        {
          id: "portfolio_summary",
          enabled: true,
          options: { metrics: [] },
        },
        {
          id: "dividends_summary",
          enabled: true,
          options: { showGoalProgress: "nope", taxMode: "INVALID" },
        },
        {
          id: "pension_summary",
          enabled: true,
          options: { showPgblProgress: "bad", showNetValue: false },
        },
      ],
    });

    const monthlyPending = normalized.widgets.find(
      (w) => w.id === "monthly_pending"
    );
    expect(monthlyPending).toEqual({
      id: "monthly_pending",
      enabled: true,
      options: {
        includeExpenses: true,
        includeIncomes: true,
        includeAllocations: true,
        limit: 5,
      },
    });

    const rebalanceNext = normalized.widgets.find(
      (w) => w.id === "rebalance_next"
    );
    expect(rebalanceNext).toEqual({
      id: "rebalance_next",
      enabled: true,
      options: { limit: 3 },
    });

    const savingsGoals = normalized.widgets.find(
      (w) => w.id === "savings_goals"
    );
    expect(savingsGoals).toEqual({
      id: "savings_goals",
      enabled: true,
      options: {
        limit: 5,
        includeEmergencyReserve: false,
        includeWithoutTarget: false,
      },
    });

    const portfolioSummary = normalized.widgets.find(
      (w) => w.id === "portfolio_summary"
    );
    expect(portfolioSummary).toEqual({
      id: "portfolio_summary",
      enabled: true,
      options: { metrics: ["totalInvested", "profitLoss", "counts"] },
    });

    const dividendsSummary = normalized.widgets.find(
      (w) => w.id === "dividends_summary"
    );
    expect(dividendsSummary).toEqual({
      id: "dividends_summary",
      enabled: true,
      options: {
        showGoalProgress: true,
        showNextPayment: true,
        taxMode: "NET",
      },
    });

    const pensionSummary = normalized.widgets.find(
      (w) => w.id === "pension_summary"
    );
    expect(pensionSummary).toEqual({
      id: "pension_summary",
      enabled: true,
      options: {
        showPgblProgress: true,
        showNetValue: false,
      },
    });
  });

  it("computes required pillars exclusively from enabled widgets", () => {
    const base = createDefaultDashboardConfig();

    const onlyToday: DashboardConfig = {
      ...base,
      widgets: base.widgets.map((w) => ({
        ...w,
        enabled: w.id === "monthly_pending",
      })),
    };
    expect(getRequiredPillars(onlyToday)).toEqual({
      today: true,
      tomorrow: false,
      longTerm: false,
      dividends: false,
      pension: false,
    });

    const onlyTomorrow: DashboardConfig = {
      ...base,
      widgets: base.widgets.map((w) => ({
        ...w,
        enabled: w.id === "savings_goals",
      })),
    };
    expect(getRequiredPillars(onlyTomorrow)).toEqual({
      today: false,
      tomorrow: true,
      longTerm: false,
      dividends: false,
      pension: false,
    });

    const onlyDividends: DashboardConfig = {
      ...base,
      widgets: base.widgets.map((w) => ({
        ...w,
        enabled: w.id === "dividends_summary",
      })),
    };
    expect(getRequiredPillars(onlyDividends)).toEqual({
      today: false,
      tomorrow: false,
      longTerm: false,
      dividends: true,
      pension: false,
    });

    const onlyPension: DashboardConfig = {
      ...base,
      widgets: base.widgets.map((w) => ({
        ...w,
        enabled: w.id === "pension_summary",
      })),
    };
    expect(getRequiredPillars(onlyPension)).toEqual({
      today: false,
      tomorrow: false,
      longTerm: false,
      dividends: false,
      pension: true,
    });

    const allDisabled: DashboardConfig = {
      ...base,
      widgets: base.widgets.map((w) => ({ ...w, enabled: false })),
    };
    expect(getRequiredPillars(allDisabled)).toEqual({
      today: false,
      tomorrow: false,
      longTerm: false,
      dividends: false,
      pension: false,
    });
  });

  it("moves widgets cleanly up and down while clamping at boundaries", () => {
    const initial = createDefaultDashboardConfig().widgets;

    // Clamped at top
    expect(
      moveDashboardWidget(initial, initial[0].id, "up").map((w) => w.id)
    ).toEqual(initial.map((w) => w.id));

    // Move second item up to first
    const movedUp = moveDashboardWidget(initial, initial[1].id, "up");
    expect(movedUp[0].id).toBe(initial[1].id);
    expect(movedUp[1].id).toBe(initial[0].id);

    // Move first item down to second
    const movedDown = moveDashboardWidget(initial, initial[0].id, "down");
    expect(movedDown[0].id).toBe(initial[1].id);
    expect(movedDown[1].id).toBe(initial[0].id);

    // Clamped at bottom
    const lastId = initial[initial.length - 1].id;
    expect(
      moveDashboardWidget(initial, lastId, "down").map((w) => w.id)
    ).toEqual(initial.map((w) => w.id));
  });

  it("validates strict API payloads with Zod and rejects invalid configs", () => {
    const valid = createDefaultDashboardConfig();
    expect(dashboardConfigInputSchema.safeParse(valid).success).toBe(true);

    // Reject duplicate widgets
    const duplicate = {
      ...valid,
      widgets: [valid.widgets[0], valid.widgets[0]],
    };
    expect(dashboardConfigInputSchema.safeParse(duplicate).success).toBe(false);

    // Reject empty monthly_summary metrics
    const emptyMetrics = {
      ...valid,
      widgets: valid.widgets.map((w) =>
        w.id === "monthly_summary"
          ? { ...w, options: { metrics: [] } }
          : w
      ),
    };
    expect(dashboardConfigInputSchema.safeParse(emptyMetrics).success).toBe(
      false
    );

    // Reject monthly_pending with all categories disabled
    const noPendingTypes = {
      ...valid,
      widgets: valid.widgets.map((w) =>
        w.id === "monthly_pending"
          ? {
              ...w,
              options: {
                includeExpenses: false,
                includeIncomes: false,
                includeAllocations: false,
                limit: 5,
              },
            }
          : w
      ),
    };
    expect(dashboardConfigInputSchema.safeParse(noPendingTypes).success).toBe(
      false
    );

    // Accept new managerial metrics in monthly_summary alongside cash-flow metrics
    const withManagerialMetrics = {
      ...valid,
      widgets: valid.widgets.map((w) =>
        w.id === "monthly_summary"
          ? {
              ...w,
              options: {
                metrics: [
                  "monthlyResult",
                  "netSavingsFlow",
                  "totalExpenses",
                  "realAvailableCash",
                  "pendingExpenses",
                  "finalSurplus",
                ] as const,
              },
            }
          : w
      ),
    };
    expect(
      dashboardConfigInputSchema.safeParse(withManagerialMetrics).success
    ).toBe(true);
    const normalizedManagerial = normalizeDashboardConfig(
      withManagerialMetrics
    );
    const monthlyWidget = normalizedManagerial.widgets.find(
      (w) => w.id === "monthly_summary"
    );
    expect(monthlyWidget?.id === "monthly_summary" && monthlyWidget.options.metrics).toEqual([
      "monthlyResult",
      "netSavingsFlow",
      "totalExpenses",
      "realAvailableCash",
      "pendingExpenses",
      "finalSurplus",
    ]);
  });

  it("detects equality and generates concise option summaries", () => {
    const a = createDefaultDashboardConfig();
    const b = createDefaultDashboardConfig();
    expect(areDashboardConfigsEqual(a, b)).toBe(true);

    b.showQuickTransactionButton = false;
    expect(areDashboardConfigsEqual(a, b)).toBe(false);

    for (const widget of a.widgets) {
      expect(describeWidgetOptions(widget).length).toBeGreaterThan(0);
    }
  });

  it("extracts pending monthly items accurately with separated category totals", () => {
    const budget: MonthlyBudgetSummary = {
      id: "b1",
      year: 2026,
      month: 11,
      labelShort: "Nov/26",
      labelLong: "Novembro 2026",
      checkingBalance: 5000,
      reportDate: "2026-11-15T00:00:00.000Z",
      notes: null,
      incomes: [
        {
          id: "i1",
          name: "Salário",
          amount: 10000,
          isReceived: true,
          isRecurring: true,
          sortOrder: 0,
        },
        {
          id: "i2",
          name: "Freela",
          amount: 1500,
          isReceived: false,
          isRecurring: false,
          sortOrder: 1,
        },
      ],
      regularExpenses: [],
      unexpectedExpenses: [],
      expenses: [
        {
          id: "e1",
          name: "Aluguel",
          category: "BILL",
          amount: 2500,
          isUnexpected: false,
          isPaid: false,
          isRecurring: true,
          sortOrder: 0,
          sharePct: 50,
        },
        {
          id: "e2",
          name: "Internet",
          category: "BILL",
          amount: 120,
          isUnexpected: false,
          isPaid: true,
          isRecurring: true,
          sortOrder: 1,
          sharePct: 2,
        },
        {
          id: "e3",
          name: "Conserto",
          category: "VARIABLE",
          amount: 400,
          isUnexpected: true,
          isPaid: false,
          isRecurring: false,
          sortOrder: 2,
          sharePct: 8,
        },
      ],
      depositAllocations: [],
      withdrawalAllocations: [],
      allocations: [
        {
          id: "a1",
          kind: "LONG_TERM_DEPOSIT",
          name: "Aporte Carteira",
          savingsGoalId: null,
          amount: 2000,
          isExecuted: false,
          linkedMovementId: null,
          isRecurring: true,
          sortOrder: 0,
        },
        {
          id: "a2",
          kind: "SAVINGS_WITHDRAWAL",
          name: "Saque Viagem",
          savingsGoalId: "g1",
          amount: 600,
          isExecuted: false,
          linkedMovementId: null,
          isRecurring: false,
          sortOrder: 1,
        },
      ],
      totals: {
        totalIncomeBRL: 11500,
        receivedIncomeBRL: 10000,
        pendingIncomeBRL: 1500,
        taxExpensesBRL: 0,
        netIncomeBRL: 11500,
        cashPlusPendingIncomeBRL: 6500,
        totalSavingsWithdrawalsBRL: 600,
        executedSavingsWithdrawalsBRL: 0,
        pendingSavingsWithdrawalsBRL: 600,
        realAvailableCashBRL: 7100,
        totalExpensesBRL: 3020,
        regularExpensesBRL: 2620,
        unexpectedExpensesBRL: 400,
        paidExpensesBRL: 120,
        pendingExpensesBRL: 2900,
        surplusBeforeInvestmentsBRL: 4200,
        plannedInvestmentsBRL: 2000,
        alreadyInvestedBRL: 0,
        pendingInvestmentsBRL: 2000,
        finalSurplusBRL: 2200,
        monthlyResultBRL: 8480,
        regularResultBRL: 8880,
        netSavingsFlowBRL: 1400,
        expenseCommitmentPct: 26.26,
        netSavingsRatePct: 12.17,
        resultStatus: "SURPLUS",
        isMonthSettled: false,
        pendingIncomeCount: 1,
        pendingExpenseCount: 2,
        pendingAllocationCount: 2,
      },
    };

    const snapshot = buildMonthlyPendingSnapshot(budget, {
      includeExpenses: true,
      includeIncomes: true,
      includeAllocations: true,
      limit: 3,
    });

    expect(snapshot.totalCount).toBe(5);
    expect(snapshot.items).toHaveLength(3);
    expect(snapshot.hiddenCount).toBe(2);
    expect(snapshot.counts).toEqual({
      expenses: 2,
      incomes: 1,
      allocations: 2,
    });
    expect(snapshot.totals).toEqual({
      expensesBRL: 2900,
      incomesBRL: 1500,
      allocationsBRL: 2000,
    });
    expect(snapshot.items[1].badgeLabel).toBe("Imprevisto");
  });

  it("filters and slices savings goals according to widget options", () => {
    const goals: SavingsGoalSummary[] = [
      {
        id: "g-reserve",
        name: "Reserva de Emergência",
        targetAmount: 30000,
        targetDate: null,
        isEmergencyReserve: true,
        isClosed: false,
        sortOrder: 0,
        currentBalanceBRL: 20000,
        remainingMonths: null,
        missingAmountBRL: 10000,
        requiredMonthlyBRL: null,
        progressPct: 66.67,
        movementCount: 3,
        lastVehicleId: "v1",
        lastVehicleName: "Nubank",
      },
      {
        id: "g-trip",
        name: "Viagem",
        targetAmount: 10000,
        targetDate: "2027-06-01",
        isEmergencyReserve: false,
        isClosed: false,
        sortOrder: 1,
        currentBalanceBRL: 4000,
        remainingMonths: 6,
        missingAmountBRL: 6000,
        requiredMonthlyBRL: 1000,
        progressPct: 40,
        movementCount: 2,
        lastVehicleId: "v1",
        lastVehicleName: "Nubank",
      },
      {
        id: "g-open",
        name: "Fundo Livre",
        targetAmount: null,
        targetDate: null,
        isEmergencyReserve: false,
        isClosed: false,
        sortOrder: 2,
        currentBalanceBRL: 1500,
        remainingMonths: null,
        missingAmountBRL: null,
        requiredMonthlyBRL: null,
        progressPct: null,
        movementCount: 1,
        lastVehicleId: "v1",
        lastVehicleName: "Nubank",
      },
    ];

    const withoutReserveOrOpen = selectSavingsGoalsForWidget(goals, {
      limit: 5,
      includeEmergencyReserve: false,
      includeWithoutTarget: false,
    });
    expect(withoutReserveOrOpen.goals.map((g) => g.id)).toEqual(["g-trip"]);
    expect(withoutReserveOrOpen.hiddenCount).toBe(0);

    const allIncluded = selectSavingsGoalsForWidget(goals, {
      limit: "all",
      includeEmergencyReserve: true,
      includeWithoutTarget: true,
    });
    expect(allIncluded.goals).toHaveLength(3);
  });
});
