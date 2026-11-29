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
  isVariableIncomeClass,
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

const inFlightDividendsBgRefresh = new Set<string>();

async function loadDividendsInternal(
  userId: string,
  options: {
    forceRefresh?: boolean;
    cacheOnly?: boolean;
    deferBackgroundRefresh?: boolean;
  } = {}
): Promise<DividendsSnapshotWithHints> {
  const {
    forceRefresh = false,
    cacheOnly = false,
    deferBackgroundRefresh = false,
  } = options;

  const [userRow, assetRows, txRows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { dividendMonthlyGoalBRL: true },
    }),
    prisma.asset.findMany({
      where: { userId },
      orderBy: [{ assetClass: "asc" }, { ticker: "asc" }],
    }),
    prisma.transaction.findMany({
      where: { userId },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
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
  }));

  const rvAssets = assets.filter((a) => isVariableIncomeClass(a.assetClass));
  const rvAssetIds = new Set(rvAssets.map((a) => a.id));

  const transactions: TransactionInput[] = txRows
    .filter((t) => rvAssetIds.has(t.assetId))
    .map((t) => ({
      id: t.id,
      assetId: t.assetId,
      date: t.date,
      type: t.type as TransactionTypeKey,
      quantity: Number(t.quantity),
      unitPrice: Number(t.unitPrice),
      totalAmount: Number(t.totalAmount),
      notes: t.notes,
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
      getFixedIncomeBenchmarks({
        forceRefresh: false,
        deferBackgroundRefresh,
        onBackgroundRefreshComplete: onBgComplete,
      }),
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
    ipcaAnnualPct: benchmarks.ipca,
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
    keyPrefix: "user-dividends",
    userId,
    tags: [userDividendsTag(userId)],
    loader: () =>
      loadDividendsInternal(userId, {
        forceRefresh: false,
        deferBackgroundRefresh: true,
      }),
  });

  scheduleDividendsBackgroundRefresh(userId, snapshot._staleHints);

  return {
    data: snapshot.data,
    refreshedCount: snapshot.refreshedCount,
  };
}

/**
 * Per-user cached compact summary for the Home (/) Dividends widget.
 * Uses cacheOnly=true on cold start so Home SSR never blocks on 28 external dividend fetches;
 * missing symbols hydrate automatically in the background via after().
 */
export async function loadCachedUserDividendsHomeSummary(
  userId: string
): Promise<DividendHomeSummary> {
  const snapshot = await runCachedForUser({
    keyPrefix: "user-dividends-home",
    userId,
    tags: [userDividendsTag(userId)],
    loader: () =>
      loadDividendsInternal(userId, {
        forceRefresh: false,
        cacheOnly: true,
        deferBackgroundRefresh: true,
      }),
  });

  scheduleDividendsBackgroundRefresh(userId, snapshot._staleHints);

  return buildDividendHomeSummary(snapshot.data);
}

/**
 * Non-blocking per-user DY 12M / YoC / estimated income map for /carteira expanded rows.
 * Never blocks /carteira SSR on external dividend sync; hydrates cold/stale symbols via after().
 */
export async function loadCachedUserAssetDividendMetrics(
  userId: string
): Promise<Record<string, AssetDividendMetrics>> {
  const snapshot = await runCachedForUser({
    keyPrefix: "user-dividends-carteira",
    userId,
    tags: [userDividendsTag(userId)],
    loader: () =>
      loadDividendsInternal(userId, {
        forceRefresh: false,
        cacheOnly: true,
        deferBackgroundRefresh: true,
      }),
  });

  scheduleDividendsBackgroundRefresh(userId, snapshot._staleHints);

  return buildAssetDividendMetricsMap(snapshot.data);
}
