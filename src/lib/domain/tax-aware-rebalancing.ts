import { getRegressiveIrRate } from "./fixed-income";
import { US_MIN_INVEST_USD, computeContributionPlan } from "./rebalancing";
import {
  BAND_BREACH_EPSILON_PP,
  evaluateToleranceBand,
  normalizeToleranceBandConfig,
} from "./tolerance-bands";
import {
  ASSET_CLASS_LABELS,
  INVESTMENT_CLASSES,
  type AssetInput,
  type AssetSummary,
  type ContributionSectorImpact,
  type ContributionSectorWarning,
  type ContributionSuggestion,
  type CurrencyCode,
  type InvestmentClassKey,
  type PortfolioSummary,
  type RebalanceStrategy,
  type ToleranceBandConfig,
  type ToleranceBandStatus,
  type TransactionInput,
} from "./types";

export const BR_STOCK_MONTHLY_EXEMPTION_BRL = 20_000;
export const BR_STOCK_TAX_RATE = 0.15;
export const BR_FII_TAX_RATE = 0.2;
export const US_FOREIGN_TAX_RATE = 0.15;

const EPSILON = 1e-8;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFractionalAssetClass(assetClass: InvestmentClassKey): boolean {
  return (
    assetClass === "US_STOCK" ||
    assetClass === "US_REIT" ||
    assetClass === "FIXED_INCOME"
  );
}

function formatSaoPauloISODate(input: Date | string): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}/.test(input)) {
    return input.slice(0, 10);
  }
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function toIsoDate(input: Date | string): string {
  if (typeof input === "string") {
    return input.slice(0, 10);
  }
  return input.toISOString().slice(0, 10);
}

function diffDaysISO(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = toISO.slice(0, 10).split("-").map(Number);
  const fromMs = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const toMs = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.max(0, Math.floor((toMs - fromMs) / MS_PER_DAY));
}

export interface PortfolioTaxContext {
  referenceDateISO: string; // "YYYY-MM-DD" in America/Sao_Paulo
  referenceMonthISO: string; // "YYYY-MM"
  brStockMonthlySoldBRL: number;
  brStockExemptionLimitBRL: number;
  brStockExemptionRemainingBRL: number;
  fixedIncomeFirstBuyDateByAssetId: Record<string, string | null>;
}

export function createDefaultPortfolioTaxContext(
  asOfDate?: Date | string
): PortfolioTaxContext {
  const referenceDateISO = formatSaoPauloISODate(asOfDate ?? new Date());
  return {
    referenceDateISO,
    referenceMonthISO: referenceDateISO.slice(0, 7),
    brStockMonthlySoldBRL: 0,
    brStockExemptionLimitBRL: BR_STOCK_MONTHLY_EXEMPTION_BRL,
    brStockExemptionRemainingBRL: BR_STOCK_MONTHLY_EXEMPTION_BRL,
    fixedIncomeFirstBuyDateByAssetId: {},
  };
}

export function normalizePortfolioTaxContext(
  input?: Partial<PortfolioTaxContext> | null,
  asOfDate?: Date | string
): PortfolioTaxContext {
  const fallback = createDefaultPortfolioTaxContext(asOfDate);
  if (!input || typeof input !== "object") {
    return fallback;
  }

  const referenceDateISO =
    typeof input.referenceDateISO === "string" &&
    /^\d{4}-\d{2}-\d{2}/.test(input.referenceDateISO)
      ? input.referenceDateISO.slice(0, 10)
      : fallback.referenceDateISO;
  const referenceMonthISO =
    typeof input.referenceMonthISO === "string" &&
    /^\d{4}-\d{2}/.test(input.referenceMonthISO)
      ? input.referenceMonthISO.slice(0, 7)
      : referenceDateISO.slice(0, 7);
  const brStockExemptionLimitBRL =
    typeof input.brStockExemptionLimitBRL === "number" &&
    Number.isFinite(input.brStockExemptionLimitBRL) &&
    input.brStockExemptionLimitBRL >= 0
      ? round2(input.brStockExemptionLimitBRL)
      : BR_STOCK_MONTHLY_EXEMPTION_BRL;
  const brStockMonthlySoldBRL =
    typeof input.brStockMonthlySoldBRL === "number" &&
    Number.isFinite(input.brStockMonthlySoldBRL) &&
    input.brStockMonthlySoldBRL >= 0
      ? round2(input.brStockMonthlySoldBRL)
      : 0;
  const brStockExemptionRemainingBRL =
    typeof input.brStockExemptionRemainingBRL === "number" &&
    Number.isFinite(input.brStockExemptionRemainingBRL) &&
    input.brStockExemptionRemainingBRL >= 0
      ? round2(input.brStockExemptionRemainingBRL)
      : round2(Math.max(0, brStockExemptionLimitBRL - brStockMonthlySoldBRL));

  return {
    referenceDateISO,
    referenceMonthISO,
    brStockMonthlySoldBRL,
    brStockExemptionLimitBRL,
    brStockExemptionRemainingBRL,
    fixedIncomeFirstBuyDateByAssetId:
      input.fixedIncomeFirstBuyDateByAssetId &&
      typeof input.fixedIncomeFirstBuyDateByAssetId === "object"
        ? input.fixedIncomeFirstBuyDateByAssetId
        : {},
  };
}

/**
 * Computes per-user tax context from already-loaded assets and transactions
 * (zero additional database queries required).
 */
export function buildPortfolioTaxContext(params: {
  assets: Pick<AssetInput, "id" | "assetClass">[];
  transactions: Pick<
    TransactionInput,
    "assetId" | "date" | "type" | "totalAmount"
  >[];
  asOfDate?: Date | string;
}): PortfolioTaxContext {
  const referenceDateISO = formatSaoPauloISODate(params.asOfDate ?? new Date());
  const referenceMonthISO = referenceDateISO.slice(0, 7);

  const assetClassById = new Map(
    params.assets.map((a) => [a.id, a.assetClass])
  );

  let brStockMonthlySoldBRL = 0;
  const fixedIncomeFirstBuyDateByAssetId: Record<string, string | null> = {};

  for (const a of params.assets) {
    if (a.assetClass === "FIXED_INCOME") {
      fixedIncomeFirstBuyDateByAssetId[a.id] = null;
    }
  }

  for (const tx of params.transactions) {
    const cls = assetClassById.get(tx.assetId);
    if (!cls) continue;

    const txDateISO = toIsoDate(tx.date);

    if (
      tx.type === "SELL" &&
      cls === "BR_STOCK" &&
      txDateISO.slice(0, 7) === referenceMonthISO
    ) {
      brStockMonthlySoldBRL += Math.abs(tx.totalAmount);
    }

    if (tx.type === "BUY" && cls === "FIXED_INCOME") {
      const prev = fixedIncomeFirstBuyDateByAssetId[tx.assetId];
      if (!prev || txDateISO < prev) {
        fixedIncomeFirstBuyDateByAssetId[tx.assetId] = txDateISO;
      }
    }
  }

  const roundedSold = round2(brStockMonthlySoldBRL);
  return {
    referenceDateISO,
    referenceMonthISO,
    brStockMonthlySoldBRL: roundedSold,
    brStockExemptionLimitBRL: BR_STOCK_MONTHLY_EXEMPTION_BRL,
    brStockExemptionRemainingBRL: round2(
      Math.max(0, BR_STOCK_MONTHLY_EXEMPTION_BRL - roundedSold)
    ),
    fixedIncomeFirstBuyDateByAssetId,
  };
}

export type TaxAwareTargetMode = "BAND_EDGE" | "EXACT_TARGET";

export type TaxReasonCode =
  | "LOSS_HARVEST"
  | "BREAK_EVEN"
  | "EXEMPT_BR_STOCK_20K"
  | "TAX_EXEMPT_FI"
  | "TAXABLE_BR_STOCK"
  | "TAXABLE_BR_FII"
  | "TAXABLE_US"
  | "TAXABLE_FI_REGRESSIVE";

export type TaxAwareWarningCode =
  | "BR_20K_CAPPED"
  | "BR_20K_BREACHED"
  | "ZERO_TAX_LIMIT_REACHED"
  | "FIXED_INCOME_EXCLUDED"
  | "ETF_BDR_DISCLAIMER";

export interface TaxAwareWarning {
  code: TaxAwareWarningCode;
  severity: "info" | "warning";
  message: string;
}

export interface TaxAwareSellSuggestion {
  assetId: string;
  ticker: string;
  assetClass: InvestmentClassKey;
  sector: string;
  currency: CurrencyCode;
  sellQty: number;
  unitPriceBRL: number;
  unitPriceNative: number;
  grossSellBRL: number;
  grossSellUSD: number;
  estimatedGainBRL: number;
  estimatedTaxBRL: number;
  effectiveTaxRatePct: number;
  taxLossHarvestedBRL: number;
  taxReason: TaxReasonCode;
  isFractional: boolean;
  isExitPlanned: boolean;
  hasFutureMaturity: boolean;
}

export interface TaxAwareClassImpact {
  assetClass: InvestmentClassKey;
  label: string;
  targetPct: number;
  actualPctBefore: number;
  actualPctAfter: number;
  diffBeforePp: number;
  diffAfterPp: number;
  soldBRL: number;
  boughtBRL: number;
  lowerBandPct: number;
  upperBandPct: number;
  bandStatusBefore: ToleranceBandStatus;
  bandStatusAfter: ToleranceBandStatus;
}

export interface TaxAwareRebalanceParams {
  summary: PortfolioSummary;
  taxContext?: Partial<PortfolioTaxContext> | null;
  bandConfig?: Partial<ToleranceBandConfig>;
  newCashBRL: number;
  targetMode?: TaxAwareTargetMode;
  zeroTaxOnly?: boolean;
  respectBr20kExemption?: boolean;
  includeExitPlannedSells?: boolean;
  includeFixedIncomeSells?: boolean;
  reserveTaxFromProceeds?: boolean;
  respectSectorGoals?: boolean;
  maxSellAssets?: number;
  maxBuyAssets?: number;
  buyStrategy?: RebalanceStrategy;
  ignoredSellClasses?: InvestmentClassKey[];
  ignoredSellTickers?: string[];
  ignoredBuyClasses?: InvestmentClassKey[];
  ignoredBuyTickers?: string[];
}

export interface TaxAwareRebalanceResult {
  newCashBRL: number;
  targetMode: TaxAwareTargetMode;
  zeroTaxOnly: boolean;
  respectBr20kExemption: boolean;
  includeExitPlannedSells: boolean;
  includeFixedIncomeSells: boolean;
  reserveTaxFromProceeds: boolean;
  respectSectorGoals: boolean;
  usdBrl: number;
  totalGrossSellBRL: number;
  totalEstimatedTaxBRL: number;
  totalTaxLossHarvestedBRL: number;
  effectiveTaxRatePct: number;
  totalNetProceedsBRL: number;
  buyBudgetBRL: number;
  totalBoughtBRL: number;
  remainingCashBRL: number;
  unmetSellBRL: number;
  brStockMonthlySoldBeforeBRL: number;
  brStockPlannedSellBRL: number;
  brStockExemptionRemainingAfterBRL: number;
  brStockExemptionBreached: boolean;
  sellSuggestions: TaxAwareSellSuggestion[];
  buySuggestions: ContributionSuggestion[];
  classImpacts: TaxAwareClassImpact[];
  sectorImpacts: ContributionSectorImpact[];
  sectorWarnings: ContributionSectorWarning[];
  thesisBlockedTickers: string[];
  totalDriftBeforePp: number;
  totalDriftAfterPp: number;
  warnings: TaxAwareWarning[];
}

interface SellCandidate {
  asset: AssetSummary & { assetClass: InvestmentClassKey };
  gainRatio: number;
  statutoryRate: number;
  taxDragIfTaxable: number;
  isNaturallyTaxFree: boolean;
  isExitOrInactive: boolean;
  isExitPlanned: boolean;
  hasFutureMaturity: boolean;
  minSellBRL: number;
  passACapBRL: number;
  overweightRatio: number;
  isFractional: boolean;
}

function discretizeSellAmount(
  candidate: SellCandidate,
  desiredBRL: number,
  alreadyAllocatedBRL: number
): { addQty: number; addBRL: number } {
  const { asset, isFractional, minSellBRL } = candidate;
  const remainingAssetBRL = Math.max(
    0,
    round2(asset.currentValueBRL - alreadyAllocatedBRL)
  );
  const cappedDesired = Math.min(desiredBRL, remainingAssetBRL);
  if (cappedDesired <= EPSILON || asset.currentPriceBRL <= EPSILON) {
    return { addQty: 0, addBRL: 0 };
  }

  if (!isFractional) {
    const alreadyQty = Math.round(alreadyAllocatedBRL / asset.currentPriceBRL);
    const maxRemQty = Math.max(0, Math.floor(asset.quantity) - alreadyQty);
    const qty = Math.min(
      maxRemQty,
      Math.floor((cappedDesired + EPSILON) / asset.currentPriceBRL)
    );
    if (qty <= 0) return { addQty: 0, addBRL: 0 };
    return { addQty: qty, addBRL: round2(qty * asset.currentPriceBRL) };
  }

  const totalIfApplied = round2(alreadyAllocatedBRL + cappedDesired);
  const isFullLiquidation =
    Math.abs(asset.currentValueBRL - totalIfApplied) <= 0.02;

  if (!isFullLiquidation && totalIfApplied < minSellBRL - EPSILON) {
    return { addQty: 0, addBRL: 0 };
  }

  const addBRL = isFullLiquidation ? remainingAssetBRL : round2(cappedDesired);
  if (addBRL <= 0.005) return { addQty: 0, addBRL: 0 };
  const addQty = Number((addBRL / asset.currentPriceBRL).toFixed(6));
  return { addQty, addBRL };
}

function buildPostSellVirtualSummary(
  summary: PortfolioSummary,
  sellByAssetId: Map<string, { qty: number; grossBRL: number }>
): PortfolioSummary {
  if (sellByAssetId.size === 0) {
    return summary;
  }

  const updatedAssets: AssetSummary[] = summary.assets.map((asset) => {
    const sell = sellByAssetId.get(asset.id);
    if (!sell || sell.grossBRL <= EPSILON) return asset;

    const nextQty = Math.max(0, Number((asset.quantity - sell.qty).toFixed(8)));
    const nextValueBRL =
      nextQty <= EPSILON
        ? 0
        : Math.max(0, round2(asset.currentValueBRL - sell.grossBRL));
    const soldFraction =
      asset.currentValueBRL > EPSILON
        ? Math.min(1, sell.grossBRL / asset.currentValueBRL)
        : 1;
    const nextCostBRL = Math.max(
      0,
      round2(asset.investedCostBRL * (1 - soldFraction))
    );
    const nextCostNative = Math.max(
      0,
      round2(asset.investedCostNative * (1 - soldFraction))
    );
    const nextPlBRL = round2(nextValueBRL - nextCostBRL);
    const nextPlPct = nextCostBRL > EPSILON ? (nextPlBRL / nextCostBRL) * 100 : 0;

    return {
      ...asset,
      quantity: nextQty,
      currentValueBRL: nextValueBRL,
      investedCostBRL: nextCostBRL,
      investedCostNative: nextCostNative,
      profitLossBRL: nextPlBRL,
      profitLossPct: nextPlPct,
    };
  });

  const nextTotalInvestedBRL = updatedAssets
    .filter((a) => a.assetClass !== "EMERGENCY_RESERVE")
    .reduce((sum, a) => sum + a.currentValueBRL, 0);
  const nextTotalCostBRL = updatedAssets
    .filter((a) => a.assetClass !== "EMERGENCY_RESERVE")
    .reduce((sum, a) => sum + a.investedCostBRL, 0);
  const nextTotalPlBRL = nextTotalInvestedBRL - nextTotalCostBRL;
  const nextTotalPlPct =
    nextTotalCostBRL > EPSILON ? (nextTotalPlBRL / nextTotalCostBRL) * 100 : 0;

  const finalAssets = updatedAssets.map((a) => {
    if (a.assetClass === "EMERGENCY_RESERVE") return a;
    const actualPct =
      nextTotalInvestedBRL > EPSILON
        ? (a.currentValueBRL / nextTotalInvestedBRL) * 100
        : 0;
    const targetVal = (a.globalTargetPct / 100) * nextTotalInvestedBRL;
    return {
      ...a,
      actualPct,
      diffPct: actualPct - a.globalTargetPct,
      balanceNeededBRL: targetVal - a.currentValueBRL,
    };
  });

  const nextClasses = summary.classes.map((cls) => {
    const classAssets = finalAssets.filter((a) => a.assetClass === cls.assetClass);
    const currentValueBRL = classAssets.reduce(
      (sum, a) => sum + a.currentValueBRL,
      0
    );
    const investedCostBRL = classAssets.reduce(
      (sum, a) => sum + a.investedCostBRL,
      0
    );
    const actualPct =
      nextTotalInvestedBRL > EPSILON
        ? (currentValueBRL / nextTotalInvestedBRL) * 100
        : 0;
    const band = evaluateToleranceBand({
      targetPct: cls.targetPct,
      actualPct,
      currentValueBRL,
      totalValueBRL: nextTotalInvestedBRL,
      config: summary.bandConfig,
    });
    return {
      ...cls,
      currentValueBRL,
      investedCostBRL,
      actualPct,
      diffPct: actualPct - cls.targetPct,
      balanceNeededBRL:
        (cls.targetPct / 100) * nextTotalInvestedBRL - currentValueBRL,
      tolerancePp: band.tolerancePp,
      lowerBandPct: band.lowerPct,
      upperBandPct: band.upperPct,
      bandStatus: band.status,
      bandBreachPp: band.breachPp,
    };
  });

  const classTotalMap = new Map(
    nextClasses.map((c) => [c.assetClass, c.currentValueBRL])
  );
  const nextSectors = summary.sectors.map((sec) => {
    const sectorValue = finalAssets
      .filter((a) => a.assetClass === sec.assetClass && a.sector === sec.sector)
      .reduce((sum, a) => sum + a.currentValueBRL, 0);
    const clsTotal =
      sec.assetClass !== "EMERGENCY_RESERVE"
        ? (classTotalMap.get(sec.assetClass) ?? 0)
        : 0;
    return {
      ...sec,
      currentValueBRL: sectorValue,
      actualPctInClass: clsTotal > EPSILON ? (sectorValue / clsTotal) * 100 : 0,
    };
  });

  return {
    ...summary,
    totalInvestedValueBRL: nextTotalInvestedBRL,
    totalCostBasisBRL: nextTotalCostBRL,
    totalProfitLossBRL: nextTotalPlBRL,
    totalProfitLossPct: nextTotalPlPct,
    grandTotalBRL: nextTotalInvestedBRL + summary.emergencyReserveBRL,
    classes: nextClasses,
    assets: finalAssets,
    sectors: nextSectors,
  };
}

/**
 * Plans tax-aware partial sells on over-allocated classes (and optional EXIT_PLANNED
 * holdings) ordered by lowest Brazilian/US tax drag, then feeds net proceeds +
 * new cash directly into the sector-aware Hierarchical Water-Filling buy planner.
 */
export function computeTaxAwareRebalancePlan(
  params: TaxAwareRebalanceParams
): TaxAwareRebalanceResult {
  const {
    summary,
    taxContext: rawTaxContext,
    newCashBRL,
    targetMode = "BAND_EDGE",
    zeroTaxOnly = false,
    respectBr20kExemption = true,
    includeExitPlannedSells = true,
    includeFixedIncomeSells = false,
    reserveTaxFromProceeds = true,
    respectSectorGoals = true,
    maxSellAssets = 5,
    maxBuyAssets = 3,
    buyStrategy = "RELATIVE",
    ignoredSellClasses = [],
    ignoredSellTickers = [],
    ignoredBuyClasses = [],
    ignoredBuyTickers = [],
  } = params;

  const taxContext = normalizePortfolioTaxContext(rawTaxContext);
  const bandConfig = normalizeToleranceBandConfig(
    params.bandConfig ?? summary.bandConfig
  );
  const safeNewCash = Math.max(0, round2(newCashBRL));
  const safeMaxSell = Math.max(1, Math.min(20, Math.floor(maxSellAssets)));
  const safeMaxBuy = Math.max(1, Math.min(20, Math.floor(maxBuyAssets)));

  const ignoredSellClassSet = new Set<string>(ignoredSellClasses);
  if (!includeFixedIncomeSells) {
    ignoredSellClassSet.add("FIXED_INCOME");
  }
  const ignoredSellTickerSet = new Set(
    ignoredSellTickers.map((t) => t.trim().toUpperCase())
  );

  const projectedTotalBRL = summary.totalInvestedValueBRL + safeNewCash;
  const warnings: TaxAwareWarning[] = [];
  const warningCodes = new Set<TaxAwareWarningCode>();
  const pushWarning = (w: TaxAwareWarning) => {
    if (warningCodes.has(w.code)) return;
    warningCodes.add(w.code);
    warnings.push(w);
  };

  // 1. Identify over-allocated classes after dilution from new cash
  const overAllocatedClassNeeds = new Map<InvestmentClassKey, number>();

  for (const cls of summary.classes) {
    if (cls.currentValueBRL <= EPSILON) continue;
    const dilutedPct =
      projectedTotalBRL > EPSILON
        ? (cls.currentValueBRL / projectedTotalBRL) * 100
        : 0;
    const band = evaluateToleranceBand({
      targetPct: cls.targetPct,
      actualPct: dilutedPct,
      currentValueBRL: cls.currentValueBRL,
      totalValueBRL: projectedTotalBRL,
      config: bandConfig,
    });

    let needed = 0;
    if (targetMode === "BAND_EDGE") {
      if (band.status === "OVER_BAND") {
        needed = Math.max(
          0,
          cls.currentValueBRL - (band.upperPct / 100) * projectedTotalBRL
        );
      }
    } else if (dilutedPct > cls.targetPct + BAND_BREACH_EPSILON_PP) {
      needed = Math.max(
        0,
        cls.currentValueBRL - (cls.targetPct / 100) * projectedTotalBRL
      );
    }

    if (needed > 0.01) {
      if (cls.assetClass === "FIXED_INCOME" && !includeFixedIncomeSells) {
        pushWarning({
          code: "FIXED_INCOME_EXCLUDED",
          severity: "info",
          message:
            "Renda Fixa está acima do alvo, mas foi excluída das vendas por padrão (liquidez/carência). Ative em Opções se desejar incluir.",
        });
      } else if (!ignoredSellClassSet.has(cls.assetClass)) {
        overAllocatedClassNeeds.set(cls.assetClass, round2(needed));
      }
    }
  }

  // 2. Build tax metadata for all sellable positions
  const candidates: SellCandidate[] = summary.assets
    .filter((a): a is AssetSummary & { assetClass: InvestmentClassKey } => {
      if (a.assetClass === "EMERGENCY_RESERVE") return false;
      if (a.quantity <= EPSILON || a.currentValueBRL <= EPSILON) return false;
      if (a.currentPriceBRL <= EPSILON) return false;
      if (ignoredSellClassSet.has(a.assetClass)) return false;
      if (ignoredSellTickerSet.has(a.ticker.toUpperCase())) return false;
      return true;
    })
    .map((asset) => {
      const gainRatio =
        asset.currentValueBRL > EPSILON
          ? (asset.currentValueBRL - asset.investedCostBRL) /
            asset.currentValueBRL
          : 0;
      const isFractional = isFractionalAssetClass(asset.assetClass);
      let statutoryRate = 0.15;
      if (asset.assetClass === "BR_STOCK") {
        statutoryRate = BR_STOCK_TAX_RATE;
      } else if (asset.assetClass === "BR_FII") {
        statutoryRate = BR_FII_TAX_RATE;
      } else if (
        asset.assetClass === "US_STOCK" ||
        asset.assetClass === "US_REIT"
      ) {
        statutoryRate = US_FOREIGN_TAX_RATE;
      } else if (asset.assetClass === "FIXED_INCOME") {
        const firstBuy =
          taxContext.fixedIncomeFirstBuyDateByAssetId[asset.id] ?? null;
        const holdingDays = firstBuy
          ? diffDaysISO(firstBuy, taxContext.referenceDateISO)
          : 721;
        statutoryRate = getRegressiveIrRate(holdingDays, asset.taxExempt);
      }

      const taxDragIfTaxable = Math.max(0, gainRatio) * statutoryRate;
      const isNaturallyTaxFree =
        gainRatio <= EPSILON ||
        (asset.assetClass === "FIXED_INCOME" && asset.taxExempt);
      const isExitPlanned = asset.thesisStatus === "EXIT_PLANNED";
      const isExitOrInactive =
        isExitPlanned || !asset.isActive || asset.globalTargetPct <= EPSILON;
      const hasFutureMaturity = Boolean(
        asset.assetClass === "FIXED_INCOME" &&
          asset.maturityDate &&
          asset.maturityDate > taxContext.referenceDateISO
      );

      const minSellBRL =
        asset.assetClass === "US_STOCK" || asset.assetClass === "US_REIT"
          ? Math.min(asset.currentValueBRL, US_MIN_INVEST_USD * summary.usdBrl)
          : asset.assetClass === "FIXED_INCOME"
            ? Math.min(asset.currentValueBRL, 1)
            : asset.currentPriceBRL;

      const assetTargetBRL =
        (asset.globalTargetPct / 100) * projectedTotalBRL;
      const passACapBRL = isExitOrInactive
        ? asset.currentValueBRL
        : Math.max(0, asset.currentValueBRL - assetTargetBRL);
      const overweightRatio = isExitOrInactive
        ? Number.POSITIVE_INFINITY
        : assetTargetBRL > EPSILON
          ? asset.currentValueBRL / assetTargetBRL
          : Number.POSITIVE_INFINITY;

      return {
        asset,
        gainRatio,
        statutoryRate,
        taxDragIfTaxable,
        isNaturallyTaxFree,
        isExitOrInactive,
        isExitPlanned,
        hasFutureMaturity,
        minSellBRL,
        passACapBRL,
        overweightRatio,
        isFractional,
      };
    });

  // 3. Plan sells respecting priority, BR_STOCK R$ 20k cap, zeroTaxOnly, and maxSellAssets
  const plannedSellMap = new Map<
    string,
    { candidate: SellCandidate; qty: number; grossBRL: number }
  >();
  let plannedBrStockGrossBRL = 0;
  let hasPlannedBrStockGain = false;
  let unmetSellBRL = 0;

  const remainingClassNeeds = new Map(overAllocatedClassNeeds);
  const overAllocatedSoldClasses = new Set<InvestmentClassKey>();

  const computeAllowedGrossForCandidate = (
    c: SellCandidate,
    desiredBRL: number
  ): { allowedBRL: number; cappedByBr20k: boolean; blockedByZeroTax: boolean } => {
    const isPositiveGain = c.gainRatio > EPSILON;

    if (c.asset.assetClass === "BR_STOCK") {
      const rem20k = Math.max(
        0,
        round2(taxContext.brStockExemptionRemainingBRL - plannedBrStockGrossBRL)
      );

      if (isPositiveGain) {
        if (respectBr20kExemption || zeroTaxOnly) {
          if (rem20k <= EPSILON) {
            return {
              allowedBRL: 0,
              cappedByBr20k: true,
              blockedByZeroTax: zeroTaxOnly,
            };
          }
          return {
            allowedBRL: Math.min(desiredBRL, rem20k),
            cappedByBr20k: desiredBRL > rem20k + 0.01,
            blockedByZeroTax: false,
          };
        }
        return {
          allowedBRL: desiredBRL,
          cappedByBr20k: false,
          blockedByZeroTax: false,
        };
      }

      // Loss or break-even BR_STOCK: avoid retroactively breaching R$ 20k cliff when prior/planned gains exist
      if (
        respectBr20kExemption &&
        (taxContext.brStockMonthlySoldBRL > EPSILON || hasPlannedBrStockGain)
      ) {
        return {
          allowedBRL: Math.min(desiredBRL, rem20k),
          cappedByBr20k: desiredBRL > rem20k + 0.01,
          blockedByZeroTax: false,
        };
      }
      return {
        allowedBRL: desiredBRL,
        cappedByBr20k: false,
        blockedByZeroTax: false,
      };
    }

    // Non-BR_STOCK classes
    if (zeroTaxOnly && !c.isNaturallyTaxFree) {
      return {
        allowedBRL: 0,
        cappedByBr20k: false,
        blockedByZeroTax: true,
      };
    }

    return {
      allowedBRL: desiredBRL,
      cappedByBr20k: false,
      blockedByZeroTax: false,
    };
  };

  const applyCandidateSell = (
    c: SellCandidate,
    desiredBRL: number
  ): { soldBRL: number; cappedByBr20k: boolean; blockedByZeroTax: boolean } => {
    const existing = plannedSellMap.get(c.asset.id);
    if (!existing && plannedSellMap.size >= safeMaxSell) {
      return { soldBRL: 0, cappedByBr20k: false, blockedByZeroTax: false };
    }

    const alreadyBRL = existing?.grossBRL ?? 0;
    const { allowedBRL, cappedByBr20k, blockedByZeroTax } =
      computeAllowedGrossForCandidate(c, desiredBRL);
    if (allowedBRL <= EPSILON) {
      return { soldBRL: 0, cappedByBr20k, blockedByZeroTax };
    }

    const { addQty, addBRL } = discretizeSellAmount(c, allowedBRL, alreadyBRL);
    if (addQty <= 0 || addBRL <= EPSILON) {
      return { soldBRL: 0, cappedByBr20k, blockedByZeroTax };
    }

    plannedSellMap.set(c.asset.id, {
      candidate: c,
      qty: Number(((existing?.qty ?? 0) + addQty).toFixed(6)),
      grossBRL: round2(alreadyBRL + addBRL),
    });

    if (c.asset.assetClass === "BR_STOCK") {
      plannedBrStockGrossBRL = round2(plannedBrStockGrossBRL + addBRL);
      if (c.gainRatio > EPSILON) {
        hasPlannedBrStockGain = true;
      }
    }

    return { soldBRL: addBRL, cappedByBr20k, blockedByZeroTax };
  };

  // Phase 3A: Prioritize EXIT_PLANNED holdings (100% of position)
  if (includeExitPlannedSells) {
    const exitCandidates = candidates
      .filter((c) => c.isExitPlanned)
      .sort((a, b) => {
        const aBrExempt =
          a.asset.assetClass === "BR_STOCK" &&
          taxContext.brStockExemptionRemainingBRL - plannedBrStockGrossBRL >
            a.minSellBRL;
        const bBrExempt =
          b.asset.assetClass === "BR_STOCK" &&
          taxContext.brStockExemptionRemainingBRL - plannedBrStockGrossBRL >
            b.minSellBRL;
        const aFree = a.isNaturallyTaxFree || aBrExempt ? 0 : 1;
        const bFree = b.isNaturallyTaxFree || bBrExempt ? 0 : 1;
        if (aFree !== bFree) return aFree - bFree;
        if (Math.abs(a.taxDragIfTaxable - b.taxDragIfTaxable) > EPSILON) {
          return a.taxDragIfTaxable - b.taxDragIfTaxable;
        }
        return b.asset.currentValueBRL - a.asset.currentValueBRL;
      });

    for (const c of exitCandidates) {
      const { soldBRL, cappedByBr20k, blockedByZeroTax } = applyCandidateSell(
        c,
        c.asset.currentValueBRL
      );
      if (cappedByBr20k) {
        pushWarning({
          code: "BR_20K_CAPPED",
          severity: "info",
          message:
            "Vendas de Ações BR foram limitadas ao saldo mensal isento de R$ 20.000.",
        });
      }
      if (blockedByZeroTax) {
        pushWarning({
          code: "ZERO_TAX_LIMIT_REACHED",
          severity: "info",
          message:
            "Parte do excedente não foi vendida porque o modo 'Apenas vendas sem IR' está ativo.",
        });
      }
      if (soldBRL > EPSILON) {
        const prevNeed = remainingClassNeeds.get(c.asset.assetClass) ?? 0;
        if (prevNeed > EPSILON) {
          overAllocatedSoldClasses.add(c.asset.assetClass);
          remainingClassNeeds.set(
            c.asset.assetClass,
            round2(Math.max(0, prevNeed - soldBRL))
          );
        }
      }
      const remExit = round2(c.asset.currentValueBRL - soldBRL);
      if (remExit > c.minSellBRL + 0.01) {
        unmetSellBRL = round2(unmetSellBRL + remExit);
      }
    }
  }

  // Phase 3B: Satisfy remaining over-allocated class needs (Pass A: overweight caps, Pass B: fallback)
  const orderedOverClasses = Array.from(remainingClassNeeds.entries())
    .filter(([, need]) => need > 0.01)
    .sort((a, b) => b[1] - a[1]);

  const sortClassCandidates = (
    cls: InvestmentClassKey,
    list: SellCandidate[]
  ): SellCandidate[] => {
    const brHasHeadroom =
      cls === "BR_STOCK" &&
      taxContext.brStockExemptionRemainingBRL - plannedBrStockGrossBRL > 1;

    return [...list].sort((a, b) => {
      if (a.isExitOrInactive !== b.isExitOrInactive) {
        return a.isExitOrInactive ? -1 : 1;
      }

      if (cls === "BR_STOCK" && brHasHeadroom) {
        // Inside R$ 20k exemption headroom: prefer positive-gain overweight stocks (tax-free step-up)
        const aGainPos = a.gainRatio > EPSILON ? 0 : 1;
        const bGainPos = b.gainRatio > EPSILON ? 0 : 1;
        if (aGainPos !== bGainPos) return aGainPos - bGainPos;
        if (aGainPos === 0 && Math.abs(b.gainRatio - a.gainRatio) > EPSILON) {
          return b.gainRatio - a.gainRatio;
        }
        if (Math.abs(b.overweightRatio - a.overweightRatio) > EPSILON) {
          return b.overweightRatio - a.overweightRatio;
        }
        return a.asset.ticker.localeCompare(b.asset.ticker);
      }

      // General tax-aware ordering: tax-free / loss-harvest first, then lowest taxDrag
      if (a.isNaturallyTaxFree !== b.isNaturallyTaxFree) {
        return a.isNaturallyTaxFree ? -1 : 1;
      }
      if (a.isNaturallyTaxFree && b.isNaturallyTaxFree) {
        // Prefer deeper tax-loss harvesting (more negative gainRatio), then higher overweight
        if (Math.abs(a.gainRatio - b.gainRatio) > EPSILON) {
          return a.gainRatio - b.gainRatio;
        }
      } else if (Math.abs(a.taxDragIfTaxable - b.taxDragIfTaxable) > EPSILON) {
        return a.taxDragIfTaxable - b.taxDragIfTaxable;
      }
      if (Math.abs(b.overweightRatio - a.overweightRatio) > EPSILON) {
        return b.overweightRatio - a.overweightRatio;
      }
      return a.asset.ticker.localeCompare(b.asset.ticker);
    });
  };

  for (const [assetClass, initialNeed] of orderedOverClasses) {
    let need = initialNeed;
    const classCandidates = candidates.filter(
      (c) => c.asset.assetClass === assetClass
    );
    if (classCandidates.length === 0) {
      unmetSellBRL = round2(unmetSellBRL + need);
      continue;
    }

    const sorted = sortClassCandidates(assetClass, classCandidates);

    // Pass A: sell only up to each asset's overweight excess
    for (const c of sorted) {
      if (need <= 0.01) break;
      const already = plannedSellMap.get(c.asset.id)?.grossBRL ?? 0;
      const remPassA = Math.max(0, round2(c.passACapBRL - already));
      if (remPassA <= EPSILON) continue;

      const desired = Math.min(need, remPassA);
      const { soldBRL, cappedByBr20k, blockedByZeroTax } = applyCandidateSell(
        c,
        desired
      );
      if (cappedByBr20k) {
        pushWarning({
          code: "BR_20K_CAPPED",
          severity: "info",
          message:
            "Vendas de Ações BR foram limitadas ao saldo mensal isento de R$ 20.000.",
        });
      }
      if (blockedByZeroTax) {
        pushWarning({
          code: "ZERO_TAX_LIMIT_REACHED",
          severity: "info",
          message:
            "Parte do excedente não foi vendida porque o modo 'Apenas vendas sem IR' está ativo.",
        });
      }
      if (soldBRL > EPSILON) {
        overAllocatedSoldClasses.add(assetClass);
        need = round2(Math.max(0, need - soldBRL));
      }
    }

    // Pass B: fallback into remaining position if Pass A wasn't enough to restore class balance
    if (need > 0.01) {
      const resorted = sortClassCandidates(assetClass, classCandidates);
      for (const c of resorted) {
        if (need <= 0.01) break;
        const already = plannedSellMap.get(c.asset.id)?.grossBRL ?? 0;
        const remPos = Math.max(0, round2(c.asset.currentValueBRL - already));
        if (remPos <= EPSILON) continue;

        const desired = Math.min(need, remPos);
        const { soldBRL, cappedByBr20k, blockedByZeroTax } = applyCandidateSell(
          c,
          desired
        );
        if (cappedByBr20k) {
          pushWarning({
            code: "BR_20K_CAPPED",
            severity: "info",
            message:
              "Vendas de Ações BR foram limitadas ao saldo mensal isento de R$ 20.000.",
          });
        }
        if (blockedByZeroTax) {
          pushWarning({
            code: "ZERO_TAX_LIMIT_REACHED",
            severity: "info",
            message:
              "Parte do excedente não foi vendida porque o modo 'Apenas vendas sem IR' está ativo.",
          });
        }
        if (soldBRL > EPSILON) {
          overAllocatedSoldClasses.add(assetClass);
          need = round2(Math.max(0, need - soldBRL));
        }
      }
    }

    if (need > 0.01) {
      unmetSellBRL = round2(unmetSellBRL + need);
    }
  }

  // 4. Final exact tax calculation including BR_STOCK R$ 20k monthly cliff
  const brStockTotalMonthlyBRL = round2(
    taxContext.brStockMonthlySoldBRL + plannedBrStockGrossBRL
  );
  const brStockExemptionBreached =
    plannedBrStockGrossBRL > EPSILON &&
    brStockTotalMonthlyBRL > BR_STOCK_MONTHLY_EXEMPTION_BRL + EPSILON;

  if (brStockExemptionBreached) {
    pushWarning({
      code: "BR_20K_BREACHED",
      severity: "warning",
      message:
        "Total de vendas de Ações BR no mês ultrapassa R$ 20.000 — pela regra fiscal, todo o ganho positivo de Ações BR no mês passa a ser tributado em 15%.",
    });
  }

  const sellSuggestions: TaxAwareSellSuggestion[] = [];
  let totalGrossSellBRL = 0;
  let totalEstimatedTaxBRL = 0;
  let totalTaxLossHarvestedBRL = 0;
  let hasExemptBrStockSell = false;

  for (const { candidate, qty, grossBRL } of plannedSellMap.values()) {
    const { asset, gainRatio, statutoryRate, isFractional } = candidate;
    const estimatedGainBRL = round2(grossBRL * gainRatio);
    let estimatedTaxBRL = 0;
    let taxLossHarvestedBRL = 0;
    let taxReason: TaxReasonCode = "BREAK_EVEN";

    if (estimatedGainBRL < -0.005) {
      taxLossHarvestedBRL = round2(Math.abs(estimatedGainBRL));
      taxReason = "LOSS_HARVEST";
    } else if (estimatedGainBRL <= 0.005) {
      taxReason = "BREAK_EVEN";
    } else if (asset.assetClass === "BR_STOCK") {
      if (!brStockExemptionBreached) {
        taxReason = "EXEMPT_BR_STOCK_20K";
        hasExemptBrStockSell = true;
      } else {
        estimatedTaxBRL = round2(estimatedGainBRL * BR_STOCK_TAX_RATE);
        taxReason = "TAXABLE_BR_STOCK";
      }
    } else if (asset.assetClass === "BR_FII") {
      estimatedTaxBRL = round2(estimatedGainBRL * BR_FII_TAX_RATE);
      taxReason = "TAXABLE_BR_FII";
    } else if (
      asset.assetClass === "US_STOCK" ||
      asset.assetClass === "US_REIT"
    ) {
      estimatedTaxBRL = round2(estimatedGainBRL * US_FOREIGN_TAX_RATE);
      taxReason = "TAXABLE_US";
    } else if (asset.assetClass === "FIXED_INCOME") {
      if (asset.taxExempt) {
        taxReason = "TAX_EXEMPT_FI";
      } else {
        estimatedTaxBRL = round2(estimatedGainBRL * statutoryRate);
        taxReason = "TAXABLE_FI_REGRESSIVE";
      }
    }

    const effectiveTaxRatePct =
      grossBRL > EPSILON ? round2((estimatedTaxBRL / grossBRL) * 100) : 0;
    const grossSellUSD =
      summary.usdBrl > EPSILON ? round2(grossBRL / summary.usdBrl) : 0;

    totalGrossSellBRL = round2(totalGrossSellBRL + grossBRL);
    totalEstimatedTaxBRL = round2(totalEstimatedTaxBRL + estimatedTaxBRL);
    totalTaxLossHarvestedBRL = round2(
      totalTaxLossHarvestedBRL + taxLossHarvestedBRL
    );

    sellSuggestions.push({
      assetId: asset.id,
      ticker: asset.ticker,
      assetClass: asset.assetClass,
      sector: asset.sector,
      currency: asset.currency,
      sellQty: qty,
      unitPriceBRL: round2(asset.currentPriceBRL),
      unitPriceNative: asset.currentPriceNative,
      grossSellBRL: grossBRL,
      grossSellUSD,
      estimatedGainBRL,
      estimatedTaxBRL,
      effectiveTaxRatePct,
      taxLossHarvestedBRL,
      taxReason,
      isFractional,
      isExitPlanned: candidate.isExitPlanned,
      hasFutureMaturity: candidate.hasFutureMaturity,
    });
  }

  if (hasExemptBrStockSell) {
    pushWarning({
      code: "ETF_BDR_DISCLAIMER",
      severity: "info",
      message:
        "A isenção mensal de R$ 20.000 vale apenas para ações brasileiras à vista (swing trade) — ETFs e BDRs na B3 não têm essa isenção.",
    });
  }

  sellSuggestions.sort((a, b) => {
    if (a.isExitPlanned !== b.isExitPlanned) return a.isExitPlanned ? -1 : 1;
    if (Math.abs(a.estimatedTaxBRL - b.estimatedTaxBRL) > EPSILON) {
      return a.estimatedTaxBRL - b.estimatedTaxBRL;
    }
    return b.grossSellBRL - a.grossSellBRL;
  });

  // 5. Build virtual post-sell portfolio and run sector-aware Water-Filling buy leg
  const sellByAssetId = new Map(
    sellSuggestions.map((s) => [
      s.assetId,
      { qty: s.sellQty, grossBRL: s.grossSellBRL },
    ])
  );
  const postSellSummary = buildPostSellVirtualSummary(summary, sellByAssetId);

  const totalNetProceedsBRL = round2(
    Math.max(0, totalGrossSellBRL - totalEstimatedTaxBRL)
  );
  const buyBudgetBRL = round2(
    safeNewCash +
      (reserveTaxFromProceeds ? totalNetProceedsBRL : totalGrossSellBRL)
  );

  // Prevent wash / round-trip trades: never buy sold tickers or over-allocated sold classes
  const combinedIgnoredBuyTickers = Array.from(
    new Set([
      ...ignoredBuyTickers.map((t) => t.trim().toUpperCase()),
      ...sellSuggestions.map((s) => s.ticker.toUpperCase()),
    ])
  );
  const combinedIgnoredBuyClasses = Array.from(
    new Set<InvestmentClassKey>([
      ...ignoredBuyClasses,
      ...Array.from(overAllocatedSoldClasses),
    ])
  );

  const buyPlan = computeContributionPlan({
    summary: postSellSummary,
    amountBRL: buyBudgetBRL,
    maxAssets: safeMaxBuy,
    ignoredClasses: combinedIgnoredBuyClasses,
    ignoredTickers: combinedIgnoredBuyTickers,
    strategy: buyStrategy,
    respectSectorGoals,
  });

  // 6. Compute unified Before (original summary) -> After (post-sells + post-buys) metrics
  const soldByClass = new Map<InvestmentClassKey, number>();
  for (const s of sellSuggestions) {
    soldByClass.set(
      s.assetClass,
      round2((soldByClass.get(s.assetClass) ?? 0) + s.grossSellBRL)
    );
  }
  const boughtByClass = new Map<InvestmentClassKey, number>();
  for (const b of buyPlan.suggestions) {
    boughtByClass.set(
      b.assetClass,
      round2((boughtByClass.get(b.assetClass) ?? 0) + b.investBRL)
    );
  }

  const totalBefore = summary.totalInvestedValueBRL;
  const totalAfter = round2(
    Math.max(0, totalBefore - totalGrossSellBRL + buyPlan.totalAllocatedBRL)
  );
  const classSummaryMap = new Map(summary.classes.map((c) => [c.assetClass, c]));

  let driftBeforeAbsSum = 0;
  let driftAfterAbsSum = 0;

  const classImpacts: TaxAwareClassImpact[] = INVESTMENT_CLASSES.map(
    (assetClass) => {
      const cls = classSummaryMap.get(assetClass);
      const currentVal = cls?.currentValueBRL ?? 0;
      const targetPct = cls?.targetPct ?? 0;
      const soldBRL = round2(soldByClass.get(assetClass) ?? 0);
      const boughtBRL = round2(boughtByClass.get(assetClass) ?? 0);
      const afterVal = Math.max(0, currentVal - soldBRL + boughtBRL);

      const actualPctBefore =
        totalBefore > EPSILON ? (currentVal / totalBefore) * 100 : 0;
      const actualPctAfter =
        totalAfter > EPSILON ? (afterVal / totalAfter) * 100 : 0;
      const diffBeforePp = actualPctBefore - targetPct;
      const diffAfterPp = actualPctAfter - targetPct;

      if (totalBefore > EPSILON) {
        driftBeforeAbsSum += Math.abs(diffBeforePp);
      }
      if (totalAfter > EPSILON) {
        driftAfterAbsSum += Math.abs(diffAfterPp);
      }

      const bandBefore = evaluateToleranceBand({
        targetPct,
        actualPct: actualPctBefore,
        currentValueBRL: currentVal,
        totalValueBRL: totalBefore,
        config: bandConfig,
      });
      const bandAfter = evaluateToleranceBand({
        targetPct,
        actualPct: actualPctAfter,
        currentValueBRL: afterVal,
        totalValueBRL: totalAfter,
        config: bandConfig,
      });

      return {
        assetClass,
        label: ASSET_CLASS_LABELS[assetClass],
        targetPct: round2(targetPct),
        actualPctBefore: round2(actualPctBefore),
        actualPctAfter: round2(actualPctAfter),
        diffBeforePp: round2(diffBeforePp),
        diffAfterPp: round2(diffAfterPp),
        soldBRL,
        boughtBRL,
        lowerBandPct: bandBefore.lowerPct,
        upperBandPct: bandBefore.upperPct,
        bandStatusBefore: bandBefore.status,
        bandStatusAfter: bandAfter.status,
      };
    }
  );

  const effectiveTaxRatePct =
    totalGrossSellBRL > EPSILON
      ? round2((totalEstimatedTaxBRL / totalGrossSellBRL) * 100)
      : 0;

  return {
    newCashBRL: safeNewCash,
    targetMode,
    zeroTaxOnly,
    respectBr20kExemption,
    includeExitPlannedSells,
    includeFixedIncomeSells,
    reserveTaxFromProceeds,
    respectSectorGoals,
    usdBrl: summary.usdBrl,
    totalGrossSellBRL,
    totalEstimatedTaxBRL,
    totalTaxLossHarvestedBRL,
    effectiveTaxRatePct,
    totalNetProceedsBRL,
    buyBudgetBRL,
    totalBoughtBRL: buyPlan.totalAllocatedBRL,
    remainingCashBRL: buyPlan.remainingBRL,
    unmetSellBRL: round2(unmetSellBRL),
    brStockMonthlySoldBeforeBRL: taxContext.brStockMonthlySoldBRL,
    brStockPlannedSellBRL: round2(plannedBrStockGrossBRL),
    brStockExemptionRemainingAfterBRL: round2(
      Math.max(0, BR_STOCK_MONTHLY_EXEMPTION_BRL - brStockTotalMonthlyBRL)
    ),
    brStockExemptionBreached,
    sellSuggestions,
    buySuggestions: buyPlan.suggestions,
    classImpacts,
    sectorImpacts: buyPlan.sectorImpacts,
    sectorWarnings: buyPlan.sectorWarnings,
    thesisBlockedTickers: buyPlan.thesisBlockedTickers,
    totalDriftBeforePp: round2(driftBeforeAbsSum / 2),
    totalDriftAfterPp: round2(driftAfterAbsSum / 2),
    warnings,
  };
}
