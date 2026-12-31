import { prisma } from "@/lib/prisma";
import {
  computeMonthlyBudgetSummary,
  formatMonthShortPtBR,
  type MonthlyAllocationKindKey,
  type MonthlyBudgetSummary,
  type MonthlyExpenseCategoryKey,
} from "@/lib/domain/monthly-budget";
import {
  DEFAULT_USER_CACHE_TTL_SECONDS,
  runCachedForUser,
  userMonthlyBudgetTag,
} from "@/lib/server-cache";

export interface AvailableMonthOption {
  id: string;
  year: number;
  month: number;
  labelShort: string;
}

export interface ActiveSavingsGoalOption {
  id: string;
  name: string;
  isEmergencyReserve: boolean;
  lastVehicleId: string | null;
}

export interface ActiveSavingsVehicleOption {
  id: string;
  name: string;
  institution: string | null;
}

export interface MonthlyBudgetPageData {
  selectedYear: number;
  selectedMonth: number;
  budget: MonthlyBudgetSummary | null;
  availableMonths: AvailableMonthOption[];
  activeSavingsGoals: ActiveSavingsGoalOption[];
  activeSavingsVehicles: ActiveSavingsVehicleOption[];
}

export interface MonthlyBudgetHomeSummary {
  budget: MonthlyBudgetSummary | null;
  currentYear: number;
  currentMonth: number;
}

export function getCurrentYearMonthBRT(now: Date = new Date()): {
  year: number;
  month: number;
} {
  // Use Sao Paulo time so Brazilian users switch months accurately around midnight BRT
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(
    parts.find((p) => p.type === "year")?.value ?? now.getUTCFullYear()
  );
  const month = Number(
    parts.find((p) => p.type === "month")?.value ?? now.getUTCMonth() + 1
  );
  return { year, month };
}

const MONTHLY_BUDGET_INCLUDE = {
  incomes: { orderBy: [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }] },
  expenses: {
    orderBy: [
      { isUnexpected: "asc" as const },
      { sortOrder: "asc" as const },
      { createdAt: "asc" as const },
    ],
  },
  allocations: {
    orderBy: [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }],
    include: {
      savingsGoal: { select: { id: true, name: true } },
    },
  },
};

function mapRawMonthlyBudget(
  rawBudget: {
    id: string;
    year: number;
    month: number;
    checkingBalance: unknown;
    reportDate: Date;
    notes: string | null;
    incomes: Array<{
      id: string;
      name: string;
      amount: unknown;
      isReceived: boolean;
      isRecurring: boolean;
      notes: string | null;
      sortOrder: number;
    }>;
    expenses: Array<{
      id: string;
      name: string;
      category: string;
      amount: unknown;
      isUnexpected: boolean;
      isPaid: boolean;
      isRecurring: boolean;
      notes: string | null;
      sortOrder: number;
    }>;
    allocations: Array<{
      id: string;
      kind: string;
      name: string;
      savingsGoalId: string | null;
      savingsGoal: { id: string; name: string } | null;
      amount: unknown;
      isExecuted: boolean;
      linkedMovementId: string | null;
      isRecurring: boolean;
      notes: string | null;
      sortOrder: number;
    }>;
  } | null
): MonthlyBudgetSummary | null {
  if (!rawBudget) return null;
  return computeMonthlyBudgetSummary({
    id: rawBudget.id,
    year: rawBudget.year,
    month: rawBudget.month,
    checkingBalance: Number(rawBudget.checkingBalance),
    reportDate: rawBudget.reportDate.toISOString(),
    notes: rawBudget.notes,
    incomes: rawBudget.incomes.map((i) => ({
      id: i.id,
      name: i.name,
      amount: Number(i.amount),
      isReceived: i.isReceived,
      isRecurring: i.isRecurring,
      notes: i.notes ?? null,
      sortOrder: i.sortOrder,
    })),
    expenses: rawBudget.expenses.map((e) => ({
      id: e.id,
      name: e.name,
      category: e.category as MonthlyExpenseCategoryKey,
      amount: Number(e.amount),
      isUnexpected: e.isUnexpected,
      isPaid: e.isPaid,
      isRecurring: e.isRecurring,
      notes: e.notes ?? null,
      sortOrder: e.sortOrder,
    })),
    allocations: rawBudget.allocations.map((a) => ({
      id: a.id,
      kind: a.kind as MonthlyAllocationKindKey,
      name: a.name,
      savingsGoalId: a.savingsGoalId,
      savingsGoalName: a.savingsGoal?.name ?? null,
      amount: Number(a.amount),
      isExecuted: a.isExecuted,
      linkedMovementId: a.linkedMovementId,
      isRecurring: a.isRecurring,
      notes: a.notes ?? null,
      sortOrder: a.sortOrder,
    })),
  });
}

export async function loadUserMonthlyBudgetPageData(
  userId: string,
  options?: { year?: number; month?: number }
): Promise<MonthlyBudgetPageData> {
  const nowYM = getCurrentYearMonthBRT();
  const hasExplicitTarget = Boolean(options?.year && options?.month);
  const initialYear = hasExplicitTarget ? options!.year! : nowYM.year;
  const initialMonth = hasExplicitTarget ? options!.month! : nowYM.month;

  const [allMonths, activeGoals, activeVehicles, latestMovements, initialRawBudget] =
    await Promise.all([
      prisma.monthlyBudget.findMany({
        where: { userId },
        orderBy: [{ year: "desc" }, { month: "desc" }],
        select: { id: true, year: true, month: true },
      }),
      prisma.savingsGoal.findMany({
        where: { userId, isClosed: false },
        orderBy: [{ sortOrder: "asc" }, { isEmergencyReserve: "desc" }, { name: "asc" }],
        select: { id: true, name: true, isEmergencyReserve: true },
      }),
      prisma.savingsVehicle.findMany({
        where: { userId, isArchived: false },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, institution: true },
      }),
      prisma.savingsMovement.findMany({
        where: { userId },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        distinct: ["goalId"],
        select: { goalId: true, vehicleId: true },
      }),
      prisma.monthlyBudget.findUnique({
        where: {
          userId_year_month: {
            userId,
            year: initialYear,
            month: initialMonth,
          },
        },
        include: MONTHLY_BUDGET_INCLUDE,
      }),
    ]);

  let selectedYear = initialYear;
  let selectedMonth = initialMonth;
  let rawBudget = initialRawBudget;

  // When year/month were omitted and the current calendar month doesn't exist yet,
  // fall back to the latest existing month without poisoning explicit ?year=&month= queries.
  if (!hasExplicitTarget && !rawBudget && allMonths.length > 0) {
    selectedYear = allMonths[0].year;
    selectedMonth = allMonths[0].month;
    rawBudget = await prisma.monthlyBudget.findUnique({
      where: {
        userId_year_month: {
          userId,
          year: selectedYear,
          month: selectedMonth,
        },
      },
      include: MONTHLY_BUDGET_INCLUDE,
    });
  }

  const budget = mapRawMonthlyBudget(rawBudget);

  const lastVehicleByGoal = new Map(
    latestMovements.map((m) => [m.goalId, m.vehicleId])
  );

  return {
    selectedYear,
    selectedMonth,
    budget,
    availableMonths: allMonths.map((m) => ({
      id: m.id,
      year: m.year,
      month: m.month,
      labelShort: formatMonthShortPtBR(m.year, m.month),
    })),
    activeSavingsGoals: activeGoals.map((g) => ({
      id: g.id,
      name: g.name,
      isEmergencyReserve: g.isEmergencyReserve,
      lastVehicleId: lastVehicleByGoal.get(g.id) ?? null,
    })),
    activeSavingsVehicles: activeVehicles,
  };
}

export async function loadCachedUserMonthlyBudgetPageData(
  userId: string,
  options?: { year?: number; month?: number }
): Promise<MonthlyBudgetPageData> {
  const nowYM = getCurrentYearMonthBRT();
  const hasExplicitTarget = Boolean(options?.year && options?.month);
  // Keep default (fallback-enabled) and explicit month queries in separate cache
  // namespaces so a fallback on day 1 of a new month never poisons explicit ?year=&month=.
  const keyPrefix = hasExplicitTarget
    ? `user-monthly-page-v2-${options!.year}-${options!.month}`
    : `user-monthly-page-v2-default-${nowYM.year}-${nowYM.month}`;

  return runCachedForUser({
    keyPrefix,
    userId,
    tags: [userMonthlyBudgetTag(userId)],
    revalidateSeconds: DEFAULT_USER_CACHE_TTL_SECONDS,
    loader: () => loadUserMonthlyBudgetPageData(userId, options),
  });
}

export async function loadCachedUserMonthlyBudgetHomeSummary(
  userId: string
): Promise<MonthlyBudgetHomeSummary> {
  return runCachedForUser({
    keyPrefix: "user-monthly-home-v3",
    userId,
    tags: [userMonthlyBudgetTag(userId)],
    revalidateSeconds: DEFAULT_USER_CACHE_TTL_SECONDS,
    loader: async () => {
      const nowYM = getCurrentYearMonthBRT();
      let rawBudget = await prisma.monthlyBudget.findUnique({
        where: {
          userId_year_month: {
            userId,
            year: nowYM.year,
            month: nowYM.month,
          },
        },
        include: MONTHLY_BUDGET_INCLUDE,
      });

      if (!rawBudget) {
        rawBudget = await prisma.monthlyBudget.findFirst({
          where: { userId },
          orderBy: [{ year: "desc" }, { month: "desc" }],
          include: MONTHLY_BUDGET_INCLUDE,
        });
      }

      return {
        budget: mapRawMonthlyBudget(rawBudget),
        currentYear: nowYM.year,
        currentMonth: nowYM.month,
      };
    },
  });
}
