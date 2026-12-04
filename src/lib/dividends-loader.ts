import { prisma } from "@/lib/prisma";
import { scheduleBackgroundWork } from "@/lib/background-work";
import {
  type DividendSyncAssetInput,
  getMarketDividendsForAssets,
  refreshStaleMarketDividends,
} from "@/lib/dividends-sync";
import {
  type AssetDividendMetrics,
  type DividendDashboardData,
  type DividendHomeSummary,
  buildAssetDividendMetricsMap,
  buildDividendHomeSummary,
  computeDividendDashboard,
} from "@/lib/domain/dividends";
import { addDaysISO, toISODate } from "@/lib/domain/evolution";
import { getFixedIncomeBenchmarks } from "@/lib/fixed-income-rates";
import {
  getHistoricalDailyQuotes,
  refreshStaleHistoricalDailyQuotes,
} from "@/lib/historical-quotes";
import {
  type QuoteAssetInput,
  getQuotesForAssets,
  refreshStaleQuotesForAssets,
} from "@/lib/quotes";
import {
  invalidateUserFinancialCaches,
  runCachedForUser,
  userDividendsTag,
} from "@/lib/server-cache";
import {
  type AssetClassKey,
  type AssetInput,
  type CurrencyCode,
  type PriceModeKey,
  type TransactionInput,
  type TransactionTypeKey,
  VARIABLE_INCOME_CLASSES,
} from "@/lib/domain/types";

export interface LoadedDividends {
  data: DividendDashboardData;
  refreshedCount: number;
}

interface DividendsSnapshotWithHints extends LoadedDividends {
  _staleHints?: {
    quoteAssets: QuoteAssetInput[];
    dividendAssets: DividendSyncAssetInput[];
    hasStaleQuotes: boolean;
    hasStaleDividends: boolean;
    hasStaleUsdHistory: boolean;
    startDate: string;
    yesterdayISO: string;
    todayISO: string;
  };
}

interface NonblockingDividendsSnapshot {
  homeSummary: DividendHomeSummary;
  assetMetrics: Record<string, AssetDividendMetrics>;
  _staleHints?: DividendsSnapshotWithHints["_staleHints"];
}

const inFlightDividendsBgRefresh = new Set<string>();

async function loadDividendsInternal(
  userId: string,
  options: {
    forceRefresh?: boolean;
    cacheOnly?: boolean;
    deferBackgroundRefresh?: boolean;
    includeBenchmarks?: boolean;
  } = {}
): Promise<DividendsSnapshotWithHints> {
  const {
    forceRefresh = false,
    cacheOnly = false,
    deferBackgroundRefresh = false,
    includeBenchmarks = true,
  } = options;

  const [userRow, assetRows, txRows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { dividendMonthlyGoalBRL: true },
    }),
    prisma.asset.findMany({
      where: {
        userId,
        assetClass: { in: VARIABLE_INCOME_CLASSES },
      },
      select: {
        id: true,
        ticker: true,
        assetClass: true,
        sector: true,
        currency: true,
        targetPctInClass: true,
        priceMode: true,
        manualPrice: true,
        isActive: true,
        tickerValidationStatus: true,
      },
      orderBy: [{ assetClass: "asc" }, { ticker: "asc" }],
    }),
    prisma.transaction.findMany({
      where: {
        userId,
        asset: { assetClass: { in: VARIABLE_INCOME_CLASSES } },
      },
      select: {
        id: true,
        assetId: true,
        date: true,
        type: true,
        quantity: true,
        unitPrice: true,
        totalAmount: true,
      },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const rvAssets: AssetInput[] = assetRows.map((a) => ({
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
  }));

  const transactions: TransactionInput[] = txRows.map((t) => ({
    id: t.id,
    assetId: t.assetId,
    date: t.date,
    type: t.type as TransactionTypeKey,
    quantity: Number(t.quantity),
    unitPrice: Number(t.unitPrice),
    totalAmount: Number(t.totalAmount),
    notes: null,
  }));

  const todayISO = toISODate(new Date());
  const yesterdayISO = addDaysISO(todayISO, -1);
  const firstTxDate =
    transactions.length > 0 ? toISODate(transactions[0].date) : todayISO;
  const hasUsdAssets = rvAssets.some((a) => a.currency === "USD");

  const quoteAssets: QuoteAssetInput[] = rvAssets.map((a) => ({
    id: a.id,
    ticker: a.ticker,
    assetClass: a.assetClass,
    priceMode: a.priceMode,
    tickerValidationStatus: a.tickerValidationStatus,
  }));

  const dividendAssets: DividendSyncAssetInput[] = rvAssets.map((a) => ({
    ticker: a.ticker,
    assetClass: a.assetClass,
    priceMode: a.priceMode,
  }));

  const onBgComplete = () => invalidateUserFinancialCaches(userId);

  const [quoteResult, marketDivResult, historicalUsdResult, benchmarks] =
    await Promise.all([
      getQuotesForAssets(quoteAssets, {
        forceRefresh,
        deferBackgroundRefresh,
        onBackgroundRefreshComplete: onBgComplete,
      }),
      getMarketDividendsForAssets({
        assets: dividendAssets,
        startDate: firstTxDate,
        endDate: todayISO,
        forceRefresh,
        cacheOnly,
        deferBackgroundRefresh,
        onBackgroundRefreshComplete: onBgComplete,
      }),
      // Fetch historical USDBRL=X only when the user has USD variable-income assets
      hasUsdAssets && firstTxDate <= yesterdayISO
        ? getHistoricalDailyQuotes({
            assets: [], // Always includes USDBRL=X automatically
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
      includeBenchmarks
        ? getFixedIncomeBenchmarks({
            forceRefresh: false,
            deferBackgroundRefresh,
            onBackgroundRefreshComplete: onBgComplete,
          })
        : Promise.resolve(null),
    ]);

  const monthlyGoalBRL =
    userRow?.dividendMonthlyGoalBRL !== null &&
    userRow?.dividendMonthlyGoalBRL !== undefined
      ? Number(userRow.dividendMonthlyGoalBRL)
      : null;

  const data = computeDividendDashboard({
    assets: rvAssets,
    transactions,
    marketEventsBySymbol: marketDivResult.eventsBySymbol,
    syncMetaBySymbol: marketDivResult.syncMetaBySymbol,
    currentQuotes: quoteResult.quotes,
    historicalPrices: historicalUsdResult.prices,
    currentUsdBrl: quoteResult.usdBrl,
    currentUsdBrlUpdatedAt: quoteResult.usdBrlUpdatedAt,
    todayISO,
    monthlyGoalBRL,
    ipcaAnnualPct: benchmarks?.ipca,
  });

  return {
    data,
    refreshedCount:
      quoteResult.refreshedCount +
      marketDivResult.refreshedSymbolsCount +
      historicalUsdResult.fetchedSymbolsCount,
    ...(deferBackgroundRefresh
      ? {
          _staleHints: {
            quoteAssets,
            dividendAssets,
            hasStaleQuotes: quoteResult.hasStaleQuotes,
            hasStaleDividends: marketDivResult.hasStaleDividends,
            hasStaleUsdHistory: historicalUsdResult.hasStaleHistory,
            startDate: firstTxDate,
            yesterdayISO,
            todayISO,
          },
        }
      : {}),
  };
}

function scheduleDividendsBackgroundRefresh(
  userId: string,
  hints: DividendsSnapshotWithHints["_staleHints"]
): void {
  if (
    !hints ||
    (!hints.hasStaleQuotes &&
      !hints.hasStaleDividends &&
      !hints.hasStaleUsdHistory) ||
    inFlightDividendsBgRefresh.has(userId)
  ) {
    return;
  }

  inFlightDividendsBgRefresh.add(userId);
  const scheduled = scheduleBackgroundWork(async () => {
    try {
      const [qCount, dCount, hCount] = await Promise.all([
        hints.hasStaleQuotes
          ? refreshStaleQuotesForAssets(hints.quoteAssets)
          : Promise.resolve(0),
        hints.hasStaleDividends
          ? refreshStaleMarketDividends({
              assets: hints.dividendAssets,
              startDate: hints.startDate,
              endDate: hints.todayISO,
            })
          : Promise.resolve(0),
        hints.hasStaleUsdHistory && hints.startDate <= hints.yesterdayISO
          ? refreshStaleHistoricalDailyQuotes({
              assets: [],
              startDate: hints.startDate,
              endDate: hints.yesterdayISO,
            })
          : Promise.resolve(0),
      ]);
      if (qCount > 0 || dCount > 0 || hCount > 0) {
        invalidateUserFinancialCaches(userId);
      }
    } finally {
      inFlightDividendsBgRefresh.delete(userId);
    }
  });

  if (!scheduled) {
    inFlightDividendsBgRefresh.delete(userId);
  }
}

export async function loadUserDividends(
  userId: string,
  options: { forceRefresh?: boolean } = {}
): Promise<LoadedDividends> {
  const result = await loadDividendsInternal(userId, {
    forceRefresh: options.forceRefresh,
    deferBackgroundRefresh: false,
  });

  if (options.forceRefresh) {
    invalidateUserFinancialCaches(userId);
  }

  return {
    data: result.data,
    refreshedCount: result.refreshedCount,
  };
}

/**
 * Per-user cached dividends loader for /proventos (60s TTL, strictly scoped by userId).
 */
export async function loadCachedUserDividends(
  userId: string
): Promise<LoadedDividends> {
  const snapshot = await runCachedForUser({
    keyPrefix: "user-dividends-v2",
    userId,
    tags: [userDividendsTag(userId)],
    loader: () =>
      loadDividendsInternal(userId, {
        forceRefresh: false,
        deferBackgroundRefresh: true,
        includeBenchmarks: true,
      }),
  });

  scheduleDividendsBackgroundRefresh(userId, snapshot._staleHints);

  return {
    data: snapshot.data,
    refreshedCount: snapshot.refreshedCount,
  };
}

async function loadCachedNonblockingDividends(
  userId: string
): Promise<NonblockingDividendsSnapshot> {
  const snapshot = await runCachedForUser({
    keyPrefix: "user-dividends-nonblocking-v2",
    userId,
    tags: [userDividendsTag(userId)],
    loader: async (): Promise<NonblockingDividendsSnapshot> => {
      const full = await loadDividendsInternal(userId, {
        forceRefresh: false,
        cacheOnly: true,
        deferBackgroundRefresh: true,
        includeBenchmarks: false,
      });
      return {
        homeSummary: buildDividendHomeSummary(full.data),
        assetMetrics: buildAssetDividendMetricsMap(full.data),
        _staleHints: full._staleHints,
      };
    },
  });

  scheduleDividendsBackgroundRefresh(userId, snapshot._staleHints);
  return snapshot;
}

/**
 * Per-user cached compact summary for the Home (/) Dividends widget.
 * Uses cacheOnly=true on cold start so Home SSR never blocks on external dividend fetches;
 * missing symbols hydrate automatically in the background via after().
 */
export async function loadCachedUserDividendsHomeSummary(
  userId: string
): Promise<DividendHomeSummary> {
  const snapshot = await loadCachedNonblockingDividends(userId);
  return snapshot.homeSummary;
}

/**
 * Non-blocking per-user DY 12M / YoC / estimated income map for /carteira expanded rows.
 * Shares the same compact Data Cache entry as Home (user-dividends-nonblocking-v2).
 */
export async function loadCachedUserAssetDividendMetrics(
  userId: string
): Promise<Record<string, AssetDividendMetrics>> {
  const snapshot = await loadCachedNonblockingDividends(userId);
  return snapshot.assetMetrics;
}
