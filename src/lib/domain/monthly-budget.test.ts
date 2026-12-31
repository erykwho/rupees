import { describe, expect, it } from "vitest";
import {
  MONTHLY_ITEM_NOTES_MAX_LENGTH,
  buildClonedMonthPayload,
  buildFutureMonthOptions,
  computeCheckingBalanceDelta,
  computeDepositAllocationBreakdown,
  computeMonthlyBudgetSummary,
  computeMonthlySectionSummary,
  formatMonthLongPtBR,
  formatMonthShortPtBR,
  getAdjacentYearMonth,
  isStrictlyFutureYearMonth,
  normalizeMonthlyItemNotes,
} from "./monthly-budget";

describe("monthly-budget domain engine", () => {
  it("matches Novembro/2026 cash flow formulas to the cent", () => {
    const summary = computeMonthlyBudgetSummary({
      id: "m-2026-11",
      year: 2026,
      month: 11,
      checkingBalance: 300,
      reportDate: "2026-11-10T12:00:00.000Z",
      notes: null,
      incomes: [
        { id: "i1", name: "Remuneração meio mes", amount: 9562.98, isReceived: false, isRecurring: true, sortOrder: 0 },
        { id: "i2", name: "Remuneração fim do mês", amount: 6341.99, isReceived: false, isRecurring: true, sortOrder: 1 },
        { id: "i3", name: "Venda ações fim do mês", amount: 22500, isReceived: false, isRecurring: true, sortOrder: 2 },
        { id: "i4", name: "Reembolso Laura Viagem", amount: 1200, isReceived: false, isRecurring: false, sortOrder: 3 },
      ],
      expenses: [
        { id: "e1", name: "Aluguel", category: "BILL", amount: 4600, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 0 },
        { id: "e2", name: "Cartão de Crédito - Itau", category: "VARIABLE", amount: 6000, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 1 },
        { id: "e3", name: "Apto Mooca", category: "INVESTMENT", amount: 6200, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 2 },
        { id: "e4", name: "Boleto Apto Mooca", category: "BILL", amount: 1000, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 3 },
        { id: "e5", name: "DARF", category: "TAX", amount: 5800, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 4 },
        { id: "e6", name: "Faculdade Liliane", category: "BILL", amount: 1000, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 5 },
        { id: "e7", name: "Metro Liliane", category: "BILL", amount: 70, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 6 },
        { id: "e8", name: "Boletos de Contas", category: "BILL", amount: 550, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 7 },
        { id: "e9", name: "Fornecedores", category: "BILL", amount: 18100, isUnexpected: true, isPaid: false, isRecurring: false, sortOrder: 8 },
      ],
      allocations: [
        { id: "a1", kind: "LONG_TERM_DEPOSIT", name: "Longo prazo", savingsGoalId: null, amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 0 },
        { id: "a2", kind: "SAVINGS_DEPOSIT", name: "Reserva de Emergência", savingsGoalId: "g-res", amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 1 },
        { id: "a3", kind: "SAVINGS_DEPOSIT", name: "Fundo próxima viagem", savingsGoalId: "g-trip", amount: 100, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 2 },
        { id: "a4", kind: "SAVINGS_DEPOSIT", name: "Fundo Darma", savingsGoalId: "g-darma", amount: 100, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 3 },
        { id: "a5", kind: "SAVINGS_DEPOSIT", name: "Fundo Gatos", savingsGoalId: "g-gatos", amount: 100, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 4 },
        { id: "a6", kind: "SAVINGS_WITHDRAWAL", name: "Para sacar de objetivos", savingsGoalId: "g-reforma", amount: 5000, isExecuted: false, linkedMovementId: null, isRecurring: false, sortOrder: 5 },
      ],
    });

    expect(summary.labelShort).toBe("Nov/2026");
    expect(summary.labelLong).toBe("Novembro de 2026");
    expect(summary.totals.totalIncomeBRL).toBe(39604.97);
    expect(summary.totals.taxExpensesBRL).toBe(5800);
    expect(summary.totals.netIncomeBRL).toBe(33804.97);
    expect(summary.totals.cashPlusPendingIncomeBRL).toBe(39904.97);
    expect(summary.totals.pendingSavingsWithdrawalsBRL).toBe(5000);
    expect(summary.totals.realAvailableCashBRL).toBe(44904.97);
    expect(summary.totals.totalExpensesBRL).toBe(43320);
    expect(summary.totals.regularExpensesBRL).toBe(25220);
    expect(summary.totals.unexpectedExpensesBRL).toBe(18100);
    expect(summary.totals.pendingExpensesBRL).toBe(43320);
    expect(summary.totals.surplusBeforeInvestmentsBRL).toBe(1584.97);
    expect(summary.totals.plannedInvestmentsBRL).toBe(1300);
    expect(summary.totals.pendingInvestmentsBRL).toBe(1300);
    expect(summary.totals.finalSurplusBRL).toBe(284.97);
    // Managerial lens: expenses exceed income -> deficit covered by savings withdrawal (never profit)
    expect(summary.totals.monthlyResultBRL).toBe(-3715.03);
    expect(summary.totals.regularResultBRL).toBe(14384.97);
    expect(summary.totals.netSavingsFlowBRL).toBe(-3700);
    expect(summary.totals.expenseCommitmentPct).toBe(109.38);
    expect(summary.totals.netSavingsRatePct).toBe(-10.95);
    expect(summary.totals.resultStatus).toBe("DEFICIT_WITH_WITHDRAWAL");
    expect(summary.totals.isMonthSettled).toBe(false);
    expect(summary.regularExpenses).toHaveLength(8);
    expect(summary.unexpectedExpenses).toHaveLength(1);
  });

  it("handles already received incomes, already paid expenses, and already invested allocations like Outubro/2026", () => {
    const summary = computeMonthlyBudgetSummary({
      id: "m-2026-10",
      year: 2026,
      month: 10,
      checkingBalance: 13646.61,
      reportDate: "2026-10-30T12:00:00.000Z",
      notes: null,
      incomes: [
        { id: "i1", name: "Remuneração meio mes", amount: 9562.98, isReceived: true, isRecurring: true, sortOrder: 0 },
        { id: "i2", name: "Remuneração fim do mês", amount: 6341.99, isReceived: true, isRecurring: true, sortOrder: 1 },
        { id: "i3", name: "Venda ações fim do mês", amount: 22500, isReceived: false, isRecurring: true, sortOrder: 2 },
        { id: "i4", name: "Reembolso", amount: 753, isReceived: true, isRecurring: false, sortOrder: 3 },
        { id: "i5", name: "Reembolso Laura Viagem", amount: 1200, isReceived: false, isRecurring: false, sortOrder: 4 },
      ],
      expenses: [
        { id: "e1", name: "Aluguel", category: "BILL", amount: 4500, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 0 },
        { id: "e2", name: "Cartão", category: "VARIABLE", amount: 8384.18, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 1 },
        { id: "e3", name: "Apto Mooca", category: "INVESTMENT", amount: 6198.58, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 2 },
        { id: "e4", name: "Boleto Apto Mooca", category: "BILL", amount: 800, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 3 },
        { id: "e5", name: "DARF", category: "TAX", amount: 5789.49, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 4 },
        { id: "e6", name: "Faculdade Liliane", category: "BILL", amount: 683.78, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 5 },
        { id: "e7", name: "Metro Liliane", category: "BILL", amount: 70, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 6 },
        { id: "e8", name: "Boletos de Contas", category: "BILL", amount: 550, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 7 },
        { id: "e9", name: "Registro Imóvel", category: "BILL", amount: 719.9, isUnexpected: true, isPaid: true, isRecurring: false, sortOrder: 8 },
        { id: "e10", name: "Marceneiro", category: "BILL", amount: 32500, isUnexpected: true, isPaid: true, isRecurring: false, sortOrder: 9 },
        { id: "e11", name: "Empreiteiro", category: "BILL", amount: 17000, isUnexpected: true, isPaid: true, isRecurring: false, sortOrder: 10 },
        { id: "e12", name: "Marmoraria", category: "BILL", amount: 18000, isUnexpected: true, isPaid: true, isRecurring: false, sortOrder: 11 },
      ],
      allocations: [
        { id: "a1", kind: "LONG_TERM_DEPOSIT", name: "Longo prazo", savingsGoalId: null, amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 0 },
        { id: "a2", kind: "SAVINGS_DEPOSIT", name: "Reserva", savingsGoalId: "g-res", amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 1 },
        { id: "a3", kind: "SAVINGS_DEPOSIT", name: "Fundo reforma", savingsGoalId: "g-ref", amount: 9800, isExecuted: false, linkedMovementId: null, isRecurring: false, sortOrder: 2 },
        { id: "a4", kind: "SAVINGS_WITHDRAWAL", name: "Saque objetivo", savingsGoalId: "g-trip", amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: false, sortOrder: 3 },
      ],
    });

    expect(summary.totals.totalIncomeBRL).toBe(40357.97);
    expect(summary.totals.netIncomeBRL).toBe(34568.48);
    expect(summary.totals.cashPlusPendingIncomeBRL).toBe(37346.61);
    expect(summary.totals.realAvailableCashBRL).toBe(37846.61);
    expect(summary.totals.pendingExpensesBRL).toBe(26976.03);
    expect(summary.totals.paidExpensesBRL).toBe(68219.9);
    expect(summary.totals.regularExpensesBRL).toBe(26976.03);
    expect(summary.totals.unexpectedExpensesBRL).toBe(68219.9);
    expect(summary.totals.surplusBeforeInvestmentsBRL).toBe(10870.58);
    expect(summary.totals.finalSurplusBRL).toBe(70.58);
    expect(summary.totals.monthlyResultBRL).toBe(-54837.96);
    expect(summary.totals.regularResultBRL).toBe(13381.94);
    expect(summary.totals.netSavingsFlowBRL).toBe(10300);
    expect(summary.totals.expenseCommitmentPct).toBe(235.88);
    expect(summary.totals.netSavingsRatePct).toBe(29.8);
    expect(summary.totals.resultStatus).toBe("DEFICIT_WITH_WITHDRAWAL");
    expect(summary.totals.isMonthSettled).toBe(false);
  });

  it("classifies surplus, pure deficit, balanced empty months, and settled months accurately", () => {
    const surplus = computeMonthlyBudgetSummary({
      id: "m-surplus",
      year: 2026,
      month: 8,
      checkingBalance: 2500,
      reportDate: "2026-08-31T12:00:00.000Z",
      notes: null,
      incomes: [
        { id: "i1", name: "Salário", amount: 15000, isReceived: true, isRecurring: true, sortOrder: 0 },
      ],
      expenses: [
        { id: "e1", name: "Contas", category: "BILL", amount: 8000, isUnexpected: false, isPaid: true, isRecurring: true, sortOrder: 0 },
        { id: "e2", name: "IR", category: "TAX", amount: 2000, isUnexpected: false, isPaid: true, isRecurring: true, sortOrder: 1 },
      ],
      allocations: [
        { id: "a1", kind: "LONG_TERM_DEPOSIT", name: "Carteira", savingsGoalId: null, amount: 4500, isExecuted: true, linkedMovementId: null, isRecurring: true, sortOrder: 0 },
      ],
    });

    expect(surplus.totals.monthlyResultBRL).toBe(5000);
    expect(surplus.totals.regularResultBRL).toBe(5000);
    expect(surplus.totals.netSavingsFlowBRL).toBe(4500);
    expect(surplus.totals.expenseCommitmentPct).toBe(66.67);
    expect(surplus.totals.netSavingsRatePct).toBe(34.62);
    expect(surplus.totals.resultStatus).toBe("SURPLUS");
    expect(surplus.totals.isMonthSettled).toBe(true);
    // Cash-flow metrics collapse to checkingBalance when settled, while managerial metrics remain intact
    expect(surplus.totals.realAvailableCashBRL).toBe(2500);
    expect(surplus.totals.finalSurplusBRL).toBe(2500);

    const pureDeficit = computeMonthlyBudgetSummary({
      id: "m-deficit",
      year: 2026,
      month: 9,
      checkingBalance: 10000,
      reportDate: "2026-09-15T12:00:00.000Z",
      notes: null,
      incomes: [
        { id: "i1", name: "Salário", amount: 5000, isReceived: true, isRecurring: true, sortOrder: 0 },
      ],
      expenses: [
        { id: "e1", name: "Despesas", category: "BILL", amount: 6500, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 0 },
      ],
      allocations: [],
    });

    expect(pureDeficit.totals.monthlyResultBRL).toBe(-1500);
    expect(pureDeficit.totals.surplusBeforeInvestmentsBRL).toBe(3500);
    expect(pureDeficit.totals.resultStatus).toBe("DEFICIT");
    expect(pureDeficit.totals.isMonthSettled).toBe(false);

    const emptyMonth = computeMonthlyBudgetSummary({
      id: "m-empty",
      year: 2026,
      month: 12,
      checkingBalance: 0,
      reportDate: "2026-12-01T12:00:00.000Z",
      notes: null,
      incomes: [],
      expenses: [],
      allocations: [],
    });

    expect(emptyMonth.totals.monthlyResultBRL).toBe(0);
    expect(emptyMonth.totals.netSavingsFlowBRL).toBe(0);
    expect(emptyMonth.totals.expenseCommitmentPct).toBeNull();
    expect(emptyMonth.totals.netSavingsRatePct).toBeNull();
    expect(emptyMonth.totals.resultStatus).toBe("BALANCED");
    expect(emptyMonth.totals.isMonthSettled).toBe(false);
  });

  it("clones recurring items, skips unexpected expenses and closed savings goals, and resets statuses", () => {
    const cloned = buildClonedMonthPayload(
      {
        incomes: [
          { id: "i1", name: "Salário", amount: 9000, isReceived: true, isRecurring: true, sortOrder: 0 },
          { id: "i2", name: "Reembolso avulso", amount: 500, isReceived: true, isRecurring: false, sortOrder: 1 },
        ],
        expenses: [
          { id: "e1", name: "Aluguel", category: "BILL", amount: 4600, isUnexpected: false, isPaid: true, isRecurring: true, sortOrder: 0 },
          { id: "e2", name: "Fornecedores", category: "BILL", amount: 18100, isUnexpected: true, isPaid: true, isRecurring: true, sortOrder: 1 },
          { id: "e3", name: "Conta pontual", category: "VARIABLE", amount: 300, isUnexpected: false, isPaid: true, isRecurring: false, sortOrder: 2 },
        ],
        allocations: [
          { id: "a1", kind: "LONG_TERM_DEPOSIT", name: "Longo prazo", savingsGoalId: null, amount: 500, isExecuted: true, linkedMovementId: null, isRecurring: true, sortOrder: 0 },
          { id: "a2", kind: "SAVINGS_DEPOSIT", name: "Reserva", savingsGoalId: "g-active", amount: 500, isExecuted: true, linkedMovementId: "mov-1", isRecurring: true, sortOrder: 1 },
          { id: "a3", kind: "SAVINGS_DEPOSIT", name: "Viagem fechada", savingsGoalId: "g-closed", amount: 200, isExecuted: true, linkedMovementId: "mov-2", isRecurring: true, sortOrder: 2 },
          { id: "a4", kind: "SAVINGS_WITHDRAWAL", name: "Saque reforma", savingsGoalId: "g-active", amount: 5000, isExecuted: true, linkedMovementId: "mov-3", isRecurring: false, sortOrder: 3 },
        ],
      },
      new Set(["g-active"])
    );

    expect(cloned.incomes).toEqual([
      { name: "Salário", amount: 9000, isReceived: false, isRecurring: true, notes: null, sortOrder: 0 },
    ]);
    expect(cloned.expenses).toEqual([
      { name: "Aluguel", category: "BILL", amount: 4600, isUnexpected: false, isPaid: false, isRecurring: true, notes: null, sortOrder: 0 },
    ]);
    expect(cloned.allocations).toEqual([
      { kind: "LONG_TERM_DEPOSIT", name: "Longo prazo", savingsGoalId: null, amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: true, notes: null, sortOrder: 0 },
      { kind: "SAVINGS_DEPOSIT", name: "Reserva", savingsGoalId: "g-active", amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: true, notes: null, sortOrder: 1 },
    ]);
  });

  it("computes checking balance deltas for completing and uncompleting monthly items and preserves finalSurplus", () => {
    // Marking completed (false -> true)
    expect(
      computeCheckingBalanceDelta({ kind: "INCOME", amount: 9562.98, wasCompleted: false, nextCompleted: true })
    ).toBe(9562.98);
    expect(
      computeCheckingBalanceDelta({ kind: "EXPENSE", amount: 4600, wasCompleted: false, nextCompleted: true })
    ).toBe(-4600);
    expect(
      computeCheckingBalanceDelta({ kind: "LONG_TERM_DEPOSIT", amount: 500, wasCompleted: false, nextCompleted: true })
    ).toBe(-500);
    expect(
      computeCheckingBalanceDelta({ kind: "SAVINGS_DEPOSIT", amount: 500, wasCompleted: false, nextCompleted: true })
    ).toBe(-500);
    expect(
      computeCheckingBalanceDelta({ kind: "SAVINGS_WITHDRAWAL", amount: 5000, wasCompleted: false, nextCompleted: true })
    ).toBe(5000);

    // Unmarking completed (true -> false) reverses sign
    expect(
      computeCheckingBalanceDelta({ kind: "INCOME", amount: 9562.98, wasCompleted: true, nextCompleted: false })
    ).toBe(-9562.98);
    expect(
      computeCheckingBalanceDelta({ kind: "EXPENSE", amount: 4600, wasCompleted: true, nextCompleted: false })
    ).toBe(4600);
    expect(
      computeCheckingBalanceDelta({ kind: "LONG_TERM_DEPOSIT", amount: 500, wasCompleted: true, nextCompleted: false })
    ).toBe(500);
    expect(
      computeCheckingBalanceDelta({ kind: "SAVINGS_DEPOSIT", amount: 500, wasCompleted: true, nextCompleted: false })
    ).toBe(500);
    expect(
      computeCheckingBalanceDelta({ kind: "SAVINGS_WITHDRAWAL", amount: 5000, wasCompleted: true, nextCompleted: false })
    ).toBe(-5000);

    // Idempotency: no transition or zero amount produces 0 (never -0)
    expect(
      computeCheckingBalanceDelta({ kind: "EXPENSE", amount: 100, wasCompleted: true, nextCompleted: true })
    ).toBe(0);
    expect(
      Object.is(
        computeCheckingBalanceDelta({ kind: "EXPENSE", amount: 0, wasCompleted: false, nextCompleted: true }),
        0
      )
    ).toBe(true);

    // Cash-flow invariance: adjusting checkingBalance when marking items keeps finalSurplus identical
    const baseInput = {
      id: "m-inv",
      year: 2026,
      month: 11,
      checkingBalance: 10000,
      reportDate: "2026-11-10T12:00:00.000Z",
      notes: null,
      incomes: [{ id: "i1", name: "Salário", amount: 5000, isReceived: false, isRecurring: true, sortOrder: 0 }],
      expenses: [{ id: "e1", name: "Aluguel", category: "BILL" as const, amount: 4000, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 0 }],
      allocations: [
        { id: "a1", kind: "SAVINGS_DEPOSIT" as const, name: "Reserva", savingsGoalId: "g1", amount: 1000, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 0 },
        { id: "a2", kind: "SAVINGS_WITHDRAWAL" as const, name: "Saque", savingsGoalId: "g2", amount: 2000, isExecuted: false, linkedMovementId: null, isRecurring: false, sortOrder: 1 },
      ],
    };

    const before = computeMonthlyBudgetSummary(baseInput);
    const totalDelta =
      computeCheckingBalanceDelta({ kind: "INCOME", amount: 5000, wasCompleted: false, nextCompleted: true }) +
      computeCheckingBalanceDelta({ kind: "EXPENSE", amount: 4000, wasCompleted: false, nextCompleted: true }) +
      computeCheckingBalanceDelta({ kind: "SAVINGS_DEPOSIT", amount: 1000, wasCompleted: false, nextCompleted: true }) +
      computeCheckingBalanceDelta({ kind: "SAVINGS_WITHDRAWAL", amount: 2000, wasCompleted: false, nextCompleted: true });

    const after = computeMonthlyBudgetSummary({
      ...baseInput,
      checkingBalance: baseInput.checkingBalance + totalDelta,
      incomes: baseInput.incomes.map((i) => ({ ...i, isReceived: true })),
      expenses: baseInput.expenses.map((e) => ({ ...e, isPaid: true })),
      allocations: baseInput.allocations.map((a) => ({ ...a, isExecuted: true })),
    });

    expect(after.checkingBalance).toBe(12000);
    expect(after.totals.finalSurplusBRL).toBe(before.totals.finalSurplusBRL);
  });

  it("handles month formatting and year rollovers", () => {
    expect(formatMonthShortPtBR(2026, 1)).toBe("Jan/2026");
    expect(formatMonthLongPtBR(2026, 12)).toBe("Dezembro de 2026");
    expect(getAdjacentYearMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(getAdjacentYearMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });

  it("computes open, completed, and total sums per section for expenses, incomes, and allocations", () => {
    const regularExpenses = [
      { amount: 4600, isPaid: false },
      { amount: 13000, isPaid: true },
      { amount: 6200, isPaid: true },
      { amount: 1000, isPaid: false },
      { amount: 5708.68, isPaid: true },
      { amount: 683.78, isPaid: true },
      { amount: 70, isPaid: true },
      { amount: 550, isPaid: false },
      { amount: 0, isPaid: true },
    ];
    expect(
      computeMonthlySectionSummary(
        regularExpenses,
        (e) => e.amount,
        (e) => e.isPaid
      )
    ).toEqual({
      totalCount: 9,
      openCount: 3,
      completedCount: 6,
      totalBRL: 31812.46,
      openBRL: 6150,
      completedBRL: 25662.46,
    });

    const incomes = [
      { amount: 9562.98, isReceived: true },
      { amount: 6341.99, isReceived: false },
      { amount: 1200.01, isReceived: false },
    ];
    expect(
      computeMonthlySectionSummary(
        incomes,
        (i) => i.amount,
        (i) => i.isReceived
      )
    ).toEqual({
      totalCount: 3,
      openCount: 2,
      completedCount: 1,
      totalBRL: 17104.98,
      openBRL: 7542,
      completedBRL: 9562.98,
    });

    const allSettledAllocations = [
      { amount: 500.1, isExecuted: true },
      { amount: 250.2, isExecuted: true },
    ];
    expect(
      computeMonthlySectionSummary(
        allSettledAllocations,
        (a) => a.amount,
        (a) => a.isExecuted
      )
    ).toEqual({
      totalCount: 2,
      openCount: 0,
      completedCount: 2,
      totalBRL: 750.3,
      openBRL: 0,
      completedBRL: 750.3,
    });

    expect(
      computeMonthlySectionSummary(
        [] as Array<{ amount: number; isPaid: boolean }>,
        (e) => e.amount,
        (e) => e.isPaid
      )
    ).toEqual({
      totalCount: 0,
      openCount: 0,
      completedCount: 0,
      totalBRL: 0,
      openBRL: 0,
      completedBRL: 0,
    });
  });

  it("splits deposit allocations into Caixinhas and Long-Term totals while ignoring withdrawals", () => {
    const breakdown = computeDepositAllocationBreakdown([
      {
        id: "a1",
        kind: "LONG_TERM_DEPOSIT",
        name: "Carteira Ações",
        savingsGoalId: null,
        amount: 2500,
        isExecuted: false,
        linkedMovementId: null,
        isRecurring: true,
        sortOrder: 0,
      },
      {
        id: "a2",
        kind: "LONG_TERM_DEPOSIT",
        name: "Tesouro IPCA",
        savingsGoalId: null,
        amount: 1000,
        isExecuted: true,
        linkedMovementId: null,
        isRecurring: true,
        sortOrder: 1,
      },
      {
        id: "a3",
        kind: "SAVINGS_DEPOSIT",
        name: "Reserva de Emergência",
        savingsGoalId: "g-res",
        amount: 500,
        isExecuted: true,
        linkedMovementId: "m-1",
        isRecurring: true,
        sortOrder: 2,
      },
      {
        id: "a4",
        kind: "SAVINGS_DEPOSIT",
        name: "Viagem",
        savingsGoalId: "g-trip",
        amount: 300.5,
        isExecuted: false,
        linkedMovementId: null,
        isRecurring: true,
        sortOrder: 3,
      },
      {
        id: "a5",
        kind: "SAVINGS_WITHDRAWAL",
        name: "Saque Reforma",
        savingsGoalId: "g-ref",
        amount: 5000,
        isExecuted: false,
        linkedMovementId: null,
        isRecurring: false,
        sortOrder: 4,
      },
    ]);

    expect(breakdown.savings).toEqual({
      totalCount: 2,
      openCount: 1,
      completedCount: 1,
      totalBRL: 800.5,
      openBRL: 300.5,
      completedBRL: 500,
    });
    expect(breakdown.longTerm).toEqual({
      totalCount: 2,
      openCount: 1,
      completedCount: 1,
      totalBRL: 3500,
      openBRL: 2500,
      completedBRL: 1000,
    });
  });

  it("validates strictly future year-month comparisons across year boundaries", () => {
    expect(
      isStrictlyFutureYearMonth({ year: 2026, month: 12 }, { year: 2027, month: 1 })
    ).toBe(true);
    expect(
      isStrictlyFutureYearMonth({ year: 2026, month: 5 }, { year: 2026, month: 6 })
    ).toBe(true);
    expect(
      isStrictlyFutureYearMonth({ year: 2026, month: 12 }, { year: 2026, month: 12 })
    ).toBe(false);
    expect(
      isStrictlyFutureYearMonth({ year: 2026, month: 12 }, { year: 2026, month: 11 })
    ).toBe(false);
    expect(
      isStrictlyFutureYearMonth({ year: 2027, month: 1 }, { year: 2026, month: 12 })
    ).toBe(false);
  });

  it("builds chronologically ordered future month options with existing budget annotations", () => {
    const options = buildFutureMonthOptions(
      { year: 2026, month: 11 },
      [
        { id: "b-oct", year: 2026, month: 10 },
        { id: "b-nov", year: 2026, month: 11 },
        { id: "b-dec", year: 2026, month: 12 },
        { id: "b-far", year: 2028, month: 3 },
      ],
      3
    );

    expect(options).toEqual([
      {
        year: 2026,
        month: 12,
        labelShort: "Dez/2026",
        labelLong: "Dezembro de 2026",
        existingBudgetId: "b-dec",
      },
      {
        year: 2027,
        month: 1,
        labelShort: "Jan/2027",
        labelLong: "Janeiro de 2027",
        existingBudgetId: null,
      },
      {
        year: 2027,
        month: 2,
        labelShort: "Fev/2027",
        labelLong: "Fevereiro de 2027",
        existingBudgetId: null,
      },
      {
        year: 2028,
        month: 3,
        labelShort: "Mar/2028",
        labelLong: "Março de 2028",
        existingBudgetId: "b-far",
      },
    ]);
  });

  it("excludes a moved recurring item when cloning from the same source month", () => {
    const cloned = buildClonedMonthPayload(
      {
        incomes: [
          { id: "i1", name: "Salário", amount: 9000, isReceived: false, isRecurring: true, sortOrder: 0 },
          { id: "i2", name: "Freela", amount: 1500, isReceived: false, isRecurring: true, sortOrder: 1 },
        ],
        expenses: [
          { id: "e1", name: "Aluguel", category: "BILL", amount: 4600, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 0 },
          { id: "e2", name: "Internet", category: "BILL", amount: 150, isUnexpected: false, isPaid: false, isRecurring: true, sortOrder: 1 },
        ],
        allocations: [
          { id: "a1", kind: "LONG_TERM_DEPOSIT", name: "Longo prazo", savingsGoalId: null, amount: 1000, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 0 },
          { id: "a2", kind: "SAVINGS_DEPOSIT", name: "Reserva", savingsGoalId: "g1", amount: 500, isExecuted: false, linkedMovementId: null, isRecurring: true, sortOrder: 1 },
        ],
      },
      new Set(["g1"]),
      { incomeId: "i2", expenseId: "e1", allocationId: "a1" }
    );

    expect(cloned.incomes.map((i) => i.name)).toEqual(["Salário"]);
    expect(cloned.expenses.map((e) => e.name)).toEqual(["Internet"]);
    expect(cloned.allocations.map((a) => a.name)).toEqual(["Reserva"]);
  });

  it("normalizes per-item notes while preserving internal line breaks and mapping blank strings to null", () => {
    expect(MONTHLY_ITEM_NOTES_MAX_LENGTH).toBe(2000);
    expect(normalizeMonthlyItemNotes(undefined)).toBeNull();
    expect(normalizeMonthlyItemNotes(null)).toBeNull();
    expect(normalizeMonthlyItemNotes("")).toBeNull();
    expect(normalizeMonthlyItemNotes("   \n\t  ")).toBeNull();
    expect(
      normalizeMonthlyItemNotes("  Vence dia 10\nChave Pix: cpf@banco  \n")
    ).toBe("Vence dia 10\nChave Pix: cpf@banco");
  });

  it("normalizes and preserves item notes in computeMonthlyBudgetSummary with backward-compatible defaults", () => {
    const summary = computeMonthlyBudgetSummary({
      id: "m-notes",
      year: 2026,
      month: 12,
      checkingBalance: 1000,
      reportDate: "2026-12-01T12:00:00.000Z",
      notes: null,
      incomes: [
        {
          id: "i1",
          name: "Salário",
          amount: 5000,
          isReceived: false,
          isRecurring: true,
          notes: "  Cai no 5º dia útil  ",
          sortOrder: 0,
        },
        {
          id: "i2",
          name: "Reembolso",
          amount: 200,
          isReceived: false,
          isRecurring: false,
          sortOrder: 1,
        },
      ],
      expenses: [
        {
          id: "e1",
          name: "Aluguel",
          category: "BILL",
          amount: 2500,
          isUnexpected: false,
          isPaid: false,
          isRecurring: true,
          notes: "Linha 1\nLinha 2",
          sortOrder: 0,
        },
        {
          id: "e2",
          name: "Conserto",
          category: "VARIABLE",
          amount: 300,
          isUnexpected: true,
          isPaid: false,
          isRecurring: false,
          notes: "   ",
          sortOrder: 1,
        },
      ],
      allocations: [
        {
          id: "a1",
          kind: "LONG_TERM_DEPOSIT",
          name: "Longo prazo",
          savingsGoalId: null,
          amount: 1000,
          isExecuted: false,
          linkedMovementId: null,
          isRecurring: true,
          notes: "Priorizar renda fixa este trimestre",
          sortOrder: 0,
        },
      ],
    });

    expect(summary.incomes[0].notes).toBe("Cai no 5º dia útil");
    expect(summary.incomes[1].notes).toBeNull();
    expect(summary.regularExpenses[0].notes).toBe("Linha 1\nLinha 2");
    expect(summary.unexpectedExpenses[0].notes).toBeNull();
    expect(summary.depositAllocations[0].notes).toBe(
      "Priorizar renda fixa este trimestre"
    );
  });

  it("propagates normalized notes to cloned recurring items and skips unexpected/non-recurring items", () => {
    const cloned = buildClonedMonthPayload(
      {
        incomes: [
          {
            id: "i1",
            name: "Salário",
            amount: 9500,
            isReceived: true,
            isRecurring: true,
            notes: "  5º dia útil\nBanco Itaú  ",
            sortOrder: 0,
          },
          {
            id: "i2",
            name: "Bônus pontual",
            amount: 1000,
            isReceived: true,
            isRecurring: false,
            notes: "Só este mês",
            sortOrder: 1,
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
            notes: "Reajuste anual em Maio (IGPM)",
            sortOrder: 0,
          },
          {
            id: "e2",
            name: "Internet",
            category: "BILL",
            amount: 150,
            isUnexpected: false,
            isPaid: true,
            isRecurring: true,
            notes: "   ",
            sortOrder: 1,
          },
          {
            id: "e3",
            name: "Imprevisto",
            category: "VARIABLE",
            amount: 400,
            isUnexpected: true,
            isPaid: true,
            isRecurring: true,
            notes: "Não deve clonar",
            sortOrder: 2,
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
            notes: "Aplicar no Tesouro Selic",
            sortOrder: 0,
          },
          {
            id: "a2",
            kind: "SAVINGS_DEPOSIT",
            name: "Meta encerrada",
            savingsGoalId: "g-closed",
            amount: 200,
            isExecuted: false,
            linkedMovementId: null,
            isRecurring: true,
            notes: "Não deve clonar",
            sortOrder: 1,
          },
        ],
      },
      new Set(["g-res"])
    );

    expect(cloned.incomes).toEqual([
      {
        name: "Salário",
        amount: 9500,
        isReceived: false,
        isRecurring: true,
        notes: "5º dia útil\nBanco Itaú",
        sortOrder: 0,
      },
    ]);
    expect(cloned.expenses).toEqual([
      {
        name: "Aluguel",
        category: "BILL",
        amount: 4600,
        isUnexpected: false,
        isPaid: false,
        isRecurring: true,
        notes: "Reajuste anual em Maio (IGPM)",
        sortOrder: 0,
      },
      {
        name: "Internet",
        category: "BILL",
        amount: 150,
        isUnexpected: false,
        isPaid: false,
        isRecurring: true,
        notes: null,
        sortOrder: 1,
      },
    ]);
    expect(cloned.allocations).toEqual([
      {
        kind: "SAVINGS_DEPOSIT",
        name: "Reserva",
        savingsGoalId: "g-res",
        amount: 500,
        isExecuted: false,
        linkedMovementId: null,
        isRecurring: true,
        notes: "Aplicar no Tesouro Selic",
        sortOrder: 0,
      },
    ]);
  });
});
