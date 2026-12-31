import { roundMoney } from "./savings";

export type MonthlyExpenseCategoryKey =
  | "BILL"
  | "VARIABLE"
  | "INVESTMENT"
  | "TAX";

export type MonthlyAllocationKindKey =
  | "LONG_TERM_DEPOSIT"
  | "SAVINGS_DEPOSIT"
  | "SAVINGS_WITHDRAWAL";

export const MONTHLY_EXPENSE_CATEGORY_LABELS: Record<
  MonthlyExpenseCategoryKey,
  string
> = {
  BILL: "Conta",
  VARIABLE: "Variável",
  INVESTMENT: "Investimento",
  TAX: "Imposto",
};

export const MONTHLY_ALLOCATION_KIND_LABELS: Record<
  MonthlyAllocationKindKey,
  string
> = {
  LONG_TERM_DEPOSIT: "Longo prazo",
  SAVINGS_DEPOSIT: "Aporte em caixinha",
  SAVINGS_WITHDRAWAL: "Saque de caixinha",
};

export const MONTHLY_ITEM_NOTES_MAX_LENGTH = 2000;

/**
 * Normalizes free-form monthly item notes by trimming outer whitespace while
 * preserving internal line breaks. Returns null when empty or whitespace-only.
 */
export function normalizeMonthlyItemNotes(
  value: string | null | undefined
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface MonthlyIncomeItem {
  id: string;
  name: string;
  amount: number;
  isReceived: boolean;
  isRecurring: boolean;
  notes?: string | null;
  sortOrder: number;
}

export interface MonthlyExpenseItem {
  id: string;
  name: string;
  category: MonthlyExpenseCategoryKey;
  amount: number;
  isUnexpected: boolean;
  isPaid: boolean;
  isRecurring: boolean;
  notes?: string | null;
  sortOrder: number;
}

export interface MonthlyExpenseWithShare extends MonthlyExpenseItem {
  sharePct: number;
}

export interface MonthlyAllocationItem {
  id: string;
  kind: MonthlyAllocationKindKey;
  name: string;
  savingsGoalId: string | null;
  savingsGoalName?: string | null;
  amount: number;
  isExecuted: boolean;
  linkedMovementId: string | null;
  isRecurring: boolean;
  notes?: string | null;
  sortOrder: number;
}

export interface MonthlyBudgetInput {
  id: string;
  year: number;
  month: number;
  checkingBalance: number;
  reportDate: string; // ISO string
  notes: string | null;
  incomes: MonthlyIncomeItem[];
  expenses: MonthlyExpenseItem[];
  allocations: MonthlyAllocationItem[];
}

export type MonthlyResultStatus =
  | "SURPLUS"
  | "BALANCED"
  | "DEFICIT_WITH_WITHDRAWAL"
  | "DEFICIT";

export interface MonthlyBudgetTotals {
  totalIncomeBRL: number;
  receivedIncomeBRL: number;
  pendingIncomeBRL: number;
  taxExpensesBRL: number;
  netIncomeBRL: number;
  cashPlusPendingIncomeBRL: number;
  totalSavingsWithdrawalsBRL: number;
  executedSavingsWithdrawalsBRL: number;
  pendingSavingsWithdrawalsBRL: number;
  realAvailableCashBRL: number;
  totalExpensesBRL: number;
  regularExpensesBRL: number;
  unexpectedExpensesBRL: number;
  paidExpensesBRL: number;
  pendingExpensesBRL: number;
  surplusBeforeInvestmentsBRL: number;
  plannedInvestmentsBRL: number;
  alreadyInvestedBRL: number;
  pendingInvestmentsBRL: number;
  finalSurplusBRL: number;
  /** Managerial operating result for the month (totalIncome - totalExpenses), independent of checking balance and savings withdrawals. */
  monthlyResultBRL: number;
  /** Managerial result excluding unexpected expenses (totalIncome - regularExpenses). */
  regularResultBRL: number;
  /** Net wealth/savings flow for the month (plannedInvestments - totalSavingsWithdrawals). Negative means net drawdown. */
  netSavingsFlowBRL: number;
  /** Share of total income consumed by total expenses (%), or null when totalIncome <= 0. */
  expenseCommitmentPct: number | null;
  /** Net savings flow as a percentage of net income (%), or null when netIncome <= 0. */
  netSavingsRatePct: number | null;
  /** Semantic classification preventing cash withdrawals from being mislabeled as profit. */
  resultStatus: MonthlyResultStatus;
  /** True when all incomes, expenses, and positive allocations for the month are settled. */
  isMonthSettled: boolean;
  pendingIncomeCount: number;
  pendingExpenseCount: number;
  pendingAllocationCount: number;
}

export interface MonthlySectionSummary {
  totalCount: number;
  openCount: number;
  completedCount: number;
  totalBRL: number;
  openBRL: number;
  completedBRL: number;
}

export interface DepositAllocationBreakdown {
  savings: MonthlySectionSummary;
  longTerm: MonthlySectionSummary;
}

export interface MonthlyBudgetSummary {
  id: string;
  year: number;
  month: number;
  labelShort: string;
  labelLong: string;
  checkingBalance: number;
  reportDate: string;
  notes: string | null;
  incomes: MonthlyIncomeItem[];
  regularExpenses: MonthlyExpenseWithShare[];
  unexpectedExpenses: MonthlyExpenseWithShare[];
  expenses: MonthlyExpenseWithShare[];
  depositAllocations: MonthlyAllocationItem[];
  withdrawalAllocations: MonthlyAllocationItem[];
  allocations: MonthlyAllocationItem[];
  totals: MonthlyBudgetTotals;
}

export interface ClonedMonthPayload {
  incomes: Array<{
    name: string;
    amount: number;
    isReceived: boolean;
    isRecurring: boolean;
    notes: string | null;
    sortOrder: number;
  }>;
  expenses: Array<{
    name: string;
    category: MonthlyExpenseCategoryKey;
    amount: number;
    isUnexpected: boolean;
    isPaid: boolean;
    isRecurring: boolean;
    notes: string | null;
    sortOrder: number;
  }>;
  allocations: Array<{
    kind: MonthlyAllocationKindKey;
    name: string;
    savingsGoalId: string | null;
    amount: number;
    isExecuted: boolean;
    linkedMovementId: null;
    isRecurring: boolean;
    notes: string | null;
    sortOrder: number;
  }>;
}

const MONTH_SHORT_PT_BR = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

const MONTH_LONG_PT_BR = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

export function formatMonthShortPtBR(year: number, month: number): string {
  const idx = Math.min(12, Math.max(1, Math.trunc(month))) - 1;
  return `${MONTH_SHORT_PT_BR[idx]}/${year}`;
}

export function formatMonthLongPtBR(year: number, month: number): string {
  const idx = Math.min(12, Math.max(1, Math.trunc(month))) - 1;
  return `${MONTH_LONG_PT_BR[idx]} de ${year}`;
}

export function getAdjacentYearMonth(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number } {
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export type MonthlyMovableItemType = "INCOME" | "EXPENSE" | "ALLOCATION";

export interface FutureMonthOption {
  year: number;
  month: number;
  labelShort: string;
  labelLong: string;
  existingBudgetId: string | null;
}

/**
 * Returns true when `target` is strictly after `source` in calendar month order.
 */
export function isStrictlyFutureYearMonth(
  source: { year: number; month: number },
  target: { year: number; month: number }
): boolean {
  return target.year * 12 + target.month > source.year * 12 + source.month;
}

/**
 * Builds chronologically ordered future month options strictly after `source`,
 * annotating each month with `existingBudgetId` when it already exists.
 * Includes `horizonMonths` sequential months plus any existing future months beyond that window.
 */
export function buildFutureMonthOptions(
  source: { year: number; month: number },
  availableMonths: ReadonlyArray<{ id: string; year: number; month: number }>,
  horizonMonths = 24
): FutureMonthOption[] {
  const existingByKey = new Map<string, string>();
  for (const m of availableMonths) {
    existingByKey.set(`${m.year}-${m.month}`, m.id);
  }

  const seen = new Set<string>();
  const options: FutureMonthOption[] = [];

  for (let delta = 1; delta <= horizonMonths; delta += 1) {
    const next = getAdjacentYearMonth(source.year, source.month, delta);
    if (next.year > 2100) break;
    const key = `${next.year}-${next.month}`;
    seen.add(key);
    options.push({
      year: next.year,
      month: next.month,
      labelShort: formatMonthShortPtBR(next.year, next.month),
      labelLong: formatMonthLongPtBR(next.year, next.month),
      existingBudgetId: existingByKey.get(key) ?? null,
    });
  }

  for (const m of availableMonths) {
    if (m.year > 2100) continue;
    if (!isStrictlyFutureYearMonth(source, m)) continue;
    const key = `${m.year}-${m.month}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      year: m.year,
      month: m.month,
      labelShort: formatMonthShortPtBR(m.year, m.month),
      labelLong: formatMonthLongPtBR(m.year, m.month),
      existingBudgetId: m.id,
    });
  }

  options.sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month));
  return options;
}

export type MonthlyCheckingBalanceItemKind =
  | "INCOME"
  | "EXPENSE"
  | "LONG_TERM_DEPOSIT"
  | "SAVINGS_DEPOSIT"
  | "SAVINGS_WITHDRAWAL";

/**
 * Computes the signed adjustment to MonthlyBudget.checkingBalance when an item
 * transitions between pending and completed states.
 * - Marking completed (false -> true):
 *   - INCOME, SAVINGS_WITHDRAWAL: +amount (inflow to checking account)
 *   - EXPENSE, LONG_TERM_DEPOSIT, SAVINGS_DEPOSIT: -amount (outflow from checking account)
 * - Unmarking completed (true -> false): exact inverse sign.
 * - No status change or zero amount: 0.
 */
export function computeCheckingBalanceDelta(params: {
  kind: MonthlyCheckingBalanceItemKind;
  amount: number;
  wasCompleted: boolean;
  nextCompleted: boolean;
}): number {
  if (params.wasCompleted === params.nextCompleted) return 0;
  const absAmount = roundMoney(Math.abs(params.amount));
  if (absAmount === 0) return 0;

  const isInflow =
    params.kind === "INCOME" || params.kind === "SAVINGS_WITHDRAWAL";
  const completedSign = isInflow ? 1 : -1;
  const direction = params.nextCompleted ? 1 : -1;
  return roundMoney(absAmount * completedSign * direction);
}

/**
 * Computes item counts and BRL totals split into open (pending), completed, and
 * overall values for a single monthly budget section (regular expenses,
 * unexpected expenses, incomes, deposit allocations, or withdrawal allocations).
 */
export function computeMonthlySectionSummary<T>(
  items: readonly T[],
  getAmount: (item: T) => number,
  isCompleted: (item: T) => boolean
): MonthlySectionSummary {
  let openCount = 0;
  let completedCount = 0;
  let totalRaw = 0;
  let openRaw = 0;
  let completedRaw = 0;

  for (const item of items) {
    const amount = roundMoney(getAmount(item));
    totalRaw += amount;
    if (isCompleted(item)) {
      completedCount += 1;
      completedRaw += amount;
    } else {
      openCount += 1;
      openRaw += amount;
    }
  }

  return {
    totalCount: items.length,
    openCount,
    completedCount,
    totalBRL: roundMoney(totalRaw),
    openBRL: roundMoney(openRaw),
    completedBRL: roundMoney(completedRaw),
  };
}

/**
 * Splits deposit allocations into Caixinhas (SAVINGS_DEPOSIT) and Long-Term
 * (LONG_TERM_DEPOSIT) totals and open sums, ignoring any SAVINGS_WITHDRAWAL rows.
 */
export function computeDepositAllocationBreakdown(
  allocations: readonly MonthlyAllocationItem[]
): DepositAllocationBreakdown {
  return {
    savings: computeMonthlySectionSummary(
      allocations.filter((item) => item.kind === "SAVINGS_DEPOSIT"),
      (item) => item.amount,
      (item) => item.isExecuted
    ),
    longTerm: computeMonthlySectionSummary(
      allocations.filter((item) => item.kind === "LONG_TERM_DEPOSIT"),
      (item) => item.amount,
      (item) => item.isExecuted
    ),
  };
}

export function computeMonthlyBudgetSummary(
  input: MonthlyBudgetInput
): MonthlyBudgetSummary {
  const checkingBalance = roundMoney(input.checkingBalance);

  const incomes = [...input.incomes]
    .map((item) => ({
      ...item,
      amount: roundMoney(item.amount),
      notes: normalizeMonthlyItemNotes(item.notes),
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"));

  const rawExpenses = [...input.expenses]
    .map((item) => ({
      ...item,
      amount: roundMoney(item.amount),
      notes: normalizeMonthlyItemNotes(item.notes),
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"));

  const allocations = [...input.allocations]
    .map((item) => ({
      ...item,
      amount: roundMoney(item.amount),
      notes: normalizeMonthlyItemNotes(item.notes),
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"));

  const totalIncomeBRL = roundMoney(
    incomes.reduce((sum, item) => sum + item.amount, 0)
  );
  const receivedIncomeBRL = roundMoney(
    incomes
      .filter((item) => item.isReceived)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const pendingIncomeBRL = roundMoney(
    incomes
      .filter((item) => !item.isReceived)
      .reduce((sum, item) => sum + item.amount, 0)
  );

  const totalExpensesBRL = roundMoney(
    rawExpenses.reduce((sum, item) => sum + item.amount, 0)
  );
  const paidExpensesBRL = roundMoney(
    rawExpenses
      .filter((item) => item.isPaid)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const pendingExpensesBRL = roundMoney(
    rawExpenses
      .filter((item) => !item.isPaid)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const taxExpensesBRL = roundMoney(
    rawExpenses
      .filter((item) => item.category === "TAX")
      .reduce((sum, item) => sum + item.amount, 0)
  );

  const netIncomeBRL = roundMoney(totalIncomeBRL - taxExpensesBRL);

  const expenses: MonthlyExpenseWithShare[] = rawExpenses.map((item) => ({
    ...item,
    sharePct:
      totalExpensesBRL > 0
        ? roundMoney((item.amount / totalExpensesBRL) * 100)
        : 0,
  }));

  const regularExpenses = expenses.filter((item) => !item.isUnexpected);
  const unexpectedExpenses = expenses.filter((item) => item.isUnexpected);

  const regularExpensesBRL = roundMoney(
    regularExpenses.reduce((sum, item) => sum + item.amount, 0)
  );
  const unexpectedExpensesBRL = roundMoney(
    unexpectedExpenses.reduce((sum, item) => sum + item.amount, 0)
  );

  const depositAllocations = allocations.filter(
    (item) =>
      item.kind === "LONG_TERM_DEPOSIT" || item.kind === "SAVINGS_DEPOSIT"
  );
  const withdrawalAllocations = allocations.filter(
    (item) => item.kind === "SAVINGS_WITHDRAWAL"
  );

  const totalSavingsWithdrawalsBRL = roundMoney(
    withdrawalAllocations.reduce((sum, item) => sum + item.amount, 0)
  );
  const executedSavingsWithdrawalsBRL = roundMoney(
    withdrawalAllocations
      .filter((item) => item.isExecuted)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const pendingSavingsWithdrawalsBRL = roundMoney(
    withdrawalAllocations
      .filter((item) => !item.isExecuted)
      .reduce((sum, item) => sum + item.amount, 0)
  );

  const cashPlusPendingIncomeBRL = roundMoney(
    checkingBalance + pendingIncomeBRL
  );
  const realAvailableCashBRL = roundMoney(
    cashPlusPendingIncomeBRL + pendingSavingsWithdrawalsBRL
  );

  const surplusBeforeInvestmentsBRL = roundMoney(
    realAvailableCashBRL - pendingExpensesBRL
  );

  const plannedInvestmentsBRL = roundMoney(
    depositAllocations.reduce((sum, item) => sum + item.amount, 0)
  );
  const alreadyInvestedBRL = roundMoney(
    depositAllocations
      .filter((item) => item.isExecuted)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const pendingInvestmentsBRL = roundMoney(
    plannedInvestmentsBRL - alreadyInvestedBRL
  );

  const finalSurplusBRL = roundMoney(
    surplusBeforeInvestmentsBRL - pendingInvestmentsBRL
  );

  const monthlyResultBRL = roundMoney(totalIncomeBRL - totalExpensesBRL);
  const regularResultBRL = roundMoney(totalIncomeBRL - regularExpensesBRL);
  const netSavingsFlowBRL = roundMoney(
    plannedInvestmentsBRL - totalSavingsWithdrawalsBRL
  );
  const expenseCommitmentPct =
    totalIncomeBRL > 0
      ? roundMoney((totalExpensesBRL / totalIncomeBRL) * 100)
      : null;
  const netSavingsRatePct =
    netIncomeBRL > 0
      ? roundMoney((netSavingsFlowBRL / netIncomeBRL) * 100)
      : null;

  let resultStatus: MonthlyResultStatus;
  if (monthlyResultBRL > 0) {
    resultStatus = "SURPLUS";
  } else if (monthlyResultBRL === 0) {
    resultStatus = "BALANCED";
  } else if (totalSavingsWithdrawalsBRL > 0) {
    resultStatus = "DEFICIT_WITH_WITHDRAWAL";
  } else {
    resultStatus = "DEFICIT";
  }

  const pendingIncomeCount = incomes.filter((item) => !item.isReceived).length;
  const pendingExpenseCount = rawExpenses.filter((item) => !item.isPaid).length;
  const pendingAllocationCount = allocations.filter(
    (item) => !item.isExecuted && item.amount > 0
  ).length;
  const hasAnyItems =
    incomes.length > 0 || rawExpenses.length > 0 || allocations.length > 0;
  const isMonthSettled =
    hasAnyItems &&
    pendingIncomeCount === 0 &&
    pendingExpenseCount === 0 &&
    pendingAllocationCount === 0;

  return {
    id: input.id,
    year: input.year,
    month: input.month,
    labelShort: formatMonthShortPtBR(input.year, input.month),
    labelLong: formatMonthLongPtBR(input.year, input.month),
    checkingBalance,
    reportDate: input.reportDate,
    notes: input.notes,
    incomes,
    regularExpenses,
    unexpectedExpenses,
    expenses,
    depositAllocations,
    withdrawalAllocations,
    allocations,
    totals: {
      totalIncomeBRL,
      receivedIncomeBRL,
      pendingIncomeBRL,
      taxExpensesBRL,
      netIncomeBRL,
      cashPlusPendingIncomeBRL,
      totalSavingsWithdrawalsBRL,
      executedSavingsWithdrawalsBRL,
      pendingSavingsWithdrawalsBRL,
      realAvailableCashBRL,
      totalExpensesBRL,
      regularExpensesBRL,
      unexpectedExpensesBRL,
      paidExpensesBRL,
      pendingExpensesBRL,
      surplusBeforeInvestmentsBRL,
      plannedInvestmentsBRL,
      alreadyInvestedBRL,
      pendingInvestmentsBRL,
      finalSurplusBRL,
      monthlyResultBRL,
      regularResultBRL,
      netSavingsFlowBRL,
      expenseCommitmentPct,
      netSavingsRatePct,
      resultStatus,
      isMonthSettled,
      pendingIncomeCount,
      pendingExpenseCount,
      pendingAllocationCount,
    },
  };
}

/**
 * Builds the item payload for a new month by cloning recurring items from a source month.
 * - Unexpected expenses are always excluded.
 * - All statuses (isReceived, isPaid, isExecuted) are reset to false.
 * - Item notes are copied forward so recurring annotations carry into future months.
 * - Savings allocations linked to a closed/deleted savings goal are skipped.
 * - Optionally excludes a specific item ID (e.g., when moving an open recurring item
 *   into a newly created future month cloned from the same source month).
 */
export function buildClonedMonthPayload(
  source: Pick<MonthlyBudgetInput, "incomes" | "expenses" | "allocations">,
  activeSavingsGoalIds: ReadonlySet<string>,
  exclude?: {
    incomeId?: string;
    expenseId?: string;
    allocationId?: string;
  }
): ClonedMonthPayload {
  const incomes = source.incomes
    .filter((item) => item.isRecurring && item.id !== exclude?.incomeId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item, idx) => ({
      name: item.name,
      amount: roundMoney(item.amount),
      isReceived: false,
      isRecurring: true,
      notes: normalizeMonthlyItemNotes(item.notes),
      sortOrder: idx,
    }));

  const expenses = source.expenses
    .filter(
      (item) =>
        item.isRecurring && !item.isUnexpected && item.id !== exclude?.expenseId
    )
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item, idx) => ({
      name: item.name,
      category: item.category,
      amount: roundMoney(item.amount),
      isUnexpected: false,
      isPaid: false,
      isRecurring: true,
      notes: normalizeMonthlyItemNotes(item.notes),
      sortOrder: idx,
    }));

  const allocations = source.allocations
    .filter((item) => {
      if (!item.isRecurring) return false;
      if (item.id === exclude?.allocationId) return false;
      if (item.savingsGoalId && !activeSavingsGoalIds.has(item.savingsGoalId)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item, idx) => ({
      kind: item.kind,
      name: item.name,
      savingsGoalId: item.savingsGoalId,
      amount: roundMoney(item.amount),
      isExecuted: false,
      linkedMovementId: null,
      isRecurring: true,
      notes: normalizeMonthlyItemNotes(item.notes),
      sortOrder: idx,
    }));

  return { incomes, expenses, allocations };
}
