import { prisma } from "@/lib/prisma";
import { scheduleBackgroundWork } from "@/lib/background-work";
import { fetchLayeredDividendsForAsset } from "@/lib/dividends-providers";
import type {
  DividendDataSourceKey,
  DividendEventTypeKey,
  MarketDividendEvent,
} from "@/lib/domain/dividends";
import { addDaysISO } from "@/lib/domain/evolution";
import {
  type AssetClassKey,
  type CurrencyCode,
  type VariableIncomeClassKey,
  getYahooSymbol,
  isVariableIncomeClass,
} from "@/lib/domain/types";

const SYNC_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 hours
const CONCURRENCY_LIMIT = 4;

export interface DividendSyncAssetInput {
  ticker: string;
  assetClass: AssetClassKey;
  priceMode: string;
}

export interface MarketDividendsResult {
  eventsBySymbol: Record<string, MarketDividendEvent[]>;
  syncMetaBySymbol: Record<
    string,
    { primarySource: DividendDataSourceKey | null; updatedAt: string | null }
  >;
  refreshedSymbolsCount: number;
  hasStaleDividends: boolean;
}

interface SyncJob {
  symbol: string;
  ticker: string;
  assetClass: VariableIncomeClassKey;
  fromISO: string;
  toISO: string;
}

function collectEligibleDividendAssets(
  assets: DividendSyncAssetInput[]
): Array<{
  symbol: string;
  ticker: string;
  assetClass: VariableIncomeClassKey;
}> {
  const bySymbol = new Map<
    string,
    { symbol: string; ticker: string; assetClass: VariableIncomeClassKey }
  >();
  for (const a of assets) {
    if (!isVariableIncomeClass(a.assetClass)) continue;
    if (a.priceMode === "MANUAL") continue;
    const symbol = getYahooSymbol(a.ticker, a.assetClass);
    if (!symbol) continue;
    if (!bySymbol.has(symbol)) {
      bySymbol.set(symbol, {
        symbol,
        ticker: a.ticker,
        assetClass: a.assetClass,
      });
    }
  }
  return Array.from(bySymbol.values());
}

async function persistProviderResult(params: {
  symbol: string;
  fromISO: string;
  toISO: string;
  primarySource: DividendDataSourceKey | null;
  events: MarketDividendEvent[];
  fetchedSources: DividendDataSourceKey[];
  error: string | null;
}): Promise<boolean> {
  const {
    symbol,
    fromISO,
    toISO,
    primarySource,
    events,
    fetchedSources,
    error,
  } = params;

  if (fetchedSources.length === 0) {
    await prisma.dividendSync.upsert({
      where: { symbol },
      update: {
        lastError: error ?? "Provedores indisponíveis",
        updatedAt: new Date(),
      },
      create: {
        symbol,
        primarySource: null,
        coveredFrom: fromISO,
        coveredTo: toISO,
        lastError: error ?? "Provedores indisponíveis",
      },
    });
    return false;
  }

  await prisma.$transaction(async (tx) => {
    // Replace cached rows only for sources that succeeded in this sync
    await tx.dividendEventCache.deleteMany({
      where: {
        symbol,
        source: { in: fetchedSources },
      },
    });

    if (events.length > 0) {
      await tx.dividendEventCache.createMany({
        data: events.map((ev) => ({
          symbol: ev.symbol,
          eventKey: ev.eventKey,
          exDate: ev.exDate,
          dataCom: ev.dataCom,
          paymentDate: ev.paymentDate,
          eventType: ev.eventType,
          amountPerShare: ev.amountPerShare,
          currency: ev.currency,
          source: ev.source,
          relatedTo: ev.relatedTo ?? null,
          isSplitAdjusted: Boolean(ev.isSplitAdjusted),
        })),
        skipDuplicates: true,
      });
    }

    await tx.dividendSync.upsert({
      where: { symbol },
      update: {
        primarySource,
        coveredFrom: fromISO,
        coveredTo: toISO,
        lastError: null,
      },
      create: {
        symbol,
        primarySource,
        coveredFrom: fromISO,
        coveredTo: toISO,
        lastError: null,
      },
    });
  });

  return true;
}

async function executeDividendSyncJobs(jobs: SyncJob[]): Promise<number> {
  if (jobs.length === 0) return 0;
  let refreshedCount = 0;

  for (let i = 0; i < jobs.length; i += CONCURRENCY_LIMIT) {
    const chunk = jobs.slice(i, i + CONCURRENCY_LIMIT);
    const settled = await Promise.allSettled(
      chunk.map(async (job) => {
        const providerRes = await fetchLayeredDividendsForAsset({
          ticker: job.ticker,
          assetClass: job.assetClass,
          fromISO: job.fromISO,
          toISO: job.toISO,
        });
        return persistProviderResult({
          symbol: job.symbol,
          fromISO: job.fromISO,
          toISO: job.toISO,
          primarySource: providerRes.primarySource,
          events: providerRes.events,
          fetchedSources: providerRes.fetchedSources,
          error: providerRes.error,
        });
      })
    );

    for (const r of settled) {
      if (r.status === "fulfilled" && r.value) {
        refreshedCount++;
      }
    }
  }

  return refreshedCount;
}

/** Lean column projection consumed by mapRowsToEventsBySymbol (omits updatedAt). */
const DIVIDEND_EVENT_ROW_SELECT = {
  id: true,
  symbol: true,
  eventKey: true,
  exDate: true,
  dataCom: true,
  paymentDate: true,
  eventType: true,
  amountPerShare: true,
  currency: true,
  source: true,
  relatedTo: true,
  isSplitAdjusted: true,
} as const;

function mapRowsToEventsBySymbol(
  rows: Array<{
    id: string;
    symbol: string;
    eventKey: string;
    exDate: string;
    dataCom: string | null;
    paymentDate: string | null;
    eventType: string;
    amountPerShare: unknown;
    currency: string;
    source: string;
    relatedTo: string | null;
    isSplitAdjusted: boolean;
  }>
): Record<string, MarketDividendEvent[]> {
  const bySymbol: Record<string, MarketDividendEvent[]> = {};
  for (const r of rows) {
    const list = bySymbol[r.symbol] ?? (bySymbol[r.symbol] = []);
    list.push({
      id: r.id,
      symbol: r.symbol,
      eventKey: r.eventKey,
      exDate: r.exDate,
      dataCom: r.dataCom,
      paymentDate: r.paymentDate,
      eventType: r.eventType as DividendEventTypeKey,
      amountPerShare: Number(r.amountPerShare),
      currency: r.currency as CurrencyCode,
      source: r.source as DividendDataSourceKey,
      relatedTo: r.relatedTo,
      isSplitAdjusted: r.isSplitAdjusted,
    });
  }
  return bySymbol;
}

/**
 * Loads shared market dividend events from Postgres with SWR background refresh.
 * - Normal navigation: serves cached events immediately and refreshes stale symbols (>12h) via `after()`.
 * - Cold misses: fetches synchronously unless `cacheOnly` is true (used by `/carteira` for zero latency).
 * - Explicit `?refresh=1`: fetches all symbols synchronously.
 */
export async function getMarketDividendsForAssets(params: {
  assets: DividendSyncAssetInput[];
  startDate: string; // "YYYY-MM-DD"
  endDate: string; // "YYYY-MM-DD"
  forceRefresh?: boolean;
  cacheOnly?: boolean;
  deferBackgroundRefresh?: boolean;
  onBackgroundRefreshComplete?: () => void;
}): Promise<MarketDividendsResult> {
  const {
    assets,
    startDate,
    endDate,
    forceRefresh = false,
    cacheOnly = false,
    deferBackgroundRefresh = false,
    onBackgroundRefreshComplete,
  } = params;

  const eligible = collectEligibleDividendAssets(assets);
  if (eligible.length === 0) {
    return {
      eventsBySymbol: {},
      syncMetaBySymbol: {},
      refreshedSymbolsCount: 0,
      hasStaleDividends: false,
    };
  }

  // Always request at least 3 years of history so seasonality & 12M DPA are populated even for recent buyers
  const threeYearsAgo = addDaysISO(endDate, -1095);
  const effectiveStart = startDate < threeYearsAgo ? startDate : threeYearsAgo;
  const symbolList = eligible.map((e) => e.symbol);

  const [syncRows, initialCachedRows] = await Promise.all([
    prisma.dividendSync.findMany({
      where: { symbol: { in: symbolList } },
    }),
    prisma.dividendEventCache.findMany({
      where: {
        symbol: { in: symbolList },
        exDate: { gte: effectiveStart },
      },
      select: DIVIDEND_EVENT_ROW_SELECT,
    }),
  ]);

  const now = Date.now();
  const syncMap = new Map(syncRows.map((r) => [r.symbol, r]));
  const syncJobs: SyncJob[] = [];
  const bgJobs: SyncJob[] = [];

  for (const item of eligible) {
    const sync = syncMap.get(item.symbol);
    const job: SyncJob = {
      symbol: item.symbol,
      ticker: item.ticker,
      assetClass: item.assetClass,
      fromISO:
        sync && sync.coveredFrom < effectiveStart
          ? sync.coveredFrom
          : effectiveStart,
      toISO: endDate,
    };

    if (forceRefresh) {
      syncJobs.push(job);
      continue;
    }

    if (!sync) {
      if (cacheOnly) {
        bgJobs.push(job);
      } else {
        syncJobs.push(job);
      }
      continue;
    }

    const isExpired = now - sync.updatedAt.getTime() > SYNC_COOLDOWN_MS;
    const needsEarlierRange = effectiveStart < sync.coveredFrom;
    if (isExpired || needsEarlierRange) {
      bgJobs.push(job);
    }
  }

  const refreshedSymbolsCount = await executeDividendSyncJobs(syncJobs);

  const [finalSyncRows, finalEventRows] =
    refreshedSymbolsCount > 0
      ? await Promise.all([
          prisma.dividendSync.findMany({
            where: { symbol: { in: symbolList } },
          }),
          prisma.dividendEventCache.findMany({
            where: {
              symbol: { in: symbolList },
              exDate: { gte: effectiveStart },
            },
            select: DIVIDEND_EVENT_ROW_SELECT,
          }),
        ])
      : [syncRows, initialCachedRows];

  const hasStaleDividends = bgJobs.length > 0;
  if (hasStaleDividends && !deferBackgroundRefresh) {
    scheduleBackgroundWork(async () => {
      const count = await executeDividendSyncJobs(bgJobs);
      if (count > 0) {
        onBackgroundRefreshComplete?.();
      }
    });
  }

  const syncMetaBySymbol: MarketDividendsResult["syncMetaBySymbol"] = {};
  for (const row of finalSyncRows) {
    syncMetaBySymbol[row.symbol] = {
      primarySource: (row.primarySource as DividendDataSourceKey | null) ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  return {
    eventsBySymbol: mapRowsToEventsBySymbol(finalEventRows),
    syncMetaBySymbol,
    refreshedSymbolsCount,
    hasStaleDividends,
  };
}

/**
 * Refreshes stale or missing market dividend caches in the background without blocking SSR.
 */
export async function refreshStaleMarketDividends(params: {
  assets: DividendSyncAssetInput[];
  startDate: string;
  endDate: string;
}): Promise<number> {
  const { assets, startDate, endDate } = params;
  const eligible = collectEligibleDividendAssets(assets);
  if (eligible.length === 0) return 0;

  const threeYearsAgo = addDaysISO(endDate, -1095);
  const effectiveStart = startDate < threeYearsAgo ? startDate : threeYearsAgo;
  const symbolList = eligible.map((e) => e.symbol);

  const syncRows = await prisma.dividendSync.findMany({
    where: { symbol: { in: symbolList } },
  });
  const syncMap = new Map(syncRows.map((r) => [r.symbol, r]));
  const now = Date.now();

  const jobs: SyncJob[] = [];
  for (const item of eligible) {
    const sync = syncMap.get(item.symbol);
    if (
      !sync ||
      now - sync.updatedAt.getTime() > SYNC_COOLDOWN_MS ||
      effectiveStart < sync.coveredFrom
    ) {
      jobs.push({
        symbol: item.symbol,
        ticker: item.ticker,
        assetClass: item.assetClass,
        fromISO:
          sync && sync.coveredFrom < effectiveStart
            ? sync.coveredFrom
            : effectiveStart,
        toISO: endDate,
      });
    }
  }

  return executeDividendSyncJobs(jobs);
}
