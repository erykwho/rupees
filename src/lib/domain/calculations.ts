import {
  ASSET_CLASS_COLORS,
  ASSET_CLASS_LABELS,
  type AssetClassKey,
  type AssetInput,
  type AssetPosition,
  type AssetSummary,
  type ClassSummary,
  type GoalInput,
  type HierarchyRow,
  INVESTMENT_CLASSES,
  type InvestmentClassKey,
  type PortfolioSummary,
  type SectorCoverageStatus,
  type SectorGoalInput,
  type SectorSummary,
  type TransactionInput,
  getYahooSymbol,
} from "./types";
import {
  evaluateAssetReviewStatus,
  normalizeAssetThesisStatus,
} from "./asset-thesis";
import {
  evaluateToleranceBand,
  normalizeToleranceBandConfig,
} from "./tolerance-bands";

export {
  ASSET_THESIS_STATUSES,
  ASSET_THESIS_STATUS_DESCRIPTIONS,
  ASSET_THESIS_STATUS_LABELS,
  DEFAULT_DRAWDOWN_ALERT_PCT,
  DEFAULT_REVIEW_INTERVAL_DAYS,
  DRAWDOWN_SNOOZE_DAYS,
  evaluateAssetReviewStatus,
  formatReviewAgeLabel,
  isAssetBuyBlockedByThesis,
  normalizeAssetThesisStatus,
  type AssetReviewAlertStatus,
  type AssetReviewEvaluation,
} from "./asset-thesis";

export {
  BAND_BREACH_EPSILON_PP,
  DEFAULT_REBALANCE_ABS_BAND_PP,
  DEFAULT_REBALANCE_REL_BAND_PCT,
  MAX_REBALANCE_ABS_BAND_PP,
  MAX_REBALANCE_REL_BAND_PCT,
  MIN_REBALANCE_ABS_BAND_PP,
  MIN_REBALANCE_REL_BAND_PCT,
  computePortfolioToleranceBands,
  evaluateToleranceBand,
  normalizeToleranceBandConfig,
  type ClassBandSummary,
  type HierarchyBandSummary,
  type PortfolioToleranceBandReport,
  type ToleranceBandEvaluation,
} from "./tolerance-bands";

export {
  US_MIN_INVEST_USD,
  computeContributionPlan,
  computeNextRebalanceAssets,
  solveAbsoluteWaterFilling,
  solveRelativeWaterFilling,
  type WaterFillingItem,
} from "./rebalancing";

export {
  BR_FII_TAX_RATE,
  BR_STOCK_MONTHLY_EXEMPTION_BRL,
  BR_STOCK_TAX_RATE,
  US_FOREIGN_TAX_RATE,
  buildPortfolioTaxContext,
  computeTaxAwareRebalancePlan,
  createDefaultPortfolioTaxContext,
  normalizePortfolioTaxContext,
  type PortfolioTaxContext,
  type TaxAwareClassImpact,
  type TaxAwareRebalanceParams,
  type TaxAwareRebalanceResult,
  type TaxAwareSellSuggestion,
  type TaxAwareTargetMode,
  type TaxAwareWarning,
  type TaxAwareWarningCode,
  type TaxReasonCode,
} from "./tax-aware-rebalancing";

const EPSILON = 1e-8;

export function computeDerivedClassTargets(
  goal: GoalInput
): Record<InvestmentClassKey, number> {
  const fi = goal.fixedIncomePct;
  const vi = goal.variableIncomePct;
  const br = (vi * goal.brazilPct) / 100;
  const us = (vi * goal.usaPct) / 100;

  return {
    FIXED_INCOME: round2(fi),
    BR_STOCK: round2((br * goal.brStocksPct) / 100),
    BR_FII: round2((br * goal.brFiisPct) / 100),
    US_STOCK: round2((us * goal.usStocksPct) / 100),
    US_REIT: round2((us * goal.usReitsPct) / 100),
  };
}

export function computeAssetPosition(
  transactions: TransactionInput[]
): AssetPosition {
  const sorted = [...transactions].sort((a, b) => {
    const da = new Date(a.date).getTime();
    const db = new Date(b.date).getTime();
    if (da !== db) return da - db;
    return a.id.localeCompare(b.id);
  });

  let quantity = 0;
  let avgPrice = 0;

  for (const tx of sorted) {
    const qty = Math.abs(tx.quantity);
    const total = Math.abs(tx.totalAmount);

    if (tx.type === "BUY") {
      const nextQty = quantity + qty;
      if (nextQty > EPSILON) {
        avgPrice = (quantity * avgPrice + total) / nextQty;
      }
      quantity = nextQty;
    } else if (tx.type === "SELL") {
      quantity = Math.max(0, quantity - qty);
      if (quantity <= EPSILON) {
        quantity = 0;
        avgPrice = 0;
      }
    } else if (tx.type === "BALANCE_ADJUSTMENT") {
      // For Fixed Income / Reserve: adjusts balance/yield directly.
      // Positive quantity adds yield; negative subtracts.
      const nextQty = Math.max(0, quantity + tx.quantity);
      if (nextQty <= EPSILON) {
        quantity = 0;
        avgPrice = 0;
      } else {
        // Keep cost basis unchanged when recording yield, or set avgPrice = 1 if starting from 0
        if (quantity <= EPSILON) {
          avgPrice = 1;
        }
        quantity = nextQty;
      }
    }
  }

  return {
    quantity,
    avgPrice,
    investedCost: quantity * avgPrice,
  };
}

export interface QuoteMapEntry {
  price: number;
  updatedAt: string | null;
}

export function computePortfolioSummary(params: {
  assets: AssetInput[];
  transactions: TransactionInput[];
  goal: GoalInput;
  sectorGoals?: SectorGoalInput[];
  quotes: Record<string, QuoteMapEntry>;
  usdBrl: number;
  usdBrlUpdatedAt?: string | null;
  estimatedFixedIncomeValues?: Record<string, number>;
  asOfDateISO?: string;
}): PortfolioSummary {
  const {
    assets,
    transactions,
    goal,
    sectorGoals = [],
    quotes,
    usdBrl,
    usdBrlUpdatedAt = null,
    estimatedFixedIncomeValues,
    asOfDateISO = new Date().toISOString().slice(0, 10),
  } = params;

  const derivedTargets = computeDerivedClassTargets(goal);
  const bandConfig = normalizeToleranceBandConfig({
    absBandPp: goal.rebalanceAbsBandPp,
    relBandPct: goal.rebalanceRelBandPct,
  });

  const txByAsset = new Map<string, TransactionInput[]>();
  for (const tx of transactions) {
    const list = txByAsset.get(tx.assetId);
    if (list) list.push(tx);
    else txByAsset.set(tx.assetId, [tx]);
  }

  // First pass: compute positions & current values in BRL
  const interim = assets.map((asset) => {
    const pos = computeAssetPosition(txByAsset.get(asset.id) ?? []);
    const yahooSymbol = getYahooSymbol(asset.ticker, asset.assetClass);
    const cachedQuote = yahooSymbol ? quotes[yahooSymbol] : undefined;

    let currentPriceNative = 1;
    let quoteUpdatedAt: string | null = null;

    if (asset.priceMode === "MANUAL") {
      currentPriceNative = asset.manualPrice ?? (pos.avgPrice || 1);
    } else if (cachedQuote && cachedQuote.price > 0) {
      currentPriceNative = cachedQuote.price;
      quoteUpdatedAt = cachedQuote.updatedAt;
    } else if (asset.manualPrice && asset.manualPrice > 0) {
      currentPriceNative = asset.manualPrice;
    } else if (pos.avgPrice > 0) {
      currentPriceNative = pos.avgPrice;
    } else {
      currentPriceNative = 0;
    }

    const fxRate = asset.currency === "USD" ? usdBrl : 1;
    const basePriceBRL = currentPriceNative * fxRate;
    const estimatedVal = estimatedFixedIncomeValues?.[asset.id];
    const hasEstimatedValue =
      typeof estimatedVal === "number" &&
      Number.isFinite(estimatedVal) &&
      pos.quantity > EPSILON;

    const currentValueBRL = hasEstimatedValue
      ? round2(estimatedVal)
      : pos.quantity * basePriceBRL;
    const currentPriceBRL =
      hasEstimatedValue && pos.quantity > EPSILON
        ? currentValueBRL / pos.quantity
        : basePriceBRL;
    const effectivePriceNative =
      hasEstimatedValue && fxRate > EPSILON
        ? currentPriceBRL / fxRate
        : currentPriceNative;

    const investedCostBRL = pos.investedCost * fxRate;
    const profitLossBRL = currentValueBRL - investedCostBRL;
    const profitLossPct =
      investedCostBRL > EPSILON ? (profitLossBRL / investedCostBRL) * 100 : 0;

    const globalTargetPct =
      asset.assetClass === "EMERGENCY_RESERVE" || !asset.isActive
        ? 0
        : (derivedTargets[asset.assetClass] * asset.targetPctInClass) / 100;

    return {
      asset,
      pos,
      currentPriceNative: effectivePriceNative,
      currentPriceBRL,
      currentValueBRL,
      investedCostBRL,
      profitLossBRL,
      profitLossPct,
      globalTargetPct,
      quoteUpdatedAt,
    };
  });

  const totalInvestedValueBRL = interim
    .filter((i) => i.asset.assetClass !== "EMERGENCY_RESERVE")
    .reduce((sum, i) => sum + i.currentValueBRL, 0);

  const totalCostBasisBRL = interim
    .filter((i) => i.asset.assetClass !== "EMERGENCY_RESERVE")
    .reduce((sum, i) => sum + i.investedCostBRL, 0);

  const emergencyReserveBRL = interim
    .filter((i) => i.asset.assetClass === "EMERGENCY_RESERVE")
    .reduce((sum, i) => sum + i.currentValueBRL, 0);

  const totalProfitLossBRL = totalInvestedValueBRL - totalCostBasisBRL;
  const totalProfitLossPct =
    totalCostBasisBRL > EPSILON
      ? (totalProfitLossBRL / totalCostBasisBRL) * 100
      : 0;

  const assetSummaries: AssetSummary[] = interim.map((item) => {
    const isReserve = item.asset.assetClass === "EMERGENCY_RESERVE";
    const actualPct =
      !isReserve && totalInvestedValueBRL > EPSILON
        ? (item.currentValueBRL / totalInvestedValueBRL) * 100
        : 0;
    const diffPct = isReserve ? 0 : actualPct - item.globalTargetPct;
    const targetValueBRL =
      isReserve ? 0 : (item.globalTargetPct / 100) * totalInvestedValueBRL;
    const balanceNeededBRL = isReserve
      ? 0
      : targetValueBRL - item.currentValueBRL;

    const maturityIso =
      item.asset.maturityDate instanceof Date
        ? item.asset.maturityDate.toISOString().slice(0, 10)
        : typeof item.asset.maturityDate === "string" &&
            item.asset.maturityDate.length > 0
          ? item.asset.maturityDate.slice(0, 10)
          : null;

    const lastReviewedIso =
      item.asset.lastReviewedAt instanceof Date
        ? item.asset.lastReviewedAt.toISOString().slice(0, 10)
        : typeof item.asset.lastReviewedAt === "string" &&
            item.asset.lastReviewedAt.length > 0
          ? item.asset.lastReviewedAt.slice(0, 10)
          : null;

    const thesisStatus = isReserve
      ? "BUY_OK"
      : normalizeAssetThesisStatus(item.asset.thesisStatus);
    const review = evaluateAssetReviewStatus({
      assetClass: item.asset.assetClass,
      isActive: item.asset.isActive,
      quantity: item.pos.quantity,
      profitLossPct: item.profitLossPct,
      thesisStatus,
      lastReviewedAt: lastReviewedIso,
      referenceDateISO: asOfDateISO,
    });

    return {
      id: item.asset.id,
      ticker: item.asset.ticker,
      assetClass: item.asset.assetClass,
      sector: item.asset.sector,
      currency: item.asset.currency,
      priceMode: item.asset.priceMode,
      manualPrice: item.asset.manualPrice,
      isActive: item.asset.isActive,
      tickerValidationStatus: item.asset.tickerValidationStatus ?? "VERIFIED",
      thesisStatus,
      thesisSummary: item.asset.thesisSummary?.trim() || null,
      lastReviewedAt: lastReviewedIso,
      reviewStatus: review.status,
      reviewNeedsAttention: review.needsAttention,
      daysSinceReview: review.daysSinceReview,
      reviewReason: review.reason,
      fixedIncomeIndex: item.asset.fixedIncomeIndex ?? null,
      fixedIncomeRate: item.asset.fixedIncomeRate ?? null,
      maturityDate: maturityIso,
      taxExempt: Boolean(item.asset.taxExempt),
      targetPctInClass: item.asset.targetPctInClass,
      globalTargetPct: item.globalTargetPct,
      quantity: item.pos.quantity,
      avgPriceNative: item.pos.avgPrice,
      investedCostNative: item.pos.investedCost,
      investedCostBRL: item.investedCostBRL,
      currentPriceNative: item.currentPriceNative,
      currentPriceBRL: item.currentPriceBRL,
      currentValueBRL: item.currentValueBRL,
      profitLossBRL: item.profitLossBRL,
      profitLossPct: item.profitLossPct,
      actualPct,
      diffPct,
      balanceNeededBRL,
      quoteUpdatedAt: item.quoteUpdatedAt,
    };
  });

  const classes: ClassSummary[] = INVESTMENT_CLASSES.map((assetClass) => {
    const classAssets = assetSummaries.filter(
      (a) => a.assetClass === assetClass
    );
    const classSectorGoals = sectorGoals.filter(
      (sg) => sg.assetClass === assetClass
    );
    const currentValueBRL = classAssets.reduce(
      (sum, a) => sum + a.currentValueBRL,
      0
    );
    const investedCostBRL = classAssets.reduce(
      (sum, a) => sum + a.investedCostBRL,
      0
    );
    const targetPct = derivedTargets[assetClass];
    const actualPct =
      totalInvestedValueBRL > EPSILON
        ? (currentValueBRL / totalInvestedValueBRL) * 100
        : 0;
    const diffPct = actualPct - targetPct;
    const balanceNeededBRL =
      (targetPct / 100) * totalInvestedValueBRL - currentValueBRL;
    const targetSumInClass = classAssets
      .filter((a) => a.isActive)
      .reduce((sum, a) => sum + a.targetPctInClass, 0);
    const sectorGoalSumInClass = classSectorGoals.reduce(
      (sum, sg) => sum + sg.targetPct,
      0
    );
    const band = evaluateToleranceBand({
      targetPct,
      actualPct,
      currentValueBRL,
      totalValueBRL: totalInvestedValueBRL,
      config: bandConfig,
    });

    return {
      assetClass,
      label: ASSET_CLASS_LABELS[assetClass],
      targetPct,
      actualPct,
      currentValueBRL,
      investedCostBRL,
      diffPct,
      balanceNeededBRL,
      targetSumInClass: round2(targetSumInClass),
      hasSectorGoals: classSectorGoals.length > 0,
      sectorGoalSumInClass: round2(sectorGoalSumInClass),
      tolerancePp: band.tolerancePp,
      lowerBandPct: band.lowerPct,
      upperBandPct: band.upperPct,
      bandStatus: band.status,
      bandBreachPp: band.breachPp,
    };
  });

  const classMap = new Map(classes.map((c) => [c.assetClass, c]));
  const pctOf = (part: number, whole: number) =>
    whole > EPSILON ? (part / whole) * 100 : 0;

  const hierarchy = computeHierarchyForGoal(goal, classes);

  // Sector aggregation per investment class (seeded with explicit SectorGoals)
  const sectorMap = new Map<string, SectorSummary>();

  for (const sg of sectorGoals) {
    const key = `${sg.assetClass}::${sg.name}`;
    sectorMap.set(key, {
      id: sg.id,
      assetClass: sg.assetClass,
      sector: sg.name,
      currentValueBRL: 0,
      goalTargetPct: round2(sg.targetPct),
      targetPctInClass: 0,
      actualPctInClass: 0,
      activeAssetCount: 0,
      totalAssetCount: 0,
      assetTickers: [],
      diffFromGoalPct: null,
      status: "EXACT",
    });
  }

  for (const a of assetSummaries) {
    if (a.assetClass === "EMERGENCY_RESERVE") continue;
    const key = `${a.assetClass}::${a.sector}`;
    const existing = sectorMap.get(key);

    if (!existing && !a.isActive && a.currentValueBRL <= EPSILON) {
      continue;
    }

    const classTotal = classMap.get(a.assetClass)?.currentValueBRL ?? 0;

    if (existing) {
      existing.currentValueBRL += a.currentValueBRL;
      existing.totalAssetCount += 1;
      if (a.isActive) {
        existing.targetPctInClass += a.targetPctInClass;
        existing.activeAssetCount += 1;
        existing.assetTickers.push(a.ticker);
      }
      existing.actualPctInClass = pctOf(existing.currentValueBRL, classTotal);
    } else {
      sectorMap.set(key, {
        id: null,
        assetClass: a.assetClass,
        sector: a.sector,
        currentValueBRL: a.currentValueBRL,
        goalTargetPct: null,
        targetPctInClass: a.isActive ? a.targetPctInClass : 0,
        actualPctInClass: pctOf(a.currentValueBRL, classTotal),
        activeAssetCount: a.isActive ? 1 : 0,
        totalAssetCount: 1,
        assetTickers: a.isActive ? [a.ticker] : [],
        diffFromGoalPct: null,
        status: "UNTRACKED",
      });
    }
  }

  const sectors = Array.from(sectorMap.values())
    .map((s) => {
      const targetPctInClass = round2(s.targetPctInClass);
      let diffFromGoalPct: number | null = null;
      let status: SectorCoverageStatus = "UNTRACKED";

      if (s.goalTargetPct !== null) {
        diffFromGoalPct = round2(targetPctInClass - s.goalTargetPct);
        if (s.goalTargetPct > 0 && s.activeAssetCount === 0) {
          status = "UNCOVERED";
        } else if (Math.abs(diffFromGoalPct) <= 0.05) {
          status = "EXACT";
        } else if (diffFromGoalPct < 0) {
          status = "UNDER";
        } else {
          status = "OVER";
        }
      }

      return {
        ...s,
        targetPctInClass,
        diffFromGoalPct,
        status,
      };
    })
    .sort((a, b) => {
      if (Math.abs(b.currentValueBRL - a.currentValueBRL) > EPSILON) {
        return b.currentValueBRL - a.currentValueBRL;
      }
      const aGoal = a.goalTargetPct ?? 0;
      const bGoal = b.goalTargetPct ?? 0;
      if (Math.abs(bGoal - aGoal) > EPSILON) {
        return bGoal - aGoal;
      }
      return a.sector.localeCompare(b.sector, "pt-BR");
    });

  return {
    usdBrl,
    usdBrlUpdatedAt,
    totalInvestedValueBRL,
    totalCostBasisBRL,
    totalProfitLossBRL,
    totalProfitLossPct,
    emergencyReserveBRL,
    grandTotalBRL: totalInvestedValueBRL + emergencyReserveBRL,
    bandConfig,
    classes,
    hierarchy,
    assets: assetSummaries,
    sectors,
  };
}

export function computeHierarchyForGoal(
  goal: GoalInput,
  classes: ClassSummary[]
): HierarchyRow[] {
  const classMap = new Map(classes.map((c) => [c.assetClass, c]));
  const fiVal = classMap.get("FIXED_INCOME")?.currentValueBRL ?? 0;
  const brStockVal = classMap.get("BR_STOCK")?.currentValueBRL ?? 0;
  const brFiiVal = classMap.get("BR_FII")?.currentValueBRL ?? 0;
  const usStockVal = classMap.get("US_STOCK")?.currentValueBRL ?? 0;
  const usReitVal = classMap.get("US_REIT")?.currentValueBRL ?? 0;

  const viVal = brStockVal + brFiiVal + usStockVal + usReitVal;
  const brVal = brStockVal + brFiiVal;
  const usVal = usStockVal + usReitVal;
  const totalInvestedValueBRL = fiVal + viVal;

  const bandConfig = normalizeToleranceBandConfig({
    absBandPp: goal.rebalanceAbsBandPp,
    relBandPct: goal.rebalanceRelBandPct,
  });

  const buildRow = (
    key: string,
    label: string,
    group: HierarchyRow["group"],
    targetPct: number,
    partVal: number,
    wholeVal: number
  ): HierarchyRow => {
    const actualPct = wholeVal > EPSILON ? (partVal / wholeVal) * 100 : 0;
    const band = evaluateToleranceBand({
      targetPct,
      actualPct,
      currentValueBRL: partVal,
      totalValueBRL: wholeVal,
      config: bandConfig,
    });
    return {
      key,
      label,
      group,
      targetPct,
      actualPct,
      diffPct: actualPct - targetPct,
      tolerancePp: band.tolerancePp,
      lowerBandPct: band.lowerPct,
      upperBandPct: band.upperPct,
      bandStatus: band.status,
      bandBreachPp: band.breachPp,
    };
  };

  return [
    buildRow(
      "FIXED_INCOME",
      "Renda Fixa",
      "MACRO",
      goal.fixedIncomePct,
      fiVal,
      totalInvestedValueBRL
    ),
    buildRow(
      "VARIABLE_INCOME",
      "Renda Variável",
      "MACRO",
      goal.variableIncomePct,
      viVal,
      totalInvestedValueBRL
    ),
    buildRow("BRAZIL", "Brasil", "REGION", goal.brazilPct, brVal, viVal),
    buildRow("USA", "EUA", "REGION", goal.usaPct, usVal, viVal),
    buildRow("BR_STOCK", "Ações", "BR", goal.brStocksPct, brStockVal, brVal),
    buildRow("BR_FII", "FIIs", "BR", goal.brFiisPct, brFiiVal, brVal),
    buildRow("US_STOCK", "Stocks", "US", goal.usStocksPct, usStockVal, usVal),
    buildRow("US_REIT", "REITs", "US", goal.usReitsPct, usReitVal, usVal),
  ];
}

export interface ClassDistributionSlice {
  assetClass: AssetClassKey;
  label: string;
  valueBRL: number;
  pct: number;
  color: string;
}

export function computeClassDistribution(
  summary: PortfolioSummary,
  includeEmergencyReserve = true
): ClassDistributionSlice[] {
  const rawSlices: Array<{
    assetClass: AssetClassKey;
    label: string;
    valueBRL: number;
    color: string;
  }> = summary.classes
    .filter((c) => c.currentValueBRL > EPSILON)
    .map((c) => ({
      assetClass: c.assetClass,
      label: c.label,
      valueBRL: round2(c.currentValueBRL),
      color: ASSET_CLASS_COLORS[c.assetClass],
    }));

  if (includeEmergencyReserve && summary.emergencyReserveBRL > EPSILON) {
    rawSlices.push({
      assetClass: "EMERGENCY_RESERVE",
      label: ASSET_CLASS_LABELS.EMERGENCY_RESERVE,
      valueBRL: round2(summary.emergencyReserveBRL),
      color: ASSET_CLASS_COLORS.EMERGENCY_RESERVE,
    });
  }

  const totalBRL = rawSlices.reduce((sum, s) => sum + s.valueBRL, 0);
  if (totalBRL <= EPSILON) return [];

  return rawSlices
    .map((s) => ({
      ...s,
      pct: (s.valueBRL / totalBRL) * 100,
    }))
    .sort((a, b) => b.valueBRL - a.valueBRL);
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
