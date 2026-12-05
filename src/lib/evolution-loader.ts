import { prisma } from "@/lib/prisma";
import { scheduleBackgroundWork } from "@/lib/background-work";
import {
  type QuoteAssetInput,
  getQuotesForAssets,
  refreshStaleQuotesForAssets,
} from "@/lib/quotes";
import {
  getHistoricalDailyQuotes,
  refreshStaleHistoricalDailyQuotes,
} from "@/lib/historical-quotes";
import {
  getFixedIncomeBenchmarks,
  getHistoricalFixedIncomeBenchmarks,
  refreshStaleFixedIncomeBenchmarks,
} from "@/lib/fixed-income-rates";
import {
  type BenchmarkRates,
} from "@/lib/domain/fixed-income";
import {
  type FixedIncomeInitialData,
  buildFixedIncomeDataFromInputs,
} from "@/lib/fixed-income-loader";
import {
  type FundSyncTarget,
  refreshStaleFundQuotas,
} from "@/lib/cvm-funds-sync";
import { loadUserPensionEvolutionSeries } from "@/lib/pension-loader";
import {
  invalidateUserFinancialCaches,
  invalidateUserPensionCaches,
  runCachedForUser,
  userEvolutionTag,
  userPensionTag,
} from "@/lib/server-cache";
import {
  type EvolutionData,
  addDaysISO,
  computePortfolioEvolution,
  mergePensionIntoEvolutionData,
  toISODate,
} from "@/lib/domain/evolution";
import {
  type AssetClassKey,
  type AssetInput,
  type CurrencyCode,
  type FixedIncomeIndexKey,
  type PriceModeKey,
  type TransactionInput,
  type TransactionTypeKey,
  isFixedIncomeClass,
} from "@/lib/domain/types";

export interface EvolutionPageData {
  evolution: EvolutionData;
  benchmarks: BenchmarkRates;
  fixedIncome?: FixedIncomeInitialData;
  refreshedSymbolsCount: number;
}

interface EvolutionSnapshotWithHints extends EvolutionPageData {
  _staleHints?: {
    quoteAssets: QuoteAssetInput[];
    hasStaleQuotes: boolean;
    hasStaleHistory: boolean;
    hasStaleRates: boolean;
    hasStalePensionQuotas: boolean;
    pensionTargets: FundSyncTarget[];
    firstTxDate: string | null;
    yesterdayISO: string;
    todayISO: string;
  };
}

const inFlightEvolutionBgRefresh = new Set<string>();

async function loadEvolutionInternal(
  userId: string,
  options: {
    forceRefresh?: boolean;
    includeFixedIncome?: boolean;
    includePension?: boolean;
    deferBackgroundRefresh?: boolean;
  } = {}
): Promise<EvolutionSnapshotWithHints> {
  const {
    forceRefresh = false,
    includeFixedIncome = false,
    includePension = false,
    deferBackgroundRefresh = false,
  } = options;

  const [assetRows, txRows, pensionFeed, hasPensionRow] = await Promise.all([
    prisma.asset.findMany({
      where: { userId },
      orderBy: [{ assetClass: "asc" }, { ticker: "asc" }],
    }),
    prisma.transaction.findMany({
      where: { userId },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
    includePension
      ? loadUserPensionEvolutionSeries(userId, {
          forceRefresh,
          deferBackgroundRefresh,
        })
      : Promise.resolve(null),
    includePension
      ? Promise.resolve(null)
      : prisma.pensionMovement.findFirst({
          where: { userId },
          select: { id: true },
        }),
  ]);

  const assets: AssetInput[] = assetRows.map((a) => ({
    id: a.id,
    ticker: a.ticker,
    assetClass: a.assetClass as AssetClassKey,
    sector: a.sector,
    currency: a.currency as CurrencyCode,
    targetPctInClass: Number(a.targetPctInClass),
    priceMode: a.priceMode as PriceModeKey,
    manualPrice: a.manualPrice !== null ? Number(a.manualPrice) : null,
    isActive: a.isActive,
    tickerValidationStatus: a.tickerValidationStatus,
    fixedIncomeIndex: (a.fixedIncomeIndex as FixedIncomeIndexKey | null) ?? null,
    fixedIncomeRate:
      a.fixedIncomeRate !== null ? Number(a.fixedIncomeRate) : null,
    maturityDate: a.maturityDate
      ? a.maturityDate.toISOString().slice(0, 10)
      : null,
    taxExempt: a.taxExempt,
  }));

  const transactions: TransactionInput[] = txRows.map((t) => ({
    id: t.id,
    assetId: t.assetId,
    date: t.date,
    type: t.type as TransactionTypeKey,
    quantity: Number(t.quantity),
    unitPrice: Number(t.unitPrice),
    totalAmount: Number(t.totalAmount),
    fixedIncomeRate:
      t.fixedIncomeRate !== null ? Number(t.fixedIncomeRate) : null,
    notes: t.notes,
  }));

  const assetQuoteInputs: QuoteAssetInput[] = assets.map((a) => ({
    id: a.id,
    ticker: a.ticker,
    assetClass: a.assetClass,
    priceMode: a.priceMode,
    tickerValidationStatus: a.tickerValidationStatus,
  }));

  const todayISO = toISODate(new Date());
  const yesterdayISO = addDaysISO(todayISO, -1);
  const onBgComplete = () => invalidateUserFinancialCaches(userId);

  const hasPensionDataFlag = pensionFeed
    ? pensionFeed.hasPensionData
    : Boolean(hasPensionRow);

  if (transactions.length === 0) {
    const [currentQuoteResult, benchmarks] = await Promise.all([
      getQuotesForAssets(assetQuoteInputs, {
        forceRefresh,
        deferBackgroundRefresh,
        onBackgroundRefreshComplete: onBgComplete,
      }),
      getFixedIncomeBenchmarks({
        forceRefresh,
        deferBackgroundRefresh,
        onBackgroundRefreshComplete: onBgComplete,
      }),
    ]);

    const fixedIncome = includeFixedIncome
      ? buildFixedIncomeDataFromInputs({ assets, transactions, benchmarks })
      : undefined;

    const emptyEvolution: EvolutionData = {
      points: [],
      firstTransactionDate: null,
      lastDate: null,
      usdBrl: currentQuoteResult.usdBrl,
      usdBrlUpdatedAt: currentQuoteResult.usdBrlUpdatedAt,
      hasEstimatedFixedIncome: false,
      hasPensionData: hasPensionDataFlag,
    };

    const evolution = pensionFeed
      ? mergePensionIntoEvolutionData(emptyEvolution, pensionFeed.dailySeries)
      : emptyEvolution;

    return {
      evolution,
      benchmarks,
      ...(fixedIncome ? { fixedIncome } : {}),
      refreshedSymbolsCount: currentQuoteResult.refreshedCount,
      ...(deferBackgroundRefresh
        ? {
            _staleHints: {
              quoteAssets: assetQuoteInputs,
              hasStaleQuotes: currentQuoteResult.hasStaleQuotes,
              hasStaleHistory: false,
              hasStaleRates: false,
              hasStalePensionQuotas: pensionFeed?.hasStaleQuotas ?? false,
              pensionTargets: pensionFeed?.staleTargets ?? [],
              firstTxDate: null,
              yesterdayISO,
              todayISO,
            },
          }
        : {}),
    };
  }

  const firstTxDate = toISODate(transactions[0].date);
  const hasConfiguredFixedIncome = assets.some(
    (a) => isFixedIncomeClass(a.assetClass) && a.fixedIncomeIndex !== null
  );

  const [
    currentQuoteResult,
    historicalResult,
    fixedIncomeRatesResult,
    standaloneBenchmarks,
  ] = await Promise.all([
    getQuotesForAssets(assetQuoteInputs, {
      forceRefresh,
      deferBackgroundRefresh,
      onBackgroundRefreshComplete: onBgComplete,
    }),
    firstTxDate <= yesterdayISO
      ? getHistoricalDailyQuotes({
          assets: assetQuoteInputs,
          startDate: firstTxDate,
          endDate: yesterdayISO,
          forceRefresh,
          deferBackgroundRefresh,
          onBackgroundRefreshComplete: onBgComplete,
        })
      : Promise.resolve({
          prices: {},
          fetchedSymbolsCount: 0,
          hasStaleHistory: false,
        }),
    hasConfiguredFixedIncome
      ? getHistoricalFixedIncomeBenchmarks({
          startDate: firstTxDate,
          endDate: todayISO,
          forceRefresh,
          deferBackgroundRefresh,
          onBackgroundRefreshComplete: onBgComplete,
        })
      : Promise.resolve(null),
    !hasConfiguredFixedIncome
      ? getFixedIncomeBenchmarks({
          forceRefresh,
          deferBackgroundRefresh,
          onBackgroundRefreshComplete: onBgComplete,
        })
      : Promise.resolve(null),
  ]);

  const portfolioEvolution = computePortfolioEvolution({
    assets,
    transactions,
    historicalPrices: historicalResult.prices,
    currentQuotes: currentQuoteResult.quotes,
    currentUsdBrl: currentQuoteResult.usdBrl,
    currentUsdBrlUpdatedAt: currentQuoteResult.usdBrlUpdatedAt,
    todayISO,
    fixedIncomeRates: fixedIncomeRatesResult?.rates,
  });

  const evolution: EvolutionData = pensionFeed
    ? mergePensionIntoEvolutionData(portfolioEvolution, pensionFeed.dailySeries)
    : {
        ...portfolioEvolution,
        hasPensionData: hasPensionDataFlag,
      };

  const benchmarks = fixedIncomeRatesResult?.benchmarks ??
    standaloneBenchmarks ?? {
      selic: 14.25,
      cdi: 14.15,
      ipca: 4.5,
      updatedAt: null,
      source: "fallback" as const,
    };

  const fixedIncome = includeFixedIncome
    ? buildFixedIncomeDataFromInputs({ assets, transactions, benchmarks })
    : undefined;

  return {
    evolution,
    benchmarks,
    ...(fixedIncome ? { fixedIncome } : {}),
    refreshedSymbolsCount:
      currentQuoteResult.refreshedCount +
      historicalResult.fetchedSymbolsCount +
      (fixedIncomeRatesResult?.fetchedSeriesCount ?? 0),
    ...(deferBackgroundRefresh
      ? {
          _staleHints: {
            quoteAssets: assetQuoteInputs,
            hasStaleQuotes: currentQuoteResult.hasStaleQuotes,
            hasStaleHistory: historicalResult.hasStaleHistory,
            hasStaleRates: fixedIncomeRatesResult?.hasStaleRates ?? false,
            hasStalePensionQuotas: pensionFeed?.hasStaleQuotas ?? false,
            pensionTargets: pensionFeed?.staleTargets ?? [],
            firstTxDate,
            yesterdayISO,
            todayISO,
          },
        }
      : {}),
  };
}

function maybeScheduleEvolutionBgRefresh(
  userId: string,
  hints?: EvolutionSnapshotWithHints["_staleHints"]
) {
  if (
    !hints ||
    (!hints.hasStaleQuotes &&
      !hints.hasStaleHistory &&
      !hints.hasStaleRates &&
      !hints.hasStalePensionQuotas) ||
    inFlightEvolutionBgRefresh.has(userId)
  ) {
    return;
  }

  inFlightEvolutionBgRefresh.add(userId);
  const scheduled = scheduleBackgroundWork(async () => {
    try {
      const [qCount, histCount, bcbCount, pensionCount] = await Promise.all([
        hints.hasStaleQuotes
          ? refreshStaleQuotesForAssets(hints.quoteAssets)
          : Promise.resolve(0),
        hints.hasStaleHistory && hints.firstTxDate
          ? refreshStaleHistoricalDailyQuotes({
              assets: hints.quoteAssets,
              startDate: hints.firstTxDate,
              endDate: hints.yesterdayISO,
            })
          : Promise.resolve(0),
        hints.hasStaleRates && hints.firstTxDate
          ? refreshStaleFixedIncomeBenchmarks({
              startDate: hints.firstTxDate,
              endDate: hints.todayISO,
            })
          : Promise.resolve(0),
        hints.hasStalePensionQuotas && hints.pensionTargets.length > 0
          ? refreshStaleFundQuotas({
              targets: hints.pensionTargets,
              todayISO: hints.todayISO,
            })
          : Promise.resolve(0),
      ]);
      if (qCount > 0 || histCount > 0 || bcbCount > 0) {
        invalidateUserFinancialCaches(userId);
      }
      if (pensionCount > 0) {
        invalidateUserPensionCaches(userId);
      }
    } finally {
      inFlightEvolutionBgRefresh.delete(userId);
    }
  });
  if (!scheduled) {
    inFlightEvolutionBgRefresh.delete(userId);
  }
}

export async function loadUserEvolution(
  userId: string,
  options: { forceRefresh?: boolean; includePension?: boolean } = {}
): Promise<{
  evolution: EvolutionData;
  benchmarks: BenchmarkRates;
  refreshedSymbolsCount: number;
}> {
  const result = await loadEvolutionInternal(userId, {
    forceRefresh: options.forceRefresh,
    includeFixedIncome: false,
    includePension: options.includePension ?? false,
    deferBackgroundRefresh: false,
  });

  if (options.forceRefresh) {
    invalidateUserFinancialCaches(userId);
    if (options.includePension) {
      invalidateUserPensionCaches(userId);
    }
  }

  return {
    evolution: result.evolution,
    benchmarks: result.benchmarks,
    refreshedSymbolsCount: result.refreshedSymbolsCount,
  };
}

export async function loadCachedUserEvolution(
  userId: string,
  options: { includePension?: boolean } = {}
): Promise<{
  evolution: EvolutionData;
  benchmarks: BenchmarkRates;
  refreshedSymbolsCount: number;
}> {
  const includePension = options.includePension ?? false;
  const snapshot = await runCachedForUser({
    keyPrefix: includePension ? "user-evolution-pension-v1" : "user-evolution-v3",
    userId,
    tags: includePension
      ? [userEvolutionTag(userId), userPensionTag(userId)]
      : [userEvolutionTag(userId)],
    loader: () =>
      loadEvolutionInternal(userId, {
        forceRefresh: false,
        includeFixedIncome: false,
        includePension,
        deferBackgroundRefresh: true,
      }),
  });

  maybeScheduleEvolutionBgRefresh(userId, snapshot._staleHints);

  return {
    evolution: snapshot.evolution,
    benchmarks: snapshot.benchmarks,
    refreshedSymbolsCount: snapshot.refreshedSymbolsCount,
  };
}

/**
 * Per-user cached loader for /evolucao initial SSR (Tab 1 + Tab 2 benchmarks).
 * Fixed-income asset projections (Tab 3) and Private Pension daily series are loaded
 * lazily on demand to keep initial /evolucao TTFB fast.
 */
export async function loadCachedUserEvolutionPageData(
  userId: string
): Promise<EvolutionPageData> {
  return loadCachedUserEvolution(userId, { includePension: false });
}
