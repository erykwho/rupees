import { addDaysISO, addMonthsISO, toISODate } from "./evolution";

const EPSILON = 1e-8;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PGBL_DEDUCTION_CAP_RATIO = 0.12;
const PGBL_MARGINAL_IR_RATE = 0.275;
const PROGRESSIVE_WITHHOLDING_IR_RATE = 0.15;

export type PensionPlanTypeKey = "PGBL" | "VGBL";
export type PensionTaxRegimeKey = "REGRESSIVE" | "PROGRESSIVE";
export type PensionPriceModeKey = "AUTO_CVM" | "MANUAL";
export type PensionRecurrenceModeKey = "AUTO_POST" | "MANUAL_CONFIRM";
export type PensionMovementTypeKey =
  | "EMPLOYEE_CONTRIBUTION"
  | "EMPLOYER_CONTRIBUTION"
  | "INITIAL_BALANCE"
  | "REDEMPTION"
  | "PORTABILITY_IN"
  | "PORTABILITY_OUT"
  | "RECONCILIATION";
export type PensionSharesSourceKey =
  | "AUTO_CVM"
  | "USER_EXACT"
  | "MANUAL_BALANCE";
export type PensionHistoryRange = "6M" | "1A" | "2A" | "5A" | "ALL";

export const PENSION_PLAN_TYPE_LABELS: Record<PensionPlanTypeKey, string> = {
  PGBL: "PGBL",
  VGBL: "VGBL",
};

export const PENSION_TAX_REGIME_LABELS: Record<PensionTaxRegimeKey, string> = {
  REGRESSIVE: "Regressivo (35% → 10%)",
  PROGRESSIVE: "Progressivo",
};

export const PENSION_TAX_REGIME_SHORT_LABELS: Record<
  PensionTaxRegimeKey,
  string
> = {
  REGRESSIVE: "Regressivo",
  PROGRESSIVE: "Progressivo",
};

export const PENSION_PRICE_MODE_LABELS: Record<PensionPriceModeKey, string> = {
  AUTO_CVM: "Automático (CVM)",
  MANUAL: "Manual",
};

export const PENSION_RECURRENCE_MODE_LABELS: Record<
  PensionRecurrenceModeKey,
  string
> = {
  AUTO_POST: "Lançar automaticamente",
  MANUAL_CONFIRM: "Confirmar em 1 clique",
};

export const PENSION_MOVEMENT_TYPE_LABELS: Record<
  PensionMovementTypeKey,
  string
> = {
  EMPLOYEE_CONTRIBUTION: "Seu aporte",
  EMPLOYER_CONTRIBUTION: "Match empresa",
  INITIAL_BALANCE: "Saldo inicial",
  REDEMPTION: "Resgate",
  PORTABILITY_IN: "Portabilidade (entrada)",
  PORTABILITY_OUT: "Portabilidade (saída)",
  RECONCILIATION: "Conciliação",
};

export interface RegressiveBracketDefinition {
  rate: number;
  label: string;
  maxDays: number | null;
  minDaysExclusive: number;
}

export const PENSION_REGRESSIVE_BRACKETS: readonly RegressiveBracketDefinition[] =
  [
    { rate: 0.35, label: "35% (até 2a)", maxDays: 730, minDaysExclusive: -1 },
    { rate: 0.3, label: "30% (2–4a)", maxDays: 1460, minDaysExclusive: 730 },
    { rate: 0.25, label: "25% (4–6a)", maxDays: 2190, minDaysExclusive: 1460 },
    { rate: 0.2, label: "20% (6–8a)", maxDays: 2920, minDaysExclusive: 2190 },
    { rate: 0.15, label: "15% (8–10a)", maxDays: 3650, minDaysExclusive: 2920 },
    {
      rate: 0.1,
      label: "10% (>10a)",
      maxDays: null,
      minDaysExclusive: 3650,
    },
  ];

export interface PensionPlanInput {
  id: string;
  name: string;
  institution: string | null;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  isCorporate: boolean;
  employerName: string | null;
  vestingPct: number | null;
  fundCnpj: string | null;
  fundSubClassId: string;
  fundName: string | null;
  priceMode: PensionPriceModeKey;
  manualQuotaPrice: number | null;
  autoContributionEnabled: boolean;
  recurrenceMode: PensionRecurrenceModeKey;
  autoContributionDay: number | null;
  autoEmployeeAmountBRL: number | null;
  autoEmployerAmountBRL: number | null;
  autoContributionStartDate: string | null; // "YYYY-MM-DD"
  isArchived: boolean;
  notes: string | null;
}

export interface PensionMovementInput {
  id: string;
  planId: string;
  date: string; // "YYYY-MM-DD"
  taxDate: string | null; // "YYYY-MM-DD"
  type: PensionMovementTypeKey;
  amountBRL: number;
  employeeCostBRL: number | null;
  employerCostBRL: number | null;
  shares: number | null;
  quotaPrice: number | null;
  sharesSource: PensionSharesSourceKey;
  recurringPeriodKey: string | null; // "YYYY-MM"
  notes: string | null;
}

export interface FundSyncMeta {
  cnpj: string;
  subClassId: string;
  fundName: string | null;
  latestDate: string | null;
  latestQuota: number | null;
  coveredFrom: string | null;
  coveredTo: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

export interface DueRecurringPeriod {
  planId: string;
  planName: string;
  periodKey: string; // "YYYY-MM"
  dateISO: string; // "YYYY-MM-DD"
  employeeAmountBRL: number;
  employerAmountBRL: number;
  missingEmployee: boolean;
  missingEmployer: boolean;
  recurrenceMode: PensionRecurrenceModeKey;
}

export interface PensionTaxBucketSummary {
  rate: number;
  label: string;
  balanceBRL: number;
  sharePct: number;
  estimatedTaxBRL: number;
}

export interface PensionMovementComputed extends PensionMovementInput {
  planName: string;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  resolvedShares: number;
  resolvedQuotaPrice: number;
  currentIrRate: number | null;
  holdingDays: number;
}

export interface PensionPlanSummary {
  id: string;
  name: string;
  institution: string | null;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  isCorporate: boolean;
  employerName: string | null;
  vestingPct: number;
  fundCnpj: string | null;
  fundCnpjFormatted: string | null;
  fundSubClassId: string;
  fundName: string | null;
  priceMode: PensionPriceModeKey;
  manualQuotaPrice: number | null;
  autoContributionEnabled: boolean;
  recurrenceMode: PensionRecurrenceModeKey;
  autoContributionDay: number | null;
  autoEmployeeAmountBRL: number | null;
  autoEmployerAmountBRL: number | null;
  autoContributionStartDate: string | null;
  isArchived: boolean;
  notes: string | null;
  totalShares: number;
  latestQuota: number;
  latestQuotaDate: string | null;
  quotaUpdatedAt: string | null;
  quotaSyncError: string | null;
  grossBalanceBRL: number;
  vestedBalanceBRL: number;
  unvestedEmployerBRL: number;
  employeeContributedBRL: number;
  employerContributedBRL: number;
  totalContributedBRL: number;
  fundReturnBRL: number;
  fundReturnPct: number;
  pocketReturnBRL: number;
  pocketReturnPct: number;
  estimatedTaxBRL: number;
  netBalanceBRL: number;
  effectiveIrRatePct: number;
  quotaReturn12mPct: number | null;
  taxBuckets: PensionTaxBucketSummary[];
  nextStepDown: { date: string; nextRate: number; amountBRL: number } | null;
  movementCount: number;
}

export interface PgblTaxBenefitSummary {
  year: number;
  hasPgblPlans: boolean;
  annualTaxableIncomeBRL: number | null;
  deductibleCapBRL: number | null;
  employeeContributedYtdBRL: number;
  employerContributedYtdBRL: number;
  scheduledRemainingThisYearBRL: number;
  projectedYearEndEmployeeBRL: number;
  currentCoveragePct: number | null;
  projectedCoveragePct: number | null;
  remainingToCapBRL: number | null;
  projectedGapToCapBRL: number | null;
  estimatedIrSavingsNowBRL: number | null;
  estimatedIrSavingsProjectedBRL: number | null;
  maxPossibleIrSavingsBRL: number | null;
}

export interface PensionDailyPoint {
  date: string; // "YYYY-MM-DD"
  grossBalanceBRL: number;
  investedCostBRL: number;
  employeeContributedBRL: number;
  employerContributedBRL: number;
  fundGainBRL: number;
  fundGainPct: number;
  netContributionBRL: number;
}

export interface PensionAggregatedChartPoint {
  date: string;
  label: string;
  tooltipLabel: string;
  grossBalanceBRL: number;
  investedCostBRL: number;
  employeeContributedBRL: number;
  employerContributedBRL: number;
  fundGainBRL: number;
  fundGainPct: number;
}

export interface PensionTotalsSummary {
  activePlansCount: number;
  archivedPlansCount: number;
  grossBalanceBRL: number;
  vestedBalanceBRL: number;
  unvestedEmployerBRL: number;
  employeeContributedBRL: number;
  employerContributedBRL: number;
  totalContributedBRL: number;
  fundReturnBRL: number;
  fundReturnPct: number;
  pocketReturnBRL: number;
  pocketReturnPct: number;
  estimatedTaxBRL: number;
  netBalanceBRL: number;
  effectiveIrRatePct: number;
  monthlyAutoEmployeeBRL: number;
  monthlyAutoEmployerBRL: number;
  latestQuotaDate: string | null;
}

export interface PensionDashboardData {
  todayISO: string;
  totals: PensionTotalsSummary;
  plans: PensionPlanSummary[];
  movements: PensionMovementComputed[];
  pgblBenefit: PgblTaxBenefitSummary;
  pendingRecurring: DueRecurringPeriod[];
  dailySeries: PensionDailyPoint[];
  taxBuckets: PensionTaxBucketSummary[];
  ipcaAnnualPct: number;
  pendingBackfillMonthsCount: number;
}

export interface PensionHomeSummary {
  activePlansCount: number;
  grossBalanceBRL: number;
  netBalanceBRL: number;
  employeeContributedBRL: number;
  employerContributedBRL: number;
  fundReturnBRL: number;
  fundReturnPct: number;
  pocketReturnPct: number;
  latestQuotaDate: string | null;
  pgblBenefit: Pick<
    PgblTaxBenefitSummary,
    | "year"
    | "hasPgblPlans"
    | "annualTaxableIncomeBRL"
    | "deductibleCapBRL"
    | "employeeContributedYtdBRL"
    | "projectedYearEndEmployeeBRL"
    | "currentCoveragePct"
    | "projectedCoveragePct"
    | "remainingToCapBRL"
  >;
}

const MONTH_NAMES_SHORT_PT = [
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

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round8(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e8) / 1e8;
}

export function normalizeCnpj(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\D/g, "");
}

export function isValidCnpj(raw: string | null | undefined): boolean {
  const digits = normalizeCnpj(raw);
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const calcDigit = (slice: string, weights: readonly number[]): number => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(slice[i]) * weights[i];
    }
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };

  const firstWeights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
  const secondWeights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

  const d1 = calcDigit(digits.slice(0, 12), firstWeights);
  if (d1 !== Number(digits[12])) return false;

  const d2 = calcDigit(digits.slice(0, 13), secondWeights);
  return d2 === Number(digits[13]);
}

export function formatCnpj(raw: string | null | undefined): string {
  const digits = normalizeCnpj(raw);
  if (digits.length !== 14) return raw?.trim() ?? "";
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

export function buildFundKey(
  cnpj: string | null | undefined,
  subClassId?: string | null
): string {
  return `${normalizeCnpj(cnpj)}::${(subClassId ?? "").trim()}`;
}

export function getTodayISOBRT(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year =
    parts.find((p) => p.type === "year")?.value ??
    String(now.getUTCFullYear());
  const month =
    parts.find((p) => p.type === "month")?.value ??
    String(now.getUTCMonth() + 1).padStart(2, "0");
  const day =
    parts.find((p) => p.type === "day")?.value ??
    String(now.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseIsoDateUTC(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y || 2000, (m || 1) - 1, d || 1));
}

export function diffDaysISO(fromISO: string, toISO: string): number {
  const from = parseIsoDateUTC(fromISO);
  const to = parseIsoDateUTC(toISO);
  return Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY);
}

/**
 * Regressive income tax table for Brazilian Private Pension plans (Law 11.053/2004):
 * - <= 2 years (<= 730 days): 35%
 * - > 2 to 4 years (<= 1460 days): 30%
 * - > 4 to 6 years (<= 2190 days): 25%
 * - > 6 to 8 years (<= 2920 days): 20%
 * - > 8 to 10 years (<= 3650 days): 15%
 * - > 10 years (> 3650 days): 10%
 */
export function getPensionRegressiveIrRate(holdingDays: number): number {
  const days = Math.max(0, Math.floor(holdingDays));
  if (days <= 730) return 0.35;
  if (days <= 1460) return 0.3;
  if (days <= 2190) return 0.25;
  if (days <= 2920) return 0.2;
  if (days <= 3650) return 0.15;
  return 0.1;
}

export function getNextRegressiveStepDown(
  taxDateISO: string,
  todayISO: string
): { date: string; nextRate: number } | null {
  const holdingDays = Math.max(0, diffDaysISO(taxDateISO, todayISO));
  const thresholds: Array<{ maxDays: number; nextRate: number }> = [
    { maxDays: 730, nextRate: 0.3 },
    { maxDays: 1460, nextRate: 0.25 },
    { maxDays: 2190, nextRate: 0.2 },
    { maxDays: 2920, nextRate: 0.15 },
    { maxDays: 3650, nextRate: 0.1 },
  ];

  for (const step of thresholds) {
    if (holdingDays <= step.maxDays) {
      return {
        date: addDaysISO(taxDateISO, step.maxDays + 1),
        nextRate: step.nextRate,
      };
    }
  }
  return null;
}

/**
 * Resolves the fund NAV quota on or near targetDateISO:
 * 1) Exact match on targetDateISO.
 * 2) Nearest trading day within the next 7 calendar days (weekend/holiday/D+1 conversion).
 * 3) Latest known trading day prior to targetDateISO (for very recent contributions pending CVM D-1/D-2 publish).
 */
export function resolveQuotaForDate(
  quotasByDate: Record<string, number> | undefined,
  sortedDates: readonly string[],
  targetDateISO: string
): { date: string; quota: number } | null {
  if (!quotasByDate || sortedDates.length === 0) return null;

  const exact = quotasByDate[targetDateISO];
  if (typeof exact === "number" && Number.isFinite(exact) && exact > EPSILON) {
    return { date: targetDateISO, quota: exact };
  }

  // Binary search for first date >= targetDateISO
  let lo = 0;
  let hi = sortedDates.length - 1;
  let firstAfterIdx = sortedDates.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sortedDates[mid] >= targetDateISO) {
      firstAfterIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  // Prefer nearest business day within [targetDateISO, targetDateISO + 7]
  if (firstAfterIdx < sortedDates.length) {
    const nextDate = sortedDates[firstAfterIdx];
    const gapDays = diffDaysISO(targetDateISO, nextDate);
    const val = quotasByDate[nextDate];
    if (gapDays >= 0 && gapDays <= 7 && typeof val === "number" && val > EPSILON) {
      return { date: nextDate, quota: val };
    }
  }

  // Fall back to latest available date <= targetDateISO
  for (let i = firstAfterIdx - 1; i >= 0; i--) {
    const d = sortedDates[i];
    const val = quotasByDate[d];
    if (typeof val === "number" && val > EPSILON) {
      return { date: d, quota: val };
    }
  }

  // Last resort: earliest date after targetDateISO
  if (firstAfterIdx < sortedDates.length) {
    const d = sortedDates[firstAfterIdx];
    const val = quotasByDate[d];
    if (typeof val === "number" && val > EPSILON) {
      return { date: d, quota: val };
    }
  }

  return null;
}

/**
 * Computes recurring periods ("YYYY-MM") that are due up to todayISO and missing
 * an EMPLOYEE_CONTRIBUTION and/or EMPLOYER_CONTRIBUTION movement for the plan.
 */
export function computeDueRecurringPeriods(
  plan: PensionPlanInput,
  planMovements: readonly PensionMovementInput[],
  todayISO: string,
  maxMonthsLookback = 24
): DueRecurringPeriod[] {
  if (
    plan.isArchived ||
    !plan.autoContributionEnabled ||
    !plan.autoContributionDay
  ) {
    return [];
  }

  const empAmt = round2(Math.max(0, plan.autoEmployeeAmountBRL ?? 0));
  const erAmt = round2(Math.max(0, plan.autoEmployerAmountBRL ?? 0));
  if (empAmt <= EPSILON && erAmt <= EPSILON) {
    return [];
  }

  const clampedDay = Math.min(28, Math.max(1, Math.trunc(plan.autoContributionDay)));
  const todayYear = Number(todayISO.slice(0, 4));
  const todayMonth = Number(todayISO.slice(5, 7));

  const startISO = plan.autoContributionStartDate
    ? plan.autoContributionStartDate.slice(0, 10)
    : `${todayYear}-${String(todayMonth).padStart(2, "0")}-01`;

  const startYear = Number(startISO.slice(0, 4));
  const startMonth = Number(startISO.slice(5, 7));

  const startIndex = startYear * 12 + (startMonth - 1);
  const todayIndex = todayYear * 12 + (todayMonth - 1);
  if (startIndex > todayIndex) return [];

  const boundedStartIndex = Math.max(
    startIndex,
    todayIndex - Math.max(1, maxMonthsLookback) + 1
  );

  const existingEmployeeKeys = new Set<string>();
  const existingEmployerKeys = new Set<string>();
  for (const mov of planMovements) {
    if (!mov.recurringPeriodKey) continue;
    if (mov.type === "EMPLOYEE_CONTRIBUTION") {
      existingEmployeeKeys.add(mov.recurringPeriodKey);
    } else if (mov.type === "EMPLOYER_CONTRIBUTION") {
      existingEmployerKeys.add(mov.recurringPeriodKey);
    }
  }

  const due: DueRecurringPeriod[] = [];

  for (let idx = boundedStartIndex; idx <= todayIndex; idx++) {
    const year = Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    const periodKey = `${year}-${String(month).padStart(2, "0")}`;
    const dateISO = `${periodKey}-${String(clampedDay).padStart(2, "0")}`;

    if (dateISO < startISO || dateISO > todayISO) continue;

    const missingEmployee = empAmt > EPSILON && !existingEmployeeKeys.has(periodKey);
    const missingEmployer = erAmt > EPSILON && !existingEmployerKeys.has(periodKey);

    if (missingEmployee || missingEmployer) {
      due.push({
        planId: plan.id,
        planName: plan.name,
        periodKey,
        dateISO,
        employeeAmountBRL: empAmt,
        employerAmountBRL: erAmt,
        missingEmployee,
        missingEmployer,
        recurrenceMode: plan.recurrenceMode,
      });
    }
  }

  return due;
}

interface PensionTaxLot {
  taxDate: string;
  shares: number;
  costBRL: number;
  employerRatio: number; // 0 = 100% employee, 1 = 100% employer
}

interface InternalPlanReplayResult {
  summary: PensionPlanSummary;
  computedMovements: PensionMovementComputed[];
  dailyByDate: Map<
    string,
    {
      grossBalanceBRL: number;
      investedCostBRL: number;
      employeeContributedBRL: number;
      employerContributedBRL: number;
      netContributionBRL: number;
    }
  >;
  firstMovementDate: string | null;
}

function getLatestQuotaInfo(
  plan: PensionPlanInput,
  quotasByDate: Record<string, number> | undefined,
  sortedDates: readonly string[],
  syncMeta: FundSyncMeta | undefined,
  todayISO: string
): { quota: number; date: string | null } {
  if (plan.priceMode === "AUTO_CVM" && sortedDates.length > 0 && quotasByDate) {
    // Pick latest date <= todayISO
    for (let i = sortedDates.length - 1; i >= 0; i--) {
      const d = sortedDates[i];
      if (d <= todayISO) {
        const val = quotasByDate[d];
        if (typeof val === "number" && val > EPSILON) {
          return { quota: val, date: d };
        }
      }
    }
    const lastDate = sortedDates[sortedDates.length - 1];
    const lastVal = quotasByDate[lastDate];
    if (typeof lastVal === "number" && lastVal > EPSILON) {
      return { quota: lastVal, date: lastDate };
    }
  }

  if (
    plan.priceMode === "AUTO_CVM" &&
    syncMeta?.latestQuota &&
    syncMeta.latestQuota > EPSILON
  ) {
    return {
      quota: syncMeta.latestQuota,
      date: syncMeta.latestDate,
    };
  }

  if (plan.manualQuotaPrice && plan.manualQuotaPrice > EPSILON) {
    return { quota: plan.manualQuotaPrice, date: null };
  }

  return { quota: 1, date: null };
}

function replayPensionPlan(params: {
  plan: PensionPlanInput;
  movements: readonly PensionMovementInput[];
  quotasByDate?: Record<string, number>;
  syncMeta?: FundSyncMeta;
  todayISO: string;
}): InternalPlanReplayResult {
  const { plan, movements, quotasByDate, syncMeta, todayISO } = params;

  const sortedQuotaDates = quotasByDate
    ? Object.keys(quotasByDate).sort()
    : [];

  const latest = getLatestQuotaInfo(
    plan,
    quotasByDate,
    sortedQuotaDates,
    syncMeta,
    todayISO
  );

  const sortedMovements = [...movements].sort((a, b) => {
    const da = a.date.slice(0, 10);
    const db = b.date.slice(0, 10);
    if (da !== db) return da.localeCompare(db);
    // Process INITIAL_BALANCE before other same-day entries
    if (a.type === "INITIAL_BALANCE" && b.type !== "INITIAL_BALANCE") return -1;
    if (b.type === "INITIAL_BALANCE" && a.type !== "INITIAL_BALANCE") return 1;
    return a.id.localeCompare(b.id);
  });

  const lots: PensionTaxLot[] = [];
  let totalShares = 0;
  let employeeContributedBRL = 0;
  let employerContributedBRL = 0;

  // Store resolved movement values to reconstruct daily series cleanly
  const resolvedMovements: Array<{
    mov: PensionMovementInput;
    dateISO: string;
    taxDateISO: string;
    sharesDelta: number;
    quotaUsed: number;
    employeeCostDelta: number;
    employerCostDelta: number;
    netFlowBRL: number;
    isScaleReconciliation: boolean;
  }> = [];

  for (const mov of sortedMovements) {
    const dateISO = mov.date.slice(0, 10);
    const taxDateISO = (mov.taxDate ?? mov.date).slice(0, 10);
    const absAmount = Math.abs(mov.amountBRL);

    // Determine effective quota for this movement date
    const resolvedQ =
      mov.quotaPrice && mov.quotaPrice > EPSILON
        ? { date: dateISO, quota: mov.quotaPrice }
        : plan.priceMode === "AUTO_CVM"
          ? resolveQuotaForDate(quotasByDate, sortedQuotaDates, dateISO)
          : null;
    const quotaUsed = resolvedQ?.quota ?? latest.quota ?? 1;

    if (mov.type === "INITIAL_BALANCE") {
      const shares =
        mov.shares !== null && Number.isFinite(mov.shares) && mov.shares > 0
          ? mov.shares
          : quotaUsed > EPSILON
            ? absAmount / quotaUsed
            : 0;
      const hasExplicitBreakdown =
        mov.employeeCostBRL !== null || mov.employerCostBRL !== null;
      const empCost = hasExplicitBreakdown
        ? Math.max(0, mov.employeeCostBRL ?? 0)
        : absAmount;
      const erCost = hasExplicitBreakdown
        ? Math.max(0, mov.employerCostBRL ?? 0)
        : 0;
      const totalCost = empCost + erCost;
      const employerRatio =
        totalCost > EPSILON ? Math.min(1, Math.max(0, erCost / totalCost)) : 0;

      if (shares > EPSILON) {
        lots.push({
          taxDate: taxDateISO,
          shares,
          costBRL: totalCost > EPSILON ? totalCost : absAmount,
          employerRatio,
        });
      }
      totalShares += shares;
      employeeContributedBRL += empCost;
      employerContributedBRL += erCost;

      resolvedMovements.push({
        mov,
        dateISO,
        taxDateISO,
        sharesDelta: shares,
        quotaUsed,
        employeeCostDelta: empCost,
        employerCostDelta: erCost,
        netFlowBRL: totalCost > EPSILON ? totalCost : absAmount,
        isScaleReconciliation: false,
      });
    } else if (
      mov.type === "EMPLOYEE_CONTRIBUTION" ||
      mov.type === "EMPLOYER_CONTRIBUTION" ||
      mov.type === "PORTABILITY_IN"
    ) {
      const shares =
        mov.shares !== null &&
        Number.isFinite(mov.shares) &&
        mov.shares > 0 &&
        mov.sharesSource === "USER_EXACT"
          ? mov.shares
          : mov.shares !== null &&
              Number.isFinite(mov.shares) &&
              mov.shares > 0 &&
              plan.priceMode === "MANUAL"
            ? mov.shares
            : quotaUsed > EPSILON
              ? absAmount / quotaUsed
              : 0;

      const isEmployer = mov.type === "EMPLOYER_CONTRIBUTION";
      const hasExplicitPortabilityBreakdown =
        mov.type === "PORTABILITY_IN" &&
        (mov.employeeCostBRL !== null || mov.employerCostBRL !== null);
      const empCost = hasExplicitPortabilityBreakdown
        ? Math.max(0, mov.employeeCostBRL ?? 0)
        : isEmployer
          ? 0
          : absAmount;
      const erCost = hasExplicitPortabilityBreakdown
        ? Math.max(0, mov.employerCostBRL ?? 0)
        : isEmployer
          ? absAmount
          : 0;
      const totalLotCost = hasExplicitPortabilityBreakdown
        ? empCost + erCost
        : absAmount;
      const employerRatio = hasExplicitPortabilityBreakdown
        ? totalLotCost > EPSILON
          ? Math.min(1, Math.max(0, erCost / totalLotCost))
          : 0
        : isEmployer
          ? 1
          : 0;

      if (shares > EPSILON) {
        lots.push({
          taxDate: taxDateISO,
          shares,
          costBRL: totalLotCost > EPSILON ? totalLotCost : absAmount,
          employerRatio,
        });
      }
      totalShares += shares;
      employeeContributedBRL += empCost;
      employerContributedBRL += erCost;

      resolvedMovements.push({
        mov,
        dateISO,
        taxDateISO,
        sharesDelta: shares,
        quotaUsed,
        employeeCostDelta: empCost,
        employerCostDelta: erCost,
        netFlowBRL: totalLotCost > EPSILON ? totalLotCost : absAmount,
        isScaleReconciliation: false,
      });
    } else if (mov.type === "REDEMPTION" || mov.type === "PORTABILITY_OUT") {
      const sharesOut =
        mov.shares !== null && Number.isFinite(mov.shares) && Math.abs(mov.shares) > 0
          ? Math.abs(mov.shares)
          : quotaUsed > EPSILON
            ? absAmount / quotaUsed
            : 0;

      let remainingToRemove = Math.min(totalShares, sharesOut);
      let removedEmployeeCost = 0;
      let removedEmployerCost = 0;

      while (remainingToRemove > EPSILON && lots.length > 0) {
        const lot = lots[0];
        if (lot.shares <= remainingToRemove + EPSILON) {
          removedEmployeeCost += lot.costBRL * (1 - lot.employerRatio);
          removedEmployerCost += lot.costBRL * lot.employerRatio;
          remainingToRemove -= lot.shares;
          lots.shift();
        } else {
          const frac = remainingToRemove / lot.shares;
          const removedCost = lot.costBRL * frac;
          removedEmployeeCost += removedCost * (1 - lot.employerRatio);
          removedEmployerCost += removedCost * lot.employerRatio;
          lot.shares -= remainingToRemove;
          lot.costBRL -= removedCost;
          remainingToRemove = 0;
        }
      }

      const actualRemovedShares = Math.min(totalShares, sharesOut);
      totalShares = Math.max(0, totalShares - actualRemovedShares);
      employeeContributedBRL = Math.max(
        0,
        employeeContributedBRL - removedEmployeeCost
      );
      employerContributedBRL = Math.max(
        0,
        employerContributedBRL - removedEmployerCost
      );

      resolvedMovements.push({
        mov,
        dateISO,
        taxDateISO,
        sharesDelta: -actualRemovedShares,
        quotaUsed,
        employeeCostDelta: -removedEmployeeCost,
        employerCostDelta: -removedEmployerCost,
        netFlowBRL: -absAmount,
        isScaleReconciliation: false,
      });
    } else if (mov.type === "RECONCILIATION") {
      // Signed share/balance reconciliation (never changes contributed cost basis)
      const sharesDelta =
        mov.shares !== null && Number.isFinite(mov.shares)
          ? mov.shares
          : quotaUsed > EPSILON
            ? mov.amountBRL / quotaUsed
            : 0;

      const prevShares = totalShares;
      const nextShares = Math.max(0, prevShares + sharesDelta);
      if (prevShares > EPSILON && lots.length > 0) {
        const scale = nextShares / prevShares;
        for (const lot of lots) {
          lot.shares *= scale;
        }
        if (nextShares <= EPSILON) {
          lots.length = 0;
        }
      } else if (nextShares > EPSILON) {
        lots.push({
          taxDate: taxDateISO,
          shares: nextShares,
          costBRL: 0,
          employerRatio: 0,
        });
      }
      totalShares = nextShares;

      resolvedMovements.push({
        mov,
        dateISO,
        taxDateISO,
        sharesDelta: nextShares - prevShares,
        quotaUsed,
        employeeCostDelta: 0,
        employerCostDelta: 0,
        netFlowBRL: 0,
        isScaleReconciliation: true,
      });
    }
  }

  const grossBalanceBRL = round2(totalShares * latest.quota);
  const vestingPct =
    plan.vestingPct !== null && Number.isFinite(plan.vestingPct)
      ? Math.min(100, Math.max(0, plan.vestingPct))
      : 100;

  let employeeCurrentValueRaw = 0;
  let employerCurrentValueRaw = 0;
  let estimatedTaxRaw = 0;

  const bucketMap = new Map<
    number,
    { balance: number; tax: number }
  >();
  for (const b of PENSION_REGRESSIVE_BRACKETS) {
    bucketMap.set(b.rate, { balance: 0, tax: 0 });
  }

  let nextStepDown: { date: string; nextRate: number; amountBRL: number } | null =
    null;

  for (const lot of lots) {
    if (lot.shares <= EPSILON) continue;
    const lotValue = lot.shares * latest.quota;
    employerCurrentValueRaw += lotValue * lot.employerRatio;
    employeeCurrentValueRaw += lotValue * (1 - lot.employerRatio);

    const holdingDays = Math.max(0, diffDaysISO(lot.taxDate, todayISO));
    const irRate =
      plan.taxRegime === "REGRESSIVE"
        ? getPensionRegressiveIrRate(holdingDays)
        : PROGRESSIVE_WITHHOLDING_IR_RATE;

    const taxableBase =
      plan.planType === "PGBL"
        ? lotValue
        : Math.max(0, lotValue - lot.costBRL);
    const lotTax = taxableBase * irRate;
    estimatedTaxRaw += lotTax;

    if (plan.taxRegime === "REGRESSIVE") {
      const entry = bucketMap.get(irRate);
      if (entry) {
        entry.balance += lotValue;
        entry.tax += lotTax;
      }

      const step = getNextRegressiveStepDown(lot.taxDate, todayISO);
      if (step) {
        if (!nextStepDown || step.date < nextStepDown.date) {
          nextStepDown = {
            date: step.date,
            nextRate: step.nextRate,
            amountBRL: lotValue,
          };
        } else if (step.date === nextStepDown.date) {
          nextStepDown.amountBRL += lotValue;
        }
      }
    }
  }

  const unvestedEmployerBRL = round2(
    employerCurrentValueRaw * (1 - vestingPct / 100)
  );
  const vestedBalanceBRL = round2(
    employeeCurrentValueRaw + employerCurrentValueRaw * (vestingPct / 100)
  );

  const empTotal = round2(employeeContributedBRL);
  const erTotal = round2(employerContributedBRL);
  const totalContributedBRL = round2(empTotal + erTotal);
  const fundReturnBRL = round2(grossBalanceBRL - totalContributedBRL);
  const fundReturnPct =
    totalContributedBRL > EPSILON
      ? round2((fundReturnBRL / totalContributedBRL) * 100)
      : 0;
  const pocketReturnBRL = round2(grossBalanceBRL - empTotal);
  const pocketReturnPct =
    empTotal > EPSILON ? round2((pocketReturnBRL / empTotal) * 100) : 0;

  const estimatedTaxBRL = round2(estimatedTaxRaw);
  const netBalanceBRL = round2(Math.max(0, grossBalanceBRL - estimatedTaxBRL));
  const effectiveIrRatePct =
    grossBalanceBRL > EPSILON
      ? round2((estimatedTaxBRL / grossBalanceBRL) * 100)
      : 0;

  // Compute 12M quota return when AUTO_CVM has history >= ~350 days
  let quotaReturn12mPct: number | null = null;
  if (
    plan.priceMode === "AUTO_CVM" &&
    latest.date &&
    latest.quota > EPSILON &&
    quotasByDate &&
    sortedQuotaDates.length > 1
  ) {
    const oneYearAgoISO = addMonthsISO(latest.date, -12);
    const pastQuota = resolveQuotaForDate(
      quotasByDate,
      sortedQuotaDates,
      oneYearAgoISO
    );
    if (
      pastQuota &&
      pastQuota.quota > EPSILON &&
      diffDaysISO(pastQuota.date, latest.date) >= 300
    ) {
      quotaReturn12mPct = round2(
        ((latest.quota - pastQuota.quota) / pastQuota.quota) * 100
      );
    }
  }

  const taxBuckets: PensionTaxBucketSummary[] =
    plan.taxRegime === "REGRESSIVE"
      ? PENSION_REGRESSIVE_BRACKETS.map((b) => {
          const entry = bucketMap.get(b.rate) ?? { balance: 0, tax: 0 };
          return {
            rate: b.rate,
            label: b.label,
            balanceBRL: round2(entry.balance),
            sharePct:
              grossBalanceBRL > EPSILON
                ? round2((entry.balance / grossBalanceBRL) * 100)
                : 0,
            estimatedTaxBRL: round2(entry.tax),
          };
        })
      : [];

  if (nextStepDown) {
    nextStepDown = {
      ...nextStepDown,
      amountBRL: round2(nextStepDown.amountBRL),
    };
  }

  // Build computed movements for UI display (newest first)
  const computedMovements: PensionMovementComputed[] = resolvedMovements
    .map((item) => {
      const holdingDays = Math.max(0, diffDaysISO(item.taxDateISO, todayISO));
      const isInflow =
        item.mov.type === "EMPLOYEE_CONTRIBUTION" ||
        item.mov.type === "EMPLOYER_CONTRIBUTION" ||
        item.mov.type === "INITIAL_BALANCE" ||
        item.mov.type === "PORTABILITY_IN";
      const currentIrRate = isInflow
        ? plan.taxRegime === "REGRESSIVE"
          ? getPensionRegressiveIrRate(holdingDays)
          : PROGRESSIVE_WITHHOLDING_IR_RATE
        : null;

      return {
        ...item.mov,
        planName: plan.name,
        planType: plan.planType,
        taxRegime: plan.taxRegime,
        resolvedShares: round8(item.sharesDelta),
        resolvedQuotaPrice: round8(item.quotaUsed),
        currentIrRate,
        holdingDays,
      };
    })
    .reverse();

  // Build daily valuation series for this plan
  const dailyByDate = new Map<
    string,
    {
      grossBalanceBRL: number;
      investedCostBRL: number;
      employeeContributedBRL: number;
      employerContributedBRL: number;
      netContributionBRL: number;
    }
  >();

  const firstMovementDate =
    resolvedMovements.length > 0 ? resolvedMovements[0].dateISO : null;

  if (firstMovementDate && firstMovementDate <= todayISO) {
    const byDateMovs = new Map<string, typeof resolvedMovements>();
    for (const rm of resolvedMovements) {
      const arr = byDateMovs.get(rm.dateISO);
      if (arr) arr.push(rm);
      else byDateMovs.set(rm.dateISO, [rm]);
    }

    let runningShares = 0;
    let runningEmpCost = 0;
    let runningErCost = 0;
    let lastKnownQuota = resolvedMovements[0].quotaUsed || latest.quota || 1;

    // Pre-seed lastKnownQuota from latest quota on or before firstMovementDate
    if (plan.priceMode === "AUTO_CVM" && quotasByDate && sortedQuotaDates.length > 0) {
      const q = resolveQuotaForDate(
        quotasByDate,
        sortedQuotaDates,
        firstMovementDate
      );
      if (q && q.quota > EPSILON) {
        lastKnownQuota = q.quota;
      }
    }

    let cursor = firstMovementDate;
    let guard = 0;
    while (cursor <= todayISO && guard < 15000) {
      guard++;
      if (plan.priceMode === "AUTO_CVM" && quotasByDate) {
        const dayQ = quotasByDate[cursor];
        if (typeof dayQ === "number" && dayQ > EPSILON) {
          lastKnownQuota = dayQ;
        }
      } else if (plan.manualQuotaPrice && plan.manualQuotaPrice > EPSILON) {
        lastKnownQuota = plan.manualQuotaPrice;
      }

      const dayMovs = byDateMovs.get(cursor);
      let dayNetFlow = 0;
      if (dayMovs) {
        for (const rm of dayMovs) {
          runningShares = Math.max(0, runningShares + rm.sharesDelta);
          runningEmpCost = Math.max(0, runningEmpCost + rm.employeeCostDelta);
          runningErCost = Math.max(0, runningErCost + rm.employerCostDelta);
          dayNetFlow += rm.netFlowBRL;
          if (rm.quotaUsed > EPSILON && plan.priceMode === "MANUAL") {
            lastKnownQuota = rm.quotaUsed;
          }
        }
      }

      const grossVal =
        cursor === todayISO
          ? grossBalanceBRL
          : round2(runningShares * lastKnownQuota);
      const empVal = round2(runningEmpCost);
      const erVal = round2(runningErCost);

      dailyByDate.set(cursor, {
        grossBalanceBRL: grossVal,
        investedCostBRL: round2(empVal + erVal),
        employeeContributedBRL: empVal,
        employerContributedBRL: erVal,
        netContributionBRL: round2(dayNetFlow),
      });

      cursor = addDaysISO(cursor, 1);
    }
  }

  return {
    summary: {
      id: plan.id,
      name: plan.name,
      institution: plan.institution,
      planType: plan.planType,
      taxRegime: plan.taxRegime,
      isCorporate: plan.isCorporate,
      employerName: plan.employerName,
      vestingPct,
      fundCnpj: plan.fundCnpj,
      fundCnpjFormatted: plan.fundCnpj ? formatCnpj(plan.fundCnpj) : null,
      fundSubClassId: plan.fundSubClassId,
      fundName: plan.fundName ?? syncMeta?.fundName ?? null,
      priceMode: plan.priceMode,
      manualQuotaPrice: plan.manualQuotaPrice,
      autoContributionEnabled: plan.autoContributionEnabled,
      recurrenceMode: plan.recurrenceMode,
      autoContributionDay: plan.autoContributionDay,
      autoEmployeeAmountBRL: plan.autoEmployeeAmountBRL,
      autoEmployerAmountBRL: plan.autoEmployerAmountBRL,
      autoContributionStartDate: plan.autoContributionStartDate,
      isArchived: plan.isArchived,
      notes: plan.notes,
      totalShares: round8(totalShares),
      latestQuota: round8(latest.quota),
      latestQuotaDate: latest.date,
      quotaUpdatedAt: syncMeta?.updatedAt ?? null,
      quotaSyncError: syncMeta?.lastError ?? null,
      grossBalanceBRL,
      vestedBalanceBRL,
      unvestedEmployerBRL,
      employeeContributedBRL: empTotal,
      employerContributedBRL: erTotal,
      totalContributedBRL,
      fundReturnBRL,
      fundReturnPct,
      pocketReturnBRL,
      pocketReturnPct,
      estimatedTaxBRL,
      netBalanceBRL,
      effectiveIrRatePct,
      quotaReturn12mPct,
      taxBuckets,
      nextStepDown,
      movementCount: movements.length,
    },
    computedMovements,
    dailyByDate,
    firstMovementDate,
  };
}

export function computePgblTaxBenefitSummary(params: {
  plans: readonly PensionPlanInput[];
  movements: readonly PensionMovementInput[];
  annualTaxableIncomeBRL: number | null;
  todayISO: string;
}): PgblTaxBenefitSummary {
  const { plans, movements, annualTaxableIncomeBRL, todayISO } = params;
  const year = Number(todayISO.slice(0, 4));
  const yearPrefix = `${year}-`;
  const currentMonth = Number(todayISO.slice(5, 7));

  const pgblPlanIds = new Set(
    plans.filter((p) => p.planType === "PGBL").map((p) => p.id)
  );
  const activePgblPlans = plans.filter(
    (p) => p.planType === "PGBL" && !p.isArchived
  );
  const hasPgblPlans = pgblPlanIds.size > 0;

  let employeeContributedYtdBRL = 0;
  let employerContributedYtdBRL = 0;

  const postedEmployeePeriodsByPlan = new Map<string, Set<string>>();

  for (const mov of movements) {
    if (!pgblPlanIds.has(mov.planId)) continue;
    const d = mov.date.slice(0, 10);
    if (!d.startsWith(yearPrefix)) continue;

    if (mov.type === "EMPLOYEE_CONTRIBUTION") {
      employeeContributedYtdBRL += Math.abs(mov.amountBRL);
      if (mov.recurringPeriodKey) {
        const set = postedEmployeePeriodsByPlan.get(mov.planId) ?? new Set();
        set.add(mov.recurringPeriodKey);
        postedEmployeePeriodsByPlan.set(mov.planId, set);
      }
    } else if (mov.type === "EMPLOYER_CONTRIBUTION") {
      employerContributedYtdBRL += Math.abs(mov.amountBRL);
    }
  }

  // Project remaining scheduled employee contributions through Dec 31 of the current year
  let scheduledRemainingThisYearBRL = 0;
  for (const plan of activePgblPlans) {
    if (
      !plan.autoContributionEnabled ||
      !plan.autoContributionDay ||
      !plan.autoEmployeeAmountBRL ||
      plan.autoEmployeeAmountBRL <= EPSILON
    ) {
      continue;
    }

    const clampedDay = Math.min(28, Math.max(1, Math.trunc(plan.autoContributionDay)));
    const startISO = plan.autoContributionStartDate?.slice(0, 10) ?? `${yearPrefix}01-01`;
    const posted = postedEmployeePeriodsByPlan.get(plan.id) ?? new Set<string>();

    for (let m = currentMonth; m <= 12; m++) {
      const periodKey = `${year}-${String(m).padStart(2, "0")}`;
      const dueDate = `${periodKey}-${String(clampedDay).padStart(2, "0")}`;
      if (dueDate < startISO) continue;
      if (posted.has(periodKey)) continue;
      // Include either future months or current month if not yet posted
      if (m > currentMonth || dueDate >= todayISO || plan.recurrenceMode === "MANUAL_CONFIRM") {
        scheduledRemainingThisYearBRL += plan.autoEmployeeAmountBRL;
      }
    }
  }

  employeeContributedYtdBRL = round2(employeeContributedYtdBRL);
  employerContributedYtdBRL = round2(employerContributedYtdBRL);
  scheduledRemainingThisYearBRL = round2(scheduledRemainingThisYearBRL);
  const projectedYearEndEmployeeBRL = round2(
    employeeContributedYtdBRL + scheduledRemainingThisYearBRL
  );

  const validIncome =
    annualTaxableIncomeBRL !== null &&
    Number.isFinite(annualTaxableIncomeBRL) &&
    annualTaxableIncomeBRL > EPSILON
      ? round2(annualTaxableIncomeBRL)
      : null;

  if (validIncome === null) {
    return {
      year,
      hasPgblPlans,
      annualTaxableIncomeBRL: null,
      deductibleCapBRL: null,
      employeeContributedYtdBRL,
      employerContributedYtdBRL,
      scheduledRemainingThisYearBRL,
      projectedYearEndEmployeeBRL,
      currentCoveragePct: null,
      projectedCoveragePct: null,
      remainingToCapBRL: null,
      projectedGapToCapBRL: null,
      estimatedIrSavingsNowBRL: null,
      estimatedIrSavingsProjectedBRL: null,
      maxPossibleIrSavingsBRL: null,
    };
  }

  const deductibleCapBRL = round2(validIncome * PGBL_DEDUCTION_CAP_RATIO);
  const currentCoveragePct =
    deductibleCapBRL > EPSILON
      ? round2((employeeContributedYtdBRL / deductibleCapBRL) * 100)
      : 0;
  const projectedCoveragePct =
    deductibleCapBRL > EPSILON
      ? round2((projectedYearEndEmployeeBRL / deductibleCapBRL) * 100)
      : 0;
  const remainingToCapBRL = round2(
    Math.max(0, deductibleCapBRL - employeeContributedYtdBRL)
  );
  const projectedGapToCapBRL = round2(
    Math.max(0, deductibleCapBRL - projectedYearEndEmployeeBRL)
  );

  const estimatedIrSavingsNowBRL = round2(
    Math.min(employeeContributedYtdBRL, deductibleCapBRL) * PGBL_MARGINAL_IR_RATE
  );
  const estimatedIrSavingsProjectedBRL = round2(
    Math.min(projectedYearEndEmployeeBRL, deductibleCapBRL) *
      PGBL_MARGINAL_IR_RATE
  );
  const maxPossibleIrSavingsBRL = round2(
    deductibleCapBRL * PGBL_MARGINAL_IR_RATE
  );

  return {
    year,
    hasPgblPlans,
    annualTaxableIncomeBRL: validIncome,
    deductibleCapBRL,
    employeeContributedYtdBRL,
    employerContributedYtdBRL,
    scheduledRemainingThisYearBRL,
    projectedYearEndEmployeeBRL,
    currentCoveragePct,
    projectedCoveragePct,
    remainingToCapBRL,
    projectedGapToCapBRL,
    estimatedIrSavingsNowBRL,
    estimatedIrSavingsProjectedBRL,
    maxPossibleIrSavingsBRL,
  };
}

export function computePensionDashboard(params: {
  plans: readonly PensionPlanInput[];
  movements: readonly PensionMovementInput[];
  quotasByFundKey: Record<string, Record<string, number>>;
  syncMetaByFundKey: Record<string, FundSyncMeta>;
  annualTaxableIncomeBRL: number | null;
  todayISO: string;
  ipcaAnnualPct?: number;
  pendingBackfillMonthsCount?: number;
}): PensionDashboardData {
  const {
    plans,
    movements,
    quotasByFundKey,
    syncMetaByFundKey,
    annualTaxableIncomeBRL,
    todayISO,
    ipcaAnnualPct = 4.5,
    pendingBackfillMonthsCount = 0,
  } = params;

  const movsByPlan = new Map<string, PensionMovementInput[]>();
  for (const m of movements) {
    const arr = movsByPlan.get(m.planId);
    if (arr) arr.push(m);
    else movsByPlan.set(m.planId, [m]);
  }

  const replays: InternalPlanReplayResult[] = plans.map((plan) => {
    const fundKey = plan.fundCnpj
      ? buildFundKey(plan.fundCnpj, plan.fundSubClassId)
      : "";
    return replayPensionPlan({
      plan,
      movements: movsByPlan.get(plan.id) ?? [],
      quotasByDate: fundKey ? quotasByFundKey[fundKey] : undefined,
      syncMeta: fundKey ? syncMetaByFundKey[fundKey] : undefined,
      todayISO,
    });
  });

  // Sort plans: active first, then auto-contributing first, then highest balance, then name
  const planSummaries = replays
    .map((r) => r.summary)
    .sort((a, b) => {
      if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
      if (a.autoContributionEnabled !== b.autoContributionEnabled) {
        return a.autoContributionEnabled ? -1 : 1;
      }
      if (Math.abs(b.grossBalanceBRL - a.grossBalanceBRL) > EPSILON) {
        return b.grossBalanceBRL - a.grossBalanceBRL;
      }
      return a.name.localeCompare(b.name, "pt-BR");
    });

  const allComputedMovements = replays
    .flatMap((r) => r.computedMovements)
    .sort((a, b) => {
      const da = a.date.slice(0, 10);
      const db = b.date.slice(0, 10);
      if (da !== db) return db.localeCompare(da);
      return b.id.localeCompare(a.id);
    });

  const activePlans = planSummaries.filter((p) => !p.isArchived);
  const archivedPlansCount = planSummaries.length - activePlans.length;

  let grossBalanceBRL = 0;
  let vestedBalanceBRL = 0;
  let unvestedEmployerBRL = 0;
  let employeeContributedBRL = 0;
  let employerContributedBRL = 0;
  let estimatedTaxBRL = 0;
  let monthlyAutoEmployeeBRL = 0;
  let monthlyAutoEmployerBRL = 0;
  let latestQuotaDate: string | null = null;

  const consolidatedBucketMap = new Map<
    number,
    { balance: number; tax: number }
  >();
  for (const b of PENSION_REGRESSIVE_BRACKETS) {
    consolidatedBucketMap.set(b.rate, { balance: 0, tax: 0 });
  }

  for (const p of planSummaries) {
    // Include active plans (and any archived plan that still has remaining balance)
    grossBalanceBRL += p.grossBalanceBRL;
    vestedBalanceBRL += p.vestedBalanceBRL;
    unvestedEmployerBRL += p.unvestedEmployerBRL;
    employeeContributedBRL += p.employeeContributedBRL;
    employerContributedBRL += p.employerContributedBRL;
    estimatedTaxBRL += p.estimatedTaxBRL;

    if (!p.isArchived && p.autoContributionEnabled) {
      monthlyAutoEmployeeBRL += Math.max(0, p.autoEmployeeAmountBRL ?? 0);
      monthlyAutoEmployerBRL += Math.max(0, p.autoEmployerAmountBRL ?? 0);
    }

    if (
      p.latestQuotaDate &&
      (!latestQuotaDate || p.latestQuotaDate > latestQuotaDate)
    ) {
      latestQuotaDate = p.latestQuotaDate;
    }

    for (const bucket of p.taxBuckets) {
      const curr = consolidatedBucketMap.get(bucket.rate);
      if (curr) {
        curr.balance += bucket.balanceBRL;
        curr.tax += bucket.estimatedTaxBRL;
      }
    }
  }

  grossBalanceBRL = round2(grossBalanceBRL);
  vestedBalanceBRL = round2(vestedBalanceBRL);
  unvestedEmployerBRL = round2(unvestedEmployerBRL);
  employeeContributedBRL = round2(employeeContributedBRL);
  employerContributedBRL = round2(employerContributedBRL);
  const totalContributedBRL = round2(
    employeeContributedBRL + employerContributedBRL
  );
  const fundReturnBRL = round2(grossBalanceBRL - totalContributedBRL);
  const fundReturnPct =
    totalContributedBRL > EPSILON
      ? round2((fundReturnBRL / totalContributedBRL) * 100)
      : 0;
  const pocketReturnBRL = round2(grossBalanceBRL - employeeContributedBRL);
  const pocketReturnPct =
    employeeContributedBRL > EPSILON
      ? round2((pocketReturnBRL / employeeContributedBRL) * 100)
      : 0;
  estimatedTaxBRL = round2(estimatedTaxBRL);
  const netBalanceBRL = round2(Math.max(0, grossBalanceBRL - estimatedTaxBRL));
  const effectiveIrRatePct =
    grossBalanceBRL > EPSILON
      ? round2((estimatedTaxBRL / grossBalanceBRL) * 100)
      : 0;

  const taxBuckets: PensionTaxBucketSummary[] = PENSION_REGRESSIVE_BRACKETS.map(
    (b) => {
      const entry = consolidatedBucketMap.get(b.rate) ?? { balance: 0, tax: 0 };
      return {
        rate: b.rate,
        label: b.label,
        balanceBRL: round2(entry.balance),
        sharePct:
          grossBalanceBRL > EPSILON
            ? round2((entry.balance / grossBalanceBRL) * 100)
            : 0,
        estimatedTaxBRL: round2(entry.tax),
      };
    }
  );

  // Merge consolidated daily series across all plans
  const earliestDates = replays
    .map((r) => r.firstMovementDate)
    .filter((d): d is string => d !== null)
    .sort();
  const globalFirstDate = earliestDates[0] ?? null;

  const dailySeries: PensionDailyPoint[] = [];
  if (globalFirstDate && globalFirstDate <= todayISO) {
    let cursor = globalFirstDate;
    let guard = 0;
    while (cursor <= todayISO && guard < 15000) {
      guard++;
      let gross = 0;
      let cost = 0;
      let emp = 0;
      let er = 0;
      let netFlow = 0;

      for (const r of replays) {
        const pt = r.dailyByDate.get(cursor);
        if (!pt) continue;
        gross += pt.grossBalanceBRL;
        cost += pt.investedCostBRL;
        emp += pt.employeeContributedBRL;
        er += pt.employerContributedBRL;
        netFlow += pt.netContributionBRL;
      }

      const grossR = round2(gross);
      const costR = round2(cost);
      const gainR = round2(grossR - costR);
      const gainPct = costR > EPSILON ? round2((gainR / costR) * 100) : 0;

      dailySeries.push({
        date: cursor,
        grossBalanceBRL: grossR,
        investedCostBRL: costR,
        employeeContributedBRL: round2(emp),
        employerContributedBRL: round2(er),
        fundGainBRL: gainR,
        fundGainPct: gainPct,
        netContributionBRL: round2(netFlow),
      });

      cursor = addDaysISO(cursor, 1);
    }
  }

  // Pending recurring periods (only surfaces MANUAL_CONFIRM or any unposted due period)
  const pendingRecurring = plans.flatMap((plan) =>
    computeDueRecurringPeriods(plan, movsByPlan.get(plan.id) ?? [], todayISO)
  );

  const pgblBenefit = computePgblTaxBenefitSummary({
    plans,
    movements,
    annualTaxableIncomeBRL,
    todayISO,
  });

  return {
    todayISO,
    totals: {
      activePlansCount: activePlans.length,
      archivedPlansCount,
      grossBalanceBRL,
      vestedBalanceBRL,
      unvestedEmployerBRL,
      employeeContributedBRL,
      employerContributedBRL,
      totalContributedBRL,
      fundReturnBRL,
      fundReturnPct,
      pocketReturnBRL,
      pocketReturnPct,
      estimatedTaxBRL,
      netBalanceBRL,
      effectiveIrRatePct,
      monthlyAutoEmployeeBRL: round2(monthlyAutoEmployeeBRL),
      monthlyAutoEmployerBRL: round2(monthlyAutoEmployerBRL),
      latestQuotaDate,
    },
    plans: planSummaries,
    movements: allComputedMovements,
    pgblBenefit,
    pendingRecurring,
    dailySeries,
    taxBuckets,
    ipcaAnnualPct,
    pendingBackfillMonthsCount,
  };
}

export function buildPensionHomeSummary(
  data: PensionDashboardData
): PensionHomeSummary {
  return {
    activePlansCount: data.totals.activePlansCount,
    grossBalanceBRL: data.totals.grossBalanceBRL,
    netBalanceBRL: data.totals.netBalanceBRL,
    employeeContributedBRL: data.totals.employeeContributedBRL,
    employerContributedBRL: data.totals.employerContributedBRL,
    fundReturnBRL: data.totals.fundReturnBRL,
    fundReturnPct: data.totals.fundReturnPct,
    pocketReturnPct: data.totals.pocketReturnPct,
    latestQuotaDate: data.totals.latestQuotaDate,
    pgblBenefit: {
      year: data.pgblBenefit.year,
      hasPgblPlans: data.pgblBenefit.hasPgblPlans,
      annualTaxableIncomeBRL: data.pgblBenefit.annualTaxableIncomeBRL,
      deductibleCapBRL: data.pgblBenefit.deductibleCapBRL,
      employeeContributedYtdBRL: data.pgblBenefit.employeeContributedYtdBRL,
      projectedYearEndEmployeeBRL: data.pgblBenefit.projectedYearEndEmployeeBRL,
      currentCoveragePct: data.pgblBenefit.currentCoveragePct,
      projectedCoveragePct: data.pgblBenefit.projectedCoveragePct,
      remainingToCapBRL: data.pgblBenefit.remainingToCapBRL,
    },
  };
}

export function aggregatePensionHistorySeries(
  dailySeries: readonly PensionDailyPoint[],
  range: PensionHistoryRange
): PensionAggregatedChartPoint[] {
  if (dailySeries.length === 0) return [];

  const lastDate = dailySeries[dailySeries.length - 1].date;
  const startDate = (() => {
    switch (range) {
      case "6M":
        return addMonthsISO(lastDate, -6);
      case "1A":
        return addMonthsISO(lastDate, -12);
      case "2A":
        return addMonthsISO(lastDate, -24);
      case "5A":
        return addMonthsISO(lastDate, -60);
      case "ALL":
        return null;
    }
  })();

  const filtered = startDate
    ? dailySeries.filter((p) => p.date >= startDate)
    : [...dailySeries];
  const points = filtered.length > 0 ? filtered : [...dailySeries];

  // Use daily points for short ranges (<= 400 days) and month-end points for longer ranges
  const useMonthly = points.length > 400;

  const formatShortDate = (iso: string, includeYear: boolean) => {
    const [y, m, d] = iso.split("-");
    return includeYear ? `${d}/${m}/${y.slice(-2)}` : `${d}/${m}`;
  };

  const formatFullDate = (iso: string) => {
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  };

  if (!useMonthly) {
    const spansYears =
      points[0].date.slice(0, 4) !== points[points.length - 1].date.slice(0, 4);
    return points.map((pt) => ({
      date: pt.date,
      label: formatShortDate(pt.date, spansYears),
      tooltipLabel: formatFullDate(pt.date),
      grossBalanceBRL: pt.grossBalanceBRL,
      investedCostBRL: pt.investedCostBRL,
      employeeContributedBRL: pt.employeeContributedBRL,
      employerContributedBRL: pt.employerContributedBRL,
      fundGainBRL: pt.fundGainBRL,
      fundGainPct: pt.fundGainPct,
    }));
  }

  const byMonth = new Map<string, PensionDailyPoint>();
  for (const pt of points) {
    byMonth.set(pt.date.slice(0, 7), pt);
  }

  return Array.from(byMonth.entries()).map(([ym, pt]) => {
    const [y, m] = ym.split("-");
    const monthLabel = MONTH_NAMES_SHORT_PT[Math.max(0, Number(m) - 1)] ?? m;
    return {
      date: pt.date,
      label: `${monthLabel}/${y.slice(-2)}`,
      tooltipLabel: `${monthLabel}/${y}`,
      grossBalanceBRL: pt.grossBalanceBRL,
      investedCostBRL: pt.investedCostBRL,
      employeeContributedBRL: pt.employeeContributedBRL,
      employerContributedBRL: pt.employerContributedBRL,
      fundGainBRL: pt.fundGainBRL,
      fundGainPct: pt.fundGainPct,
    };
  });
}

export function normalizeMovementDateISO(value: Date | string): string {
  return toISODate(value);
}
