import { computeAssetPosition, type QuoteMapEntry } from "./calculations";
import { addDaysISO, addMonthsISO, toISODate } from "./evolution";
import {
  ASSET_CLASS_LABELS,
  type AssetInput,
  type CurrencyCode,
  type TransactionInput,
  VARIABLE_INCOME_CLASSES,
  type VariableIncomeClassKey,
  getYahooSymbol,
  isVariableIncomeClass,
} from "./types";

const EPSILON = 1e-8;
const USD_BRL_SYMBOL = "USDBRL=X";

export const JCP_TAX_RATE = 0.15;
export const US_DIVIDEND_TAX_RATE = 0.3;

export type DividendEventTypeKey = "DIVIDEND" | "JCP" | "FII_YIELD" | "OTHER";
export type DividendDataSourceKey = "B3" | "YAHOO";
export type DividendTaxMode = "NET" | "GROSS";
export type DividendHistoryRange = "12M" | "YTD" | "2A" | "5A" | "ALL";
export type DividendHistoryGranularity = "MONTHLY" | "YEARLY";
export type DividendCadence =
  | "MONTHLY"
  | "QUARTERLY"
  | "SEMIANNUAL"
  | "ANNUAL"
  | "IRREGULAR"
  | "NONE";
export type UserDividendStatus = "PAID" | "CONFIRMED" | "OPEN_DATA_COM";

export const DIVIDEND_EVENT_TYPE_LABELS: Record<DividendEventTypeKey, string> = {
  DIVIDEND: "Dividendo",
  JCP: "JCP",
  FII_YIELD: "Rendimento",
  OTHER: "Provento",
};

export const DIVIDEND_CADENCE_LABELS: Record<DividendCadence, string> = {
  MONTHLY: "Mensal",
  QUARTERLY: "Trimestral",
  SEMIANNUAL: "Semestral",
  ANNUAL: "Anual",
  IRREGULAR: "Irregular",
  NONE: "Sem histórico",
};

const MONTH_NAMES_SHORT = [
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
];

export interface MarketDividendEvent {
  id?: string;
  symbol: string;
  eventKey: string;
  exDate: string; // "YYYY-MM-DD"
  dataCom: string | null; // "YYYY-MM-DD" (inclusive last day with rights)
  paymentDate: string | null; // "YYYY-MM-DD"
  eventType: DividendEventTypeKey;
  amountPerShare: number;
  currency: CurrencyCode;
  source: DividendDataSourceKey;
  relatedTo?: string | null;
  isSplitAdjusted?: boolean;
}

export interface UserDividendEvent {
  id: string;
  assetId: string;
  ticker: string;
  assetClass: VariableIncomeClassKey;
  currency: CurrencyCode;
  source: DividendDataSourceKey;
  eventType: DividendEventTypeKey;
  exDate: string;
  dataCom: string | null;
  paymentDate: string | null;
  effectiveDate: string; // paymentDate ?? exDate
  isEstimatedPaymentDate: boolean;
  isFuture: boolean;
  status: UserDividendStatus;
  relatedTo: string | null;
  eligibleQty: number;
  amountPerShare: number;
  taxRate: number;
  grossNative: number;
  netNative: number;
  fxRate: number;
  grossBRL: number;
  netBRL: number;
}

export type ClassAmountRecord = Record<VariableIncomeClassKey, number>;

export interface DividendHistoryBucket {
  key: string; // "YYYY-MM" or "YYYY"
  label: string; // "Nov/26" or "2026"
  tooltipLabel: string; // "Nov/2026" or "2026"
  grossBRL: number;
  netBRL: number;
  byClassGross: ClassAmountRecord;
  byClassNet: ClassAmountRecord;
  eventCount: number;
}

export interface AssetDividendSummary {
  assetId: string;
  ticker: string;
  assetClass: VariableIncomeClassKey;
  sector: string;
  currency: CurrencyCode;
  isActive: boolean;
  quantity: number;
  avgPriceNative: number;
  currentPriceNative: number;
  currentValueBRL: number;
  investedCostBRL: number;
  dpa12mGrossNative: number;
  dpa12mNetNative: number;
  estimatedAnnualGrossBRL: number;
  estimatedAnnualNetBRL: number;
  estimatedMonthlyGrossBRL: number;
  estimatedMonthlyNetBRL: number;
  dy12mGrossPct: number;
  dy12mNetPct: number;
  yoc12mGrossPct: number;
  yoc12mNetPct: number;
  received12mGrossBRL: number;
  received12mNetBRL: number;
  receivedAllTimeGrossBRL: number;
  receivedAllTimeNetBRL: number;
  shareOfEstimatedNetPct: number;
  shareOfEstimatedGrossPct: number;
  cadence: DividendCadence;
  primarySource: DividendDataSourceKey | null;
  hasEstimatedPaymentDates: boolean;
  hasSplitAdjustedEvents: boolean;
  seasonalityMonths: number[]; // 0..11
  seasonalityMonthlyNetBRL: number[]; // length 12 (Jan..Dec)
  seasonalityMonthlyGrossBRL: number[]; // length 12 (Jan..Dec)
  recentEvents: UserDividendEvent[];
}

export interface DividendClassBreakdown {
  assetClass: VariableIncomeClassKey;
  label: string;
  currentValueBRL: number;
  investedCostBRL: number;
  estimatedAnnualNetBRL: number;
  estimatedAnnualGrossBRL: number;
  estimatedMonthlyNetBRL: number;
  estimatedMonthlyGrossBRL: number;
  received12mNetBRL: number;
  received12mGrossBRL: number;
  shareOfEstimatedNetPct: number;
  shareOfEstimatedGrossPct: number;
  dy12mNetPct: number;
  dy12mGrossPct: number;
  yoc12mNetPct: number;
  yoc12mGrossPct: number;
  assetCount: number;
}

export interface DividendSeasonalityMonth {
  monthIndex: number; // 0..11
  monthKey: string; // "YYYY-MM"
  label: string; // "Dez/26"
  shortMonth: string; // "Dez"
  estimatedNetBRL: number;
  estimatedGrossBRL: number;
  byClassNet: ClassAmountRecord;
  byClassGross: ClassAmountRecord;
  topContributors: Array<{
    ticker: string;
    assetClass: VariableIncomeClassKey;
    estimatedNetBRL: number;
    estimatedGrossBRL: number;
  }>;
}

export interface DividendCoverageInfo {
  totalRvAssets: number;
  syncedAssets: number;
  b3Count: number;
  yahooCount: number;
  fallbackBrCount: number;
  lastSyncedAt: string | null;
}

export interface DividendKpis {
  rvMarketValueBRL: number;
  rvCostBasisBRL: number;
  estimatedAnnualNetBRL: number;
  estimatedAnnualGrossBRL: number;
  estimatedMonthlyNetBRL: number;
  estimatedMonthlyGrossBRL: number;
  received12mNetBRL: number;
  received12mGrossBRL: number;
  receivedYtdNetBRL: number;
  receivedYtdGrossBRL: number;
  receivedAllTimeNetBRL: number;
  receivedAllTimeGrossBRL: number;
  upcomingNetBRL: number;
  upcomingGrossBRL: number;
  upcomingCount: number;
  dy12mNetPct: number;
  dy12mGrossPct: number;
  yoc12mNetPct: number;
  yoc12mGrossPct: number;
}

export interface DividendDashboardData {
  asOfDate: string; // "YYYY-MM-DD"
  usdBrl: number;
  usdBrlUpdatedAt: string | null;
  monthlyGoalBRL: number | null;
  ipcaAnnualPct: number;
  rvMonthlyContributionAverages: Record<3 | 6 | 12, number>;
  kpis: DividendKpis;
  monthlySeries: DividendHistoryBucket[];
  yearlySeries: DividendHistoryBucket[];
  upcomingEvents: UserDividendEvent[];
  recentPaidEvents: UserDividendEvent[];
  assetSummaries: AssetDividendSummary[];
  classBreakdown: DividendClassBreakdown[];
  seasonalityNext12Months: DividendSeasonalityMonth[];
  coverage: DividendCoverageInfo;
}

export interface DividendHomeSummary {
  estimatedMonthlyNetBRL: number;
  estimatedMonthlyGrossBRL: number;
  estimatedAnnualNetBRL: number;
  estimatedAnnualGrossBRL: number;
  dy12mNetPct: number;
  dy12mGrossPct: number;
  yoc12mNetPct: number;
  yoc12mGrossPct: number;
  lastClosedMonthLabel: string | null;
  lastClosedMonthNetBRL: number;
  lastClosedMonthGrossBRL: number;
  currentMonthLabel: string;
  currentMonthNetBRL: number;
  currentMonthGrossBRL: number;
  monthlyGoalBRL: number | null;
  upcomingCount: number;
  upcomingNetBRL: number;
  upcomingGrossBRL: number;
  nextPayment: {
    ticker: string;
    assetClass: VariableIncomeClassKey;
    paymentDate: string;
    isEstimatedPaymentDate: boolean;
    status: UserDividendStatus;
    netBRL: number;
    grossBRL: number;
  } | null;
}

export interface AssetDividendMetrics {
  assetId: string;
  dy12mNetPct: number;
  dy12mGrossPct: number;
  yoc12mNetPct: number;
  yoc12mGrossPct: number;
  estimatedAnnualNetBRL: number;
  estimatedMonthlyNetBRL: number;
  dpa12mNetNative: number;
  cadence: DividendCadence;
  hasData: boolean;
}

export interface AggregatedDividendChartPoint {
  key: string;
  label: string;
  tooltipLabel: string;
  totalBRL: number;
  BR_STOCK: number;
  BR_FII: number;
  US_STOCK: number;
  US_REIT: number;
  eventCount: number;
}

function createEmptyClassRecord(): ClassAmountRecord {
  return {
    BR_STOCK: 0,
    BR_FII: 0,
    US_STOCK: 0,
    US_REIT: 0,
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round6(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e6) / 1e6;
}

function formatMonthLabel(monthKey: string): {
  label: string;
  tooltipLabel: string;
  shortMonth: string;
} {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const monthIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
  const shortMonth = MONTH_NAMES_SHORT[monthIdx] ?? mStr;
  return {
    label: `${shortMonth}/${String(year).slice(-2)}`,
    tooltipLabel: `${shortMonth}/${year}`,
    shortMonth,
  };
}

/**
 * Returns the withholding tax rate applied to a dividend event for Brazilian individual investors.
 * - JCP (BR_STOCK): 15%
 * - US dividends (US_STOCK / US_REIT): 30%
 * - BR dividends & BR FII yields: 0%
 */
export function getDividendTaxRate(
  assetClass: VariableIncomeClassKey,
  eventType: DividendEventTypeKey
): number {
  if (assetClass === "US_STOCK" || assetClass === "US_REIT") {
    return US_DIVIDEND_TAX_RATE;
  }
  if (assetClass === "BR_STOCK" && eventType === "JCP") {
    return JCP_TAX_RATE;
  }
  return 0;
}

/**
 * Resolves layered market events for a single symbol so B3 always takes precedence
 * in its covered range while Yahoo seamlessly backfills older multi-year history
 * (especially for BR FIIs) without double-counting boundary events.
 */
export function resolveEffectiveMarketEvents(
  events: MarketDividendEvent[]
): MarketDividendEvent[] {
  if (events.length === 0) return [];

  const valid = events.filter(
    (e) =>
      Number.isFinite(e.amountPerShare) &&
      e.amountPerShare > 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.exDate)
  );
  if (valid.length === 0) return [];

  const b3Events = valid.filter((e) => e.source === "B3");
  const yahooEvents = valid.filter((e) => e.source === "YAHOO");

  let merged: MarketDividendEvent[];
  if (b3Events.length === 0) {
    merged = yahooEvents;
  } else {
    let earliestB3Date = b3Events[0].dataCom ?? b3Events[0].exDate;
    for (const ev of b3Events) {
      const refDate = ev.dataCom ?? ev.exDate;
      if (refDate < earliestB3Date) earliestB3Date = refDate;
    }
    // 5-day buffer absorbs weekends/holidays between B3 data-com and Yahoo ex-date
    const yahooCutoff = addDaysISO(earliestB3Date, -5);
    const olderYahoo = yahooEvents.filter((e) => e.exDate < yahooCutoff);
    merged = [...b3Events, ...olderYahoo];
  }

  return merged.sort((a, b) => {
    const effA = a.paymentDate ?? a.exDate;
    const effB = b.paymentDate ?? b.exDate;
    if (effA !== effB) return effA.localeCompare(effB);
    if (a.exDate !== b.exDate) return a.exDate.localeCompare(b.exDate);
    return a.eventKey.localeCompare(b.eventKey);
  });
}

/**
 * Computes the exact share quantity held by the user on an event's cutoff date.
 * - When `dataCom` is present (B3): inclusive (`txDate <= dataCom`).
 * - When only `exDate` is present (Yahoo): strictly prior (`txDate < exDate`).
 */
export function computeEligibleQuantity(
  sortedTransactions: Array<{
    dateISO: string;
    type: TransactionInput["type"];
    quantity: number;
  }>,
  cutoff: { exDate: string; dataCom: string | null }
): number {
  let qty = 0;
  for (const tx of sortedTransactions) {
    const eligible = cutoff.dataCom
      ? tx.dateISO <= cutoff.dataCom
      : tx.dateISO < cutoff.exDate;
    if (!eligible) break;

    if (tx.type === "BUY") {
      qty += Math.abs(tx.quantity);
    } else if (tx.type === "SELL") {
      qty = Math.max(0, qty - Math.abs(tx.quantity));
    }
  }
  return qty > EPSILON ? qty : 0;
}

function resolveHistoricalFxRate(params: {
  dateISO: string;
  todayISO: string;
  historicalUsdBrl: Record<string, number>;
  currentUsdBrl: number;
}): number {
  const { dateISO, todayISO, historicalUsdBrl, currentUsdBrl } = params;
  if (dateISO >= todayISO) return currentUsdBrl;

  const exact = historicalUsdBrl[dateISO];
  if (typeof exact === "number" && exact > 0) return exact;

  // Carry forward up to 15 days for weekends/holidays
  for (let offset = 1; offset <= 15; offset++) {
    const prev = historicalUsdBrl[addDaysISO(dateISO, -offset)];
    if (typeof prev === "number" && prev > 0) return prev;
  }

  return currentUsdBrl;
}

export function detectDividendCadence(
  events: MarketDividendEvent[],
  todayISO: string
): DividendCadence {
  const twoYearsAgo = addDaysISO(todayISO, -730);
  const oneYearAgo = addDaysISO(todayISO, -365);

  const recent2y = events.filter((e) => {
    const eff = e.paymentDate ?? e.exDate;
    return eff > twoYearsAgo && eff <= todayISO;
  });
  if (recent2y.length === 0) return "NONE";

  const months1y = new Set<string>();
  const months2y = new Set<string>();
  for (const ev of recent2y) {
    const eff = ev.paymentDate ?? ev.exDate;
    const monthKey = eff.slice(0, 7);
    months2y.add(monthKey);
    if (eff > oneYearAgo) {
      months1y.add(monthKey);
    }
  }

  const count1y = months1y.size;
  if (count1y >= 10) return "MONTHLY";

  const hasSpanOver15m =
    recent2y.length >= 2 &&
    (recent2y[0].paymentDate ?? recent2y[0].exDate) < addDaysISO(todayISO, -450);
  const annualizedMonths = hasSpanOver15m
    ? months2y.size / 2
    : Math.max(count1y, months2y.size);

  if (annualizedMonths >= 9.5) return "MONTHLY";
  if (annualizedMonths >= 2.75 && annualizedMonths <= 5.25) return "QUARTERLY";
  if (annualizedMonths >= 1.75 && annualizedMonths < 2.75) return "SEMIANNUAL";
  if (annualizedMonths >= 0.75 && annualizedMonths < 1.75) return "ANNUAL";
  return "IRREGULAR";
}

function computeRvMonthlyContributionAverages(params: {
  rvAssetIds: Set<string>;
  assetCurrencyById: Map<string, CurrencyCode>;
  transactions: TransactionInput[];
  historicalUsdBrl: Record<string, number>;
  currentUsdBrl: number;
  todayISO: string;
}): Record<3 | 6 | 12, number> {
  const {
    rvAssetIds,
    assetCurrencyById,
    transactions,
    historicalUsdBrl,
    currentUsdBrl,
    todayISO,
  } = params;

  const currentMonthKey = todayISO.slice(0, 7);
  const monthlyNetFlow = new Map<string, number>();

  for (const tx of transactions) {
    if (!rvAssetIds.has(tx.assetId)) continue;
    if (tx.type !== "BUY" && tx.type !== "SELL") continue;
    const dateISO = toISODate(tx.date);
    const monthKey = dateISO.slice(0, 7);
    if (monthKey >= currentMonthKey) continue; // closed months only

    const currency = assetCurrencyById.get(tx.assetId) ?? "BRL";
    const fx =
      currency === "USD"
        ? resolveHistoricalFxRate({
            dateISO,
            todayISO,
            historicalUsdBrl,
            currentUsdBrl,
          })
        : 1;
    const signedBRL =
      (tx.type === "BUY" ? 1 : -1) * Math.abs(tx.totalAmount) * fx;
    monthlyNetFlow.set(monthKey, (monthlyNetFlow.get(monthKey) ?? 0) + signedBRL);
  }

  const result: Record<3 | 6 | 12, number> = { 3: 0, 6: 0, 12: 0 };
  const [curY, curM] = currentMonthKey.split("-").map(Number);

  for (const windowSize of [3, 6, 12] as const) {
    let sum = 0;
    for (let i = 1; i <= windowSize; i++) {
      const d = new Date(Date.UTC(curY, curM - 1 - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(
        2,
        "0"
      )}`;
      sum += monthlyNetFlow.get(key) ?? 0;
    }
    result[windowSize] = round2(Math.max(0, sum / windowSize));
  }

  return result;
}

/**
 * Pure domain engine computing the complete automatic Dividends dashboard from:
 * - User's variable-income assets and transactions
 * - Shared market dividend events (layered B3 + Yahoo)
 * - Current and historical quotes / USDBRL FX rates
 */
export function computeDividendDashboard(params: {
  assets: AssetInput[];
  transactions: TransactionInput[];
  marketEventsBySymbol: Record<string, MarketDividendEvent[]>;
  syncMetaBySymbol?: Record<
    string,
    { primarySource: DividendDataSourceKey | null; updatedAt: string | null }
  >;
  currentQuotes: Record<string, QuoteMapEntry>;
  historicalPrices?: Record<string, Record<string, number>>;
  currentUsdBrl: number;
  currentUsdBrlUpdatedAt: string | null;
  todayISO: string;
  monthlyGoalBRL?: number | null;
  ipcaAnnualPct?: number;
}): DividendDashboardData {
  const {
    assets,
    transactions,
    marketEventsBySymbol,
    syncMetaBySymbol = {},
    currentQuotes,
    historicalPrices = {},
    currentUsdBrl,
    currentUsdBrlUpdatedAt,
    todayISO,
    monthlyGoalBRL = null,
    ipcaAnnualPct = 4.5,
  } = params;

  const rvAssets = assets.filter((a): a is AssetInput & { assetClass: VariableIncomeClassKey } =>
    isVariableIncomeClass(a.assetClass)
  );
  const rvAssetIds = new Set(rvAssets.map((a) => a.id));
  const assetCurrencyById = new Map(rvAssets.map((a) => [a.id, a.currency]));
  const historicalUsdBrl = historicalPrices[USD_BRL_SYMBOL] ?? {};

  // Group transactions by assetId
  const txByAssetId = new Map<string, TransactionInput[]>();
  for (const tx of transactions) {
    if (!rvAssetIds.has(tx.assetId)) continue;
    const list = txByAssetId.get(tx.assetId);
    if (list) list.push(tx);
    else txByAssetId.set(tx.assetId, [tx]);
  }

  const trailing12mStart = addDaysISO(todayISO, -365);
  const trailing24mStart = addDaysISO(todayISO, -730);
  const trailing36mStart = addDaysISO(todayISO, -1095);
  const currentYearPrefix = `${todayISO.slice(0, 4)}-`;

  const allPaidEvents: UserDividendEvent[] = [];
  const allUpcomingEvents: UserDividendEvent[] = [];
  const assetSummaries: AssetDividendSummary[] = [];

  const monthlyMap = new Map<string, DividendHistoryBucket>();
  const yearlyMap = new Map<string, DividendHistoryBucket>();

  let rvMarketValueBRL = 0;
  let rvCostBasisBRL = 0;
  let estimatedAnnualNetBRL = 0;
  let estimatedAnnualGrossBRL = 0;
  let received12mNetBRL = 0;
  let received12mGrossBRL = 0;
  let receivedYtdNetBRL = 0;
  let receivedYtdGrossBRL = 0;
  let receivedAllTimeNetBRL = 0;
  let receivedAllTimeGrossBRL = 0;
  let upcomingNetBRL = 0;
  let upcomingGrossBRL = 0;

  // Coverage stats across active/held RV assets
  let syncedAssets = 0;
  let b3Count = 0;
  let yahooCount = 0;
  let fallbackBrCount = 0;
  let latestSyncedAt: string | null = null;

  for (const asset of rvAssets) {
    const assetTxs = txByAssetId.get(asset.id) ?? [];
    const position = computeAssetPosition(assetTxs);
    const sortedTxs = [...assetTxs]
      .filter((t) => t.type === "BUY" || t.type === "SELL")
      .map((t) => ({
        id: t.id,
        dateISO: toISODate(t.date),
        type: t.type,
        quantity: t.quantity,
      }))
      .sort((a, b) => {
        if (a.dateISO !== b.dateISO) return a.dateISO.localeCompare(b.dateISO);
        return a.id.localeCompare(b.id);
      });

    const symbol = getYahooSymbol(asset.ticker, asset.assetClass) ?? asset.ticker;
    const rawEvents = marketEventsBySymbol[symbol] ?? [];
    const effectiveEvents = resolveEffectiveMarketEvents(rawEvents);

    const syncMeta = syncMetaBySymbol[symbol];
    if (syncMeta?.updatedAt) {
      syncedAssets++;
      if (!latestSyncedAt || syncMeta.updatedAt > latestSyncedAt) {
        latestSyncedAt = syncMeta.updatedAt;
      }
      if (syncMeta.primarySource === "B3") {
        b3Count++;
      } else if (syncMeta.primarySource === "YAHOO") {
        yahooCount++;
        if (asset.assetClass === "BR_STOCK" || asset.assetClass === "BR_FII") {
          fallbackBrCount++;
        }
      }
    } else if (effectiveEvents.length > 0) {
      syncedAssets++;
      const hasB3 = effectiveEvents.some((e) => e.source === "B3");
      if (hasB3) b3Count++;
      else {
        yahooCount++;
        if (asset.assetClass === "BR_STOCK" || asset.assetClass === "BR_FII") {
          fallbackBrCount++;
        }
      }
    }

    const quotePrice =
      asset.priceMode === "MANUAL"
        ? (asset.manualPrice ?? position.avgPrice)
        : (currentQuotes[symbol]?.price ?? asset.manualPrice ?? position.avgPrice);
    const currentPriceNative = Number.isFinite(quotePrice) && quotePrice > 0 ? quotePrice : 0;
    const currentFx = asset.currency === "USD" ? currentUsdBrl : 1;
    const currentValueBRL = position.quantity * currentPriceNative * currentFx;
    const investedCostBRL = position.investedCost * currentFx;

    if (position.quantity > EPSILON) {
      rvMarketValueBRL += currentValueBRL;
      rvCostBasisBRL += investedCostBRL;
    }

    let dpa12mGrossNative = 0;
    let dpa12mNetNative = 0;
    let assetReceived12mGrossBRL = 0;
    let assetReceived12mNetBRL = 0;
    let assetReceivedAllTimeGrossBRL = 0;
    let assetReceivedAllTimeNetBRL = 0;

    const assetPaidEvents: UserDividendEvent[] = [];
    const assetUpcomingEvents: UserDividendEvent[] = [];

    // Track seasonality over last 36 months (calendar month 0..11)
    const seasonalityMonthsSet = new Set<number>();
    const monthGrossSum = new Array<number>(12).fill(0);
    const monthNetSum = new Array<number>(12).fill(0);
    let firstEventIn3y: string | null = null;
    let hasEstimatedPaymentDates = false;
    let hasSplitAdjustedEvents = false;

    for (const ev of effectiveEvents) {
      const effectiveDate = ev.paymentDate ?? ev.exDate;
      const isEstimatedPaymentDate = ev.paymentDate === null;
      const isFuture = effectiveDate > todayISO;
      const taxRate = getDividendTaxRate(asset.assetClass, ev.eventType);
      const netPerShare = ev.amountPerShare * (1 - taxRate);

      if (isEstimatedPaymentDate) hasEstimatedPaymentDates = true;
      if (ev.isSplitAdjusted) hasSplitAdjustedEvents = true;

      // 1) Market trailing 12M DPA (independent of when the user bought)
      if (effectiveDate > trailing12mStart && effectiveDate <= todayISO) {
        dpa12mGrossNative += ev.amountPerShare;
        dpa12mNetNative += netPerShare;
      }

      // 2) Market seasonality window (last 36M for averages, last 24M for active calendar months)
      if (effectiveDate > trailing36mStart && effectiveDate <= todayISO) {
        if (!firstEventIn3y || effectiveDate < firstEventIn3y) {
          firstEventIn3y = effectiveDate;
        }
        const calMonth = Number(effectiveDate.slice(5, 7)) - 1;
        if (calMonth >= 0 && calMonth < 12) {
          monthGrossSum[calMonth] += ev.amountPerShare;
          monthNetSum[calMonth] += netPerShare;
          if (effectiveDate > trailing24mStart) {
            seasonalityMonthsSet.add(calMonth);
          }
        }
      }

      // 3) User eligibility & personal cash flow
      let status: UserDividendStatus;
      let eligibleQty: number;
      if (!isFuture) {
        status = "PAID";
        eligibleQty = computeEligibleQuantity(sortedTxs, {
          exDate: ev.exDate,
          dataCom: ev.dataCom,
        });
      } else {
        const rightsLocked = ev.dataCom
          ? ev.dataCom < todayISO
          : ev.exDate <= todayISO;
        if (rightsLocked) {
          status = "CONFIRMED";
          eligibleQty = computeEligibleQuantity(sortedTxs, {
            exDate: ev.exDate,
            dataCom: ev.dataCom,
          });
        } else {
          status = "OPEN_DATA_COM";
          eligibleQty = position.quantity;
        }
      }

      if (eligibleQty <= EPSILON) continue;

      const fxRate =
        asset.currency === "USD"
          ? resolveHistoricalFxRate({
              dateISO: effectiveDate,
              todayISO,
              historicalUsdBrl,
              currentUsdBrl,
            })
          : 1;

      const grossNative = eligibleQty * ev.amountPerShare;
      const netNative = grossNative * (1 - taxRate);
      const grossBRL = grossNative * fxRate;
      const netBRL = netNative * fxRate;

      const userEvent: UserDividendEvent = {
        id: `${asset.id}:${ev.source}:${ev.eventKey}`,
        assetId: asset.id,
        ticker: asset.ticker,
        assetClass: asset.assetClass,
        currency: asset.currency,
        source: ev.source,
        eventType: ev.eventType,
        exDate: ev.exDate,
        dataCom: ev.dataCom,
        paymentDate: ev.paymentDate,
        effectiveDate,
        isEstimatedPaymentDate,
        isFuture,
        status,
        relatedTo: ev.relatedTo ?? null,
        eligibleQty,
        amountPerShare: ev.amountPerShare,
        taxRate,
        grossNative: round6(grossNative),
        netNative: round6(netNative),
        fxRate,
        grossBRL: round2(grossBRL),
        netBRL: round2(netBRL),
      };

      if (isFuture) {
        assetUpcomingEvents.push(userEvent);
        allUpcomingEvents.push(userEvent);
        upcomingGrossBRL += grossBRL;
        upcomingNetBRL += netBRL;
      } else {
        assetPaidEvents.push(userEvent);
        allPaidEvents.push(userEvent);

        assetReceivedAllTimeGrossBRL += grossBRL;
        assetReceivedAllTimeNetBRL += netBRL;
        receivedAllTimeGrossBRL += grossBRL;
        receivedAllTimeNetBRL += netBRL;

        if (effectiveDate > trailing12mStart) {
          assetReceived12mGrossBRL += grossBRL;
          assetReceived12mNetBRL += netBRL;
          received12mGrossBRL += grossBRL;
          received12mNetBRL += netBRL;
        }
        if (effectiveDate.startsWith(currentYearPrefix)) {
          receivedYtdGrossBRL += grossBRL;
          receivedYtdNetBRL += netBRL;
        }

        // Aggregate monthly bucket
        const monthKey = effectiveDate.slice(0, 7);
        let mBucket = monthlyMap.get(monthKey);
        if (!mBucket) {
          const fmt = formatMonthLabel(monthKey);
          mBucket = {
            key: monthKey,
            label: fmt.label,
            tooltipLabel: fmt.tooltipLabel,
            grossBRL: 0,
            netBRL: 0,
            byClassGross: createEmptyClassRecord(),
            byClassNet: createEmptyClassRecord(),
            eventCount: 0,
          };
          monthlyMap.set(monthKey, mBucket);
        }
        mBucket.grossBRL += grossBRL;
        mBucket.netBRL += netBRL;
        mBucket.byClassGross[asset.assetClass] += grossBRL;
        mBucket.byClassNet[asset.assetClass] += netBRL;
        mBucket.eventCount += 1;

        // Aggregate yearly bucket
        const yearKey = effectiveDate.slice(0, 4);
        let yBucket = yearlyMap.get(yearKey);
        if (!yBucket) {
          yBucket = {
            key: yearKey,
            label: yearKey,
            tooltipLabel: yearKey,
            grossBRL: 0,
            netBRL: 0,
            byClassGross: createEmptyClassRecord(),
            byClassNet: createEmptyClassRecord(),
            eventCount: 0,
          };
          yearlyMap.set(yearKey, yBucket);
        }
        yBucket.grossBRL += grossBRL;
        yBucket.netBRL += netBRL;
        yBucket.byClassGross[asset.assetClass] += grossBRL;
        yBucket.byClassNet[asset.assetClass] += netBRL;
        yBucket.eventCount += 1;
      }
    }

    // Current run-rate annual/monthly income based on current holdings
    const assetEstAnnualGrossBRL =
      position.quantity > EPSILON
        ? position.quantity * dpa12mGrossNative * currentFx
        : 0;
    const assetEstAnnualNetBRL =
      position.quantity > EPSILON
        ? position.quantity * dpa12mNetNative * currentFx
        : 0;

    estimatedAnnualGrossBRL += assetEstAnnualGrossBRL;
    estimatedAnnualNetBRL += assetEstAnnualNetBRL;

    const dy12mGrossPct =
      currentPriceNative > EPSILON
        ? (dpa12mGrossNative / currentPriceNative) * 100
        : 0;
    const dy12mNetPct =
      currentPriceNative > EPSILON
        ? (dpa12mNetNative / currentPriceNative) * 100
        : 0;
    const yoc12mGrossPct =
      position.avgPrice > EPSILON
        ? (dpa12mGrossNative / position.avgPrice) * 100
        : 0;
    const yoc12mNetPct =
      position.avgPrice > EPSILON
        ? (dpa12mNetNative / position.avgPrice) * 100
        : 0;

    // Seasonality per calendar month (scaled by current holdings)
    const seasonalityMonthlyGrossBRL = new Array<number>(12).fill(0);
    const seasonalityMonthlyNetBRL = new Array<number>(12).fill(0);
    if (position.quantity > EPSILON && firstEventIn3y) {
      const startYear = Number(firstEventIn3y.slice(0, 4));
      const startMonth = Number(firstEventIn3y.slice(5, 7)) - 1;
      const endYear = Number(todayISO.slice(0, 4));
      const endMonth = Number(todayISO.slice(5, 7)) - 1;
      const occurrences = new Array<number>(12).fill(0);

      let cursorY = startYear;
      let cursorM = startMonth;
      while (cursorY < endYear || (cursorY === endYear && cursorM <= endMonth)) {
        occurrences[cursorM] += 1;
        cursorM += 1;
        if (cursorM >= 12) {
          cursorM = 0;
          cursorY += 1;
        }
      }

      for (let m = 0; m < 12; m++) {
        const div = Math.max(1, occurrences[m]);
        seasonalityMonthlyGrossBRL[m] = round2(
          (monthGrossSum[m] / div) * position.quantity * currentFx
        );
        seasonalityMonthlyNetBRL[m] = round2(
          (monthNetSum[m] / div) * position.quantity * currentFx
        );
      }
    }

    const cadence = detectDividendCadence(effectiveEvents, todayISO);
    const primarySource: DividendDataSourceKey | null =
      syncMeta?.primarySource ??
      (effectiveEvents.some((e) => e.source === "B3")
        ? "B3"
        : effectiveEvents.length > 0
          ? "YAHOO"
          : null);

    // Keep asset in summaries if currently held, active, or ever received dividends
    if (
      position.quantity > EPSILON ||
      asset.isActive ||
      assetReceivedAllTimeGrossBRL > EPSILON ||
      assetUpcomingEvents.length > 0
    ) {
      assetSummaries.push({
        assetId: asset.id,
        ticker: asset.ticker,
        assetClass: asset.assetClass,
        sector: asset.sector,
        currency: asset.currency,
        isActive: asset.isActive,
        quantity: position.quantity,
        avgPriceNative: position.avgPrice,
        currentPriceNative,
        currentValueBRL: round2(currentValueBRL),
        investedCostBRL: round2(investedCostBRL),
        dpa12mGrossNative: round6(dpa12mGrossNative),
        dpa12mNetNative: round6(dpa12mNetNative),
        estimatedAnnualGrossBRL: round2(assetEstAnnualGrossBRL),
        estimatedAnnualNetBRL: round2(assetEstAnnualNetBRL),
        estimatedMonthlyGrossBRL: round2(assetEstAnnualGrossBRL / 12),
        estimatedMonthlyNetBRL: round2(assetEstAnnualNetBRL / 12),
        dy12mGrossPct: round2(dy12mGrossPct),
        dy12mNetPct: round2(dy12mNetPct),
        yoc12mGrossPct: round2(yoc12mGrossPct),
        yoc12mNetPct: round2(yoc12mNetPct),
        received12mGrossBRL: round2(assetReceived12mGrossBRL),
        received12mNetBRL: round2(assetReceived12mNetBRL),
        receivedAllTimeGrossBRL: round2(assetReceivedAllTimeGrossBRL),
        receivedAllTimeNetBRL: round2(assetReceivedAllTimeNetBRL),
        shareOfEstimatedNetPct: 0, // filled below
        shareOfEstimatedGrossPct: 0, // filled below
        cadence,
        primarySource,
        hasEstimatedPaymentDates,
        hasSplitAdjustedEvents,
        seasonalityMonths: Array.from(seasonalityMonthsSet).sort((a, b) => a - b),
        seasonalityMonthlyNetBRL,
        seasonalityMonthlyGrossBRL,
        recentEvents: [...assetUpcomingEvents, ...assetPaidEvents]
          .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
          .slice(0, 8),
      });
    }
  }

  // Finalize asset share percentages
  for (const summary of assetSummaries) {
    summary.shareOfEstimatedNetPct =
      estimatedAnnualNetBRL > EPSILON
        ? round2((summary.estimatedAnnualNetBRL / estimatedAnnualNetBRL) * 100)
        : 0;
    summary.shareOfEstimatedGrossPct =
      estimatedAnnualGrossBRL > EPSILON
        ? round2((summary.estimatedAnnualGrossBRL / estimatedAnnualGrossBRL) * 100)
        : 0;
  }

  // Sort assets by estimated annual net income descending, then received 12M
  assetSummaries.sort((a, b) => {
    if (b.estimatedAnnualNetBRL !== a.estimatedAnnualNetBRL) {
      return b.estimatedAnnualNetBRL - a.estimatedAnnualNetBRL;
    }
    if (b.received12mNetBRL !== a.received12mNetBRL) {
      return b.received12mNetBRL - a.received12mNetBRL;
    }
    return a.ticker.localeCompare(b.ticker);
  });

  // Build continuous monthly series (filling 0-dividend months between first event and current month)
  const monthlyKeysSorted = Array.from(monthlyMap.keys()).sort();
  const monthlySeries: DividendHistoryBucket[] = [];
  if (monthlyKeysSorted.length > 0) {
    const firstKey = monthlyKeysSorted[0];
    const lastKey =
      todayISO.slice(0, 7) > monthlyKeysSorted[monthlyKeysSorted.length - 1]
        ? todayISO.slice(0, 7)
        : monthlyKeysSorted[monthlyKeysSorted.length - 1];

    let [y, m] = firstKey.split("-").map(Number);
    const [endY, endM] = lastKey.split("-").map(Number);
    while (y < endY || (y === endY && m <= endM)) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      const existing = monthlyMap.get(key);
      if (existing) {
        monthlySeries.push({
          ...existing,
          grossBRL: round2(existing.grossBRL),
          netBRL: round2(existing.netBRL),
          byClassGross: {
            BR_STOCK: round2(existing.byClassGross.BR_STOCK),
            BR_FII: round2(existing.byClassGross.BR_FII),
            US_STOCK: round2(existing.byClassGross.US_STOCK),
            US_REIT: round2(existing.byClassGross.US_REIT),
          },
          byClassNet: {
            BR_STOCK: round2(existing.byClassNet.BR_STOCK),
            BR_FII: round2(existing.byClassNet.BR_FII),
            US_STOCK: round2(existing.byClassNet.US_STOCK),
            US_REIT: round2(existing.byClassNet.US_REIT),
          },
        });
      } else {
        const fmt = formatMonthLabel(key);
        monthlySeries.push({
          key,
          label: fmt.label,
          tooltipLabel: fmt.tooltipLabel,
          grossBRL: 0,
          netBRL: 0,
          byClassGross: createEmptyClassRecord(),
          byClassNet: createEmptyClassRecord(),
          eventCount: 0,
        });
      }
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  const yearlySeries: DividendHistoryBucket[] = Array.from(yearlyMap.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((bucket) => ({
      ...bucket,
      grossBRL: round2(bucket.grossBRL),
      netBRL: round2(bucket.netBRL),
      byClassGross: {
        BR_STOCK: round2(bucket.byClassGross.BR_STOCK),
        BR_FII: round2(bucket.byClassGross.BR_FII),
        US_STOCK: round2(bucket.byClassGross.US_STOCK),
        US_REIT: round2(bucket.byClassGross.US_REIT),
      },
      byClassNet: {
        BR_STOCK: round2(bucket.byClassNet.BR_STOCK),
        BR_FII: round2(bucket.byClassNet.BR_FII),
        US_STOCK: round2(bucket.byClassNet.US_STOCK),
        US_REIT: round2(bucket.byClassNet.US_REIT),
      },
    }));

  // Build class breakdown across the 4 RV classes
  const classBreakdown: DividendClassBreakdown[] = VARIABLE_INCOME_CLASSES.map(
    (cls) => {
      const items = assetSummaries.filter((a) => a.assetClass === cls);
      const val = items.reduce(
        (sum, a) => sum + (a.quantity > EPSILON ? a.currentValueBRL : 0),
        0
      );
      const cost = items.reduce(
        (sum, a) => sum + (a.quantity > EPSILON ? a.investedCostBRL : 0),
        0
      );
      const estAnnualNet = items.reduce(
        (sum, a) => sum + a.estimatedAnnualNetBRL,
        0
      );
      const estAnnualGross = items.reduce(
        (sum, a) => sum + a.estimatedAnnualGrossBRL,
        0
      );
      const rec12mNet = items.reduce((sum, a) => sum + a.received12mNetBRL, 0);
      const rec12mGross = items.reduce(
        (sum, a) => sum + a.received12mGrossBRL,
        0
      );
      const heldCount = items.filter((a) => a.quantity > EPSILON).length;

      return {
        assetClass: cls,
        label: ASSET_CLASS_LABELS[cls],
        currentValueBRL: round2(val),
        investedCostBRL: round2(cost),
        estimatedAnnualNetBRL: round2(estAnnualNet),
        estimatedAnnualGrossBRL: round2(estAnnualGross),
        estimatedMonthlyNetBRL: round2(estAnnualNet / 12),
        estimatedMonthlyGrossBRL: round2(estAnnualGross / 12),
        received12mNetBRL: round2(rec12mNet),
        received12mGrossBRL: round2(rec12mGross),
        shareOfEstimatedNetPct:
          estimatedAnnualNetBRL > EPSILON
            ? round2((estAnnualNet / estimatedAnnualNetBRL) * 100)
            : 0,
        shareOfEstimatedGrossPct:
          estimatedAnnualGrossBRL > EPSILON
            ? round2((estAnnualGross / estimatedAnnualGrossBRL) * 100)
            : 0,
        dy12mNetPct: val > EPSILON ? round2((estAnnualNet / val) * 100) : 0,
        dy12mGrossPct: val > EPSILON ? round2((estAnnualGross / val) * 100) : 0,
        yoc12mNetPct: cost > EPSILON ? round2((estAnnualNet / cost) * 100) : 0,
        yoc12mGrossPct:
          cost > EPSILON ? round2((estAnnualGross / cost) * 100) : 0,
        assetCount: heldCount,
      };
    }
  );

  // Next 12 calendar months seasonality projection (starting next month from todayISO)
  const seasonalityNext12Months: DividendSeasonalityMonth[] = [];
  const baseMonthISO = `${todayISO.slice(0, 7)}-01`;
  for (let offset = 1; offset <= 12; offset++) {
    const targetISO = addMonthsISO(baseMonthISO, offset);
    const monthKey = targetISO.slice(0, 7);
    const monthIndex = Number(targetISO.slice(5, 7)) - 1;
    const fmt = formatMonthLabel(monthKey);

    const byClassNet = createEmptyClassRecord();
    const byClassGross = createEmptyClassRecord();
    const contributors: Array<{
      ticker: string;
      assetClass: VariableIncomeClassKey;
      estimatedNetBRL: number;
      estimatedGrossBRL: number;
    }> = [];

    let totalNet = 0;
    let totalGross = 0;

    for (const a of assetSummaries) {
      if (a.quantity <= EPSILON) continue;
      const netVal = a.seasonalityMonthlyNetBRL[monthIndex] ?? 0;
      const grossVal = a.seasonalityMonthlyGrossBRL[monthIndex] ?? 0;
      if (netVal <= EPSILON && grossVal <= EPSILON) continue;

      totalNet += netVal;
      totalGross += grossVal;
      byClassNet[a.assetClass] += netVal;
      byClassGross[a.assetClass] += grossVal;
      contributors.push({
        ticker: a.ticker,
        assetClass: a.assetClass,
        estimatedNetBRL: round2(netVal),
        estimatedGrossBRL: round2(grossVal),
      });
    }

    contributors.sort((a, b) => b.estimatedNetBRL - a.estimatedNetBRL);

    seasonalityNext12Months.push({
      monthIndex,
      monthKey,
      label: fmt.label,
      shortMonth: fmt.shortMonth,
      estimatedNetBRL: round2(totalNet),
      estimatedGrossBRL: round2(totalGross),
      byClassNet: {
        BR_STOCK: round2(byClassNet.BR_STOCK),
        BR_FII: round2(byClassNet.BR_FII),
        US_STOCK: round2(byClassNet.US_STOCK),
        US_REIT: round2(byClassNet.US_REIT),
      },
      byClassGross: {
        BR_STOCK: round2(byClassGross.BR_STOCK),
        BR_FII: round2(byClassGross.BR_FII),
        US_STOCK: round2(byClassGross.US_STOCK),
        US_REIT: round2(byClassGross.US_REIT),
      },
      topContributors: contributors.slice(0, 24),
    });
  }

  allUpcomingEvents.sort((a, b) => {
    if (a.effectiveDate !== b.effectiveDate) {
      return a.effectiveDate.localeCompare(b.effectiveDate);
    }
    return b.netBRL - a.netBRL;
  });

  const recentPaidEvents = [...allPaidEvents]
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
    .slice(0, 40);

  const kpis: DividendKpis = {
    rvMarketValueBRL: round2(rvMarketValueBRL),
    rvCostBasisBRL: round2(rvCostBasisBRL),
    estimatedAnnualNetBRL: round2(estimatedAnnualNetBRL),
    estimatedAnnualGrossBRL: round2(estimatedAnnualGrossBRL),
    estimatedMonthlyNetBRL: round2(estimatedAnnualNetBRL / 12),
    estimatedMonthlyGrossBRL: round2(estimatedAnnualGrossBRL / 12),
    received12mNetBRL: round2(received12mNetBRL),
    received12mGrossBRL: round2(received12mGrossBRL),
    receivedYtdNetBRL: round2(receivedYtdNetBRL),
    receivedYtdGrossBRL: round2(receivedYtdGrossBRL),
    receivedAllTimeNetBRL: round2(receivedAllTimeNetBRL),
    receivedAllTimeGrossBRL: round2(receivedAllTimeGrossBRL),
    upcomingNetBRL: round2(upcomingNetBRL),
    upcomingGrossBRL: round2(upcomingGrossBRL),
    upcomingCount: allUpcomingEvents.length,
    dy12mNetPct:
      rvMarketValueBRL > EPSILON
        ? round2((estimatedAnnualNetBRL / rvMarketValueBRL) * 100)
        : 0,
    dy12mGrossPct:
      rvMarketValueBRL > EPSILON
        ? round2((estimatedAnnualGrossBRL / rvMarketValueBRL) * 100)
        : 0,
    yoc12mNetPct:
      rvCostBasisBRL > EPSILON
        ? round2((estimatedAnnualNetBRL / rvCostBasisBRL) * 100)
        : 0,
    yoc12mGrossPct:
      rvCostBasisBRL > EPSILON
        ? round2((estimatedAnnualGrossBRL / rvCostBasisBRL) * 100)
        : 0,
  };

  const rvMonthlyContributionAverages = computeRvMonthlyContributionAverages({
    rvAssetIds,
    assetCurrencyById,
    transactions,
    historicalUsdBrl,
    currentUsdBrl,
    todayISO,
  });

  return {
    asOfDate: todayISO,
    usdBrl: currentUsdBrl,
    usdBrlUpdatedAt: currentUsdBrlUpdatedAt,
    monthlyGoalBRL,
    ipcaAnnualPct,
    rvMonthlyContributionAverages,
    kpis,
    monthlySeries,
    yearlySeries,
    upcomingEvents: allUpcomingEvents,
    recentPaidEvents,
    assetSummaries,
    classBreakdown,
    seasonalityNext12Months,
    coverage: {
      totalRvAssets: rvAssets.length,
      syncedAssets,
      b3Count,
      yahooCount,
      fallbackBrCount,
      lastSyncedAt: latestSyncedAt,
    },
  };
}

/**
 * Filters monthly/yearly dividend history by range, granularity, active classes, and tax mode.
 */
export function aggregateDividendHistory(params: {
  monthlySeries: DividendHistoryBucket[];
  yearlySeries: DividendHistoryBucket[];
  asOfDate: string;
  range: DividendHistoryRange;
  granularity: DividendHistoryGranularity;
  selectedClasses: VariableIncomeClassKey[];
  taxMode: DividendTaxMode;
}): {
  series: AggregatedDividendChartPoint[];
  periodTotalBRL: number;
  periodAverageBRL: number;
} {
  const {
    monthlySeries,
    yearlySeries,
    asOfDate,
    range,
    granularity,
    selectedClasses,
    taxMode,
  } = params;

  const allowed = new Set(
    selectedClasses.length > 0 ? selectedClasses : VARIABLE_INCOME_CLASSES
  );
  const currentYear = Number(asOfDate.slice(0, 4));
  const currentMonth = Number(asOfDate.slice(5, 7));

  let filteredBuckets: DividendHistoryBucket[];
  if (granularity === "YEARLY") {
    let minYear = 0;
    if (range === "YTD" || range === "12M") minYear = currentYear;
    else if (range === "2A") minYear = currentYear - 1;
    else if (range === "5A") minYear = currentYear - 4;
    filteredBuckets = yearlySeries.filter((b) => Number(b.key) >= minYear);
  } else {
    let minMonthKey = "0000-00";
    if (range === "YTD") {
      minMonthKey = `${currentYear}-01`;
    } else if (range === "12M") {
      const start = new Date(Date.UTC(currentYear, currentMonth - 12, 1));
      minMonthKey = `${start.getUTCFullYear()}-${String(
        start.getUTCMonth() + 1
      ).padStart(2, "0")}`;
    } else if (range === "2A") {
      const start = new Date(Date.UTC(currentYear, currentMonth - 24, 1));
      minMonthKey = `${start.getUTCFullYear()}-${String(
        start.getUTCMonth() + 1
      ).padStart(2, "0")}`;
    } else if (range === "5A") {
      const start = new Date(Date.UTC(currentYear, currentMonth - 60, 1));
      minMonthKey = `${start.getUTCFullYear()}-${String(
        start.getUTCMonth() + 1
      ).padStart(2, "0")}`;
    }
    filteredBuckets = monthlySeries.filter((b) => b.key >= minMonthKey);
  }

  let periodTotalBRL = 0;
  const series: AggregatedDividendChartPoint[] = filteredBuckets.map((b) => {
    const source = taxMode === "NET" ? b.byClassNet : b.byClassGross;
    const brStock = allowed.has("BR_STOCK") ? source.BR_STOCK : 0;
    const brFii = allowed.has("BR_FII") ? source.BR_FII : 0;
    const usStock = allowed.has("US_STOCK") ? source.US_STOCK : 0;
    const usReit = allowed.has("US_REIT") ? source.US_REIT : 0;
    const total = round2(brStock + brFii + usStock + usReit);
    periodTotalBRL += total;

    return {
      key: b.key,
      label: b.label,
      tooltipLabel: b.tooltipLabel,
      totalBRL: total,
      BR_STOCK: round2(brStock),
      BR_FII: round2(brFii),
      US_STOCK: round2(usStock),
      US_REIT: round2(usReit),
      eventCount: b.eventCount,
    };
  });

  const periodAverageBRL =
    series.length > 0 ? round2(periodTotalBRL / series.length) : 0;

  return {
    series,
    periodTotalBRL: round2(periodTotalBRL),
    periodAverageBRL,
  };
}

/**
 * Extracts a compact summary for the configurable Home (/) Dividends widget.
 */
export function buildDividendHomeSummary(
  data: DividendDashboardData
): DividendHomeSummary {
  const currentMonthKey = data.asOfDate.slice(0, 7);
  const currentFmt = formatMonthLabel(currentMonthKey);
  const currentBucket = data.monthlySeries.find(
    (b) => b.key === currentMonthKey
  );

  // Previous calendar month
  const [y, m] = currentMonthKey.split("-").map(Number);
  const prevDate = new Date(Date.UTC(y, m - 2, 1));
  const prevMonthKey = `${prevDate.getUTCFullYear()}-${String(
    prevDate.getUTCMonth() + 1
  ).padStart(2, "0")}`;
  const prevBucket = data.monthlySeries.find((b) => b.key === prevMonthKey);

  const nextEv = data.upcomingEvents[0] ?? null;

  return {
    estimatedMonthlyNetBRL: data.kpis.estimatedMonthlyNetBRL,
    estimatedMonthlyGrossBRL: data.kpis.estimatedMonthlyGrossBRL,
    estimatedAnnualNetBRL: data.kpis.estimatedAnnualNetBRL,
    estimatedAnnualGrossBRL: data.kpis.estimatedAnnualGrossBRL,
    dy12mNetPct: data.kpis.dy12mNetPct,
    dy12mGrossPct: data.kpis.dy12mGrossPct,
    yoc12mNetPct: data.kpis.yoc12mNetPct,
    yoc12mGrossPct: data.kpis.yoc12mGrossPct,
    lastClosedMonthLabel: prevBucket?.label ?? formatMonthLabel(prevMonthKey).label,
    lastClosedMonthNetBRL: prevBucket?.netBRL ?? 0,
    lastClosedMonthGrossBRL: prevBucket?.grossBRL ?? 0,
    currentMonthLabel: currentFmt.label,
    currentMonthNetBRL: currentBucket?.netBRL ?? 0,
    currentMonthGrossBRL: currentBucket?.grossBRL ?? 0,
    monthlyGoalBRL: data.monthlyGoalBRL,
    upcomingCount: data.kpis.upcomingCount,
    upcomingNetBRL: data.kpis.upcomingNetBRL,
    upcomingGrossBRL: data.kpis.upcomingGrossBRL,
    nextPayment: nextEv
      ? {
          ticker: nextEv.ticker,
          assetClass: nextEv.assetClass,
          paymentDate: nextEv.effectiveDate,
          isEstimatedPaymentDate: nextEv.isEstimatedPaymentDate,
          status: nextEv.status,
          netBRL: nextEv.netBRL,
          grossBRL: nextEv.grossBRL,
        }
      : null,
  };
}

/**
 * Extracts compact per-asset DY 12M / YoC / estimated income map for /carteira expanded rows.
 */
export function buildAssetDividendMetricsMap(
  data: DividendDashboardData
): Record<string, AssetDividendMetrics> {
  const map: Record<string, AssetDividendMetrics> = {};
  for (const a of data.assetSummaries) {
    map[a.assetId] = {
      assetId: a.assetId,
      dy12mNetPct: a.dy12mNetPct,
      dy12mGrossPct: a.dy12mGrossPct,
      yoc12mNetPct: a.yoc12mNetPct,
      yoc12mGrossPct: a.yoc12mGrossPct,
      estimatedAnnualNetBRL: a.estimatedAnnualNetBRL,
      estimatedMonthlyNetBRL: a.estimatedMonthlyNetBRL,
      dpa12mNetNative: a.dpa12mNetNative,
      cadence: a.cadence,
      hasData: a.dpa12mGrossNative > 0 || a.receivedAllTimeGrossBRL > 0,
    };
  }
  return map;
}
