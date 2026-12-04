import { prisma } from "@/lib/prisma";
import { scheduleBackgroundWork } from "@/lib/background-work";
import {
  type CvmQuotaRow,
  fetchCvmInfDiarioForPeriod,
} from "@/lib/cvm-funds-provider";
import {
  type FundSyncMeta,
  type PensionPriceModeKey,
  buildFundKey,
  isValidCnpj,
  normalizeCnpj,
} from "@/lib/domain/pension";

const SYNC_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 hours (CVM publishes Mon-Sat 08:00 BRT)
const MAX_PERIODS_PER_SYNC = 4; // Keep serverless execution fast on Vercel
const MONTHLY_ARCHIVE_START_YEAR = 2021;

export interface FundSyncTarget {
  cnpj: string;
  subClassId: string;
  fundName?: string | null;
  priceMode: PensionPriceModeKey;
  earliestDateISO: string | null;
  movementMonths: string[]; // "YYYY-MM"
}

export interface FundQuotasResult {
  quotasByFundKey: Record<string, Record<string, number>>;
  syncMetaByFundKey: Record<string, FundSyncMeta>;
  refreshedPeriodsCount: number;
  hasStaleQuotas: boolean;
  pendingBackfillMonthsCount: number;
}

function toPeriodCode(year: number, month: number): string {
  if (year < MONTHLY_ARCHIVE_START_YEAR) {
    return String(year);
  }
  return `${year}${String(month).padStart(2, "0")}`;
}

function listPeriodsBetween(fromISO: string, toISO: string): string[] {
  const fromY = Number(fromISO.slice(0, 4));
  const fromM = Number(fromISO.slice(5, 7));
  const toY = Number(toISO.slice(0, 4));
  const toM = Number(toISO.slice(5, 7));

  if (!fromY || !toY || fromISO > toISO) return [];

  const periods: string[] = [];
  const seen = new Set<string>();

  // Walk in reverse chronological order so recent months are always prioritized
  const startIdx = fromY * 12 + (fromM - 1);
  const endIdx = toY * 12 + (toM - 1);

  for (let idx = endIdx; idx >= startIdx; idx--) {
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    const code = toPeriodCode(y, m);
    if (!seen.has(code)) {
      seen.add(code);
      periods.push(code);
    }
  }

  return periods;
}

function getPeriodDateBounds(period: string): { start: string; end: string } {
  if (period.length === 4) {
    return { start: `${period}-01-01`, end: `${period}-12-31` };
  }
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(4, 6));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ym = `${period.slice(0, 4)}-${period.slice(4, 6)}`;
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

function collectEligibleFunds(
  targets: readonly FundSyncTarget[]
): Array<{
  fundKey: string;
  cnpj: string;
  subClassId: string;
  fundName: string | null;
  earliestDateISO: string | null;
  movementMonths: Set<string>;
}> {
  const map = new Map<
    string,
    {
      fundKey: string;
      cnpj: string;
      subClassId: string;
      fundName: string | null;
      earliestDateISO: string | null;
      movementMonths: Set<string>;
    }
  >();

  for (const t of targets) {
    if (t.priceMode !== "AUTO_CVM") continue;
    const cnpj = normalizeCnpj(t.cnpj);
    if (!isValidCnpj(cnpj)) continue;
    const subClassId = (t.subClassId ?? "").trim();
    const fundKey = buildFundKey(cnpj, subClassId);

    const existing = map.get(fundKey);
    if (!existing) {
      map.set(fundKey, {
        fundKey,
        cnpj,
        subClassId,
        fundName: t.fundName ?? null,
        earliestDateISO: t.earliestDateISO,
        movementMonths: new Set(t.movementMonths),
      });
    } else {
      if (
        t.earliestDateISO &&
        (!existing.earliestDateISO || t.earliestDateISO < existing.earliestDateISO)
      ) {
        existing.earliestDateISO = t.earliestDateISO;
      }
      if (!existing.fundName && t.fundName) {
        existing.fundName = t.fundName;
      }
      for (const ym of t.movementMonths) {
        existing.movementMonths.add(ym);
      }
    }
  }

  return Array.from(map.values());
}

interface SyncPlan {
  periodsToFetch: string[];
  totalPendingPeriods: number;
  isColdMiss: boolean;
  hasStale: boolean;
  targetCnpjs: Set<string>;
  fundsByCnpj: Map<
    string,
    Array<{
      fundKey: string;
      cnpj: string;
      subClassId: string;
      fundName: string | null;
    }>
  >;
}

function buildSyncPlan(params: {
  funds: ReturnType<typeof collectEligibleFunds>;
  syncRowsByKey: Map<
    string,
    {
      cnpj: string;
      subClassId: string;
      fundName: string | null;
      latestDate: string | null;
      latestQuota: number | null;
      coveredFrom: string;
      coveredTo: string;
      lastError: string | null;
      updatedAt: Date;
    }
  >;
  cachedDatesByFundKey: Map<string, Set<string>>;
  todayISO: string;
  forceRefresh: boolean;
}): SyncPlan {
  const { funds, syncRowsByKey, cachedDatesByFundKey, todayISO, forceRefresh } =
    params;

  const nowMs = Date.now();
  const todayYear = Number(todayISO.slice(0, 4));
  const todayMonth = Number(todayISO.slice(5, 7));
  const todayDay = Number(todayISO.slice(8, 10));
  const currPeriod = toPeriodCode(todayYear, todayMonth);
  const prevY = todayMonth === 1 ? todayYear - 1 : todayYear;
  const prevM = todayMonth === 1 ? 12 : todayMonth - 1;
  const prevPeriod = toPeriodCode(prevY, prevM);

  const priority1: string[] = [];
  const priority2: string[] = [];
  const priority3: string[] = [];

  const p1Set = new Set<string>();
  const p2Set = new Set<string>();
  const p3Set = new Set<string>();

  let isColdMiss = false;
  let hasStale = false;

  const targetCnpjs = new Set<string>();
  const fundsByCnpj = new Map<
    string,
    Array<{
      fundKey: string;
      cnpj: string;
      subClassId: string;
      fundName: string | null;
    }>
  >();

  for (const fund of funds) {
    targetCnpjs.add(fund.cnpj);
    const list = fundsByCnpj.get(fund.cnpj) ?? [];
    list.push({
      fundKey: fund.fundKey,
      cnpj: fund.cnpj,
      subClassId: fund.subClassId,
      fundName: fund.fundName,
    });
    fundsByCnpj.set(fund.cnpj, list);

    const syncRow = syncRowsByKey.get(fund.fundKey);
    const cachedDates = cachedDatesByFundKey.get(fund.fundKey) ?? new Set<string>();
    const isRowCold = !syncRow || cachedDates.size === 0;
    const isRowStale =
      !syncRow || nowMs - syncRow.updatedAt.getTime() >= SYNC_COOLDOWN_MS;

    if (isRowCold) isColdMiss = true;
    if (isRowStale) hasStale = true;

    // Priority 1: current month (and previous month early in month or on cold/missing latest)
    if (forceRefresh || isRowCold || isRowStale) {
      if (!p1Set.has(currPeriod)) {
        p1Set.add(currPeriod);
        priority1.push(currPeriod);
      }
      if (
        todayDay <= 7 ||
        isRowCold ||
        !syncRow?.latestDate ||
        syncRow.latestDate < `${todayISO.slice(0, 7)}-01`
      ) {
        if (!p1Set.has(prevPeriod)) {
          p1Set.add(prevPeriod);
          priority1.push(prevPeriod);
        }
      }
    }

    // Priority 2: months with actual user movement dates not yet present in cache
    const cachedMonths = new Set<string>();
    for (const d of cachedDates) {
      cachedMonths.add(d.slice(0, 7));
    }
    for (const ym of fund.movementMonths) {
      if (cachedMonths.has(ym)) continue;
      const y = Number(ym.slice(0, 4));
      const m = Number(ym.slice(5, 7));
      if (!y || !m) continue;
      const code = toPeriodCode(y, m);
      if (!p1Set.has(code) && !p2Set.has(code)) {
        p2Set.add(code);
        priority2.push(code);
        hasStale = true;
      }
    }

    // Priority 3: reverse chronological backfill from earliest movement to todayISO
    if (fund.earliestDateISO && fund.earliestDateISO <= todayISO) {
      const allNeeded = listPeriodsBetween(fund.earliestDateISO, todayISO);
      for (const code of allNeeded) {
        if (p1Set.has(code) || p2Set.has(code) || p3Set.has(code)) continue;
        const bounds = getPeriodDateBounds(code);
        const alreadyCovered =
          syncRow &&
          syncRow.coveredFrom <= bounds.start &&
          syncRow.coveredTo >= bounds.end &&
          !isRowCold;
        if (!alreadyCovered) {
          p3Set.add(code);
          priority3.push(code);
          hasStale = true;
        }
      }
    }
  }

  priority2.sort((a, b) => b.localeCompare(a));

  const orderedAll = [...priority1, ...priority2, ...priority3];
  const periodsToFetch = orderedAll.slice(0, MAX_PERIODS_PER_SYNC);

  return {
    periodsToFetch,
    totalPendingPeriods: orderedAll.length,
    isColdMiss,
    hasStale,
    targetCnpjs,
    fundsByCnpj,
  };
}

async function persistCvmPeriods(params: {
  plan: SyncPlan;
  todayISO: string;
}): Promise<number> {
  const { plan } = params;
  if (plan.periodsToFetch.length === 0 || plan.targetCnpjs.size === 0) return 0;

  let refreshedPeriodsCount = 0;
  const rowsByFundKey = new Map<string, CvmQuotaRow[]>();
  const coveredRangesByFundKey = new Map<
    string,
    { minDate: string; maxDate: string }
  >();
  let lastError: string | null = null;

  for (const period of plan.periodsToFetch) {
    try {
      const { rows, notFound } = await fetchCvmInfDiarioForPeriod(
        period,
        plan.targetCnpjs
      );
      if (notFound) continue;
      refreshedPeriodsCount++;

      const bounds = getPeriodDateBounds(period);
      for (const fundList of plan.fundsByCnpj.values()) {
        for (const fund of fundList) {
          const existing = coveredRangesByFundKey.get(fund.fundKey);
          if (!existing) {
            coveredRangesByFundKey.set(fund.fundKey, {
              minDate: bounds.start,
              maxDate: bounds.end,
            });
          } else {
            if (bounds.start < existing.minDate) existing.minDate = bounds.start;
            if (bounds.end > existing.maxDate) existing.maxDate = bounds.end;
          }
        }
      }

      for (const row of rows) {
        const fundsForCnpj = plan.fundsByCnpj.get(row.cnpj) ?? [];
        for (const fund of fundsForCnpj) {
          // Match exact subClassId when configured, or default "" / first available
          const matchesSub =
            fund.subClassId === row.subClassId ||
            (fund.subClassId === "" && row.subClassId === "");
          if (!matchesSub) continue;

          const arr = rowsByFundKey.get(fund.fundKey) ?? [];
          arr.push(row);
          rowsByFundKey.set(fund.fundKey, arr);
        }
      }
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : "Erro ao consultar CVM";
    }
  }

  // Persist rows and update FundQuotaSync metadata
  const allFunds = Array.from(plan.fundsByCnpj.values()).flat();
  if (allFunds.length === 0) return refreshedPeriodsCount;

  const existingSyncRows = await prisma.fundQuotaSync.findMany({
    where: {
      cnpj: { in: Array.from(plan.targetCnpjs) },
    },
  });
  const existingSyncMap = new Map(
    existingSyncRows.map((r) => [buildFundKey(r.cnpj, r.subClassId), r])
  );

  for (const fund of allFunds) {
    const newRows = rowsByFundKey.get(fund.fundKey) ?? [];
    const range = coveredRangesByFundKey.get(fund.fundKey);
    const existingSync = existingSyncMap.get(fund.fundKey);

    if (newRows.length > 0) {
      // Deduplicate by date (latest occurrence wins)
      const dedupByDate = new Map<string, CvmQuotaRow>();
      for (const r of newRows) {
        dedupByDate.set(r.date, r);
      }
      const uniqueRows = Array.from(dedupByDate.values());
      const dates = uniqueRows.map((r) => r.date);

      await prisma.$transaction(async (tx) => {
        // Replace existing cached rows for these dates to reflect any CVM resubmissions
        await tx.fundQuotaCache.deleteMany({
          where: {
            cnpj: fund.cnpj,
            subClassId: fund.subClassId,
            date: { in: dates },
          },
        });

        await tx.fundQuotaCache.createMany({
          data: uniqueRows.map((r) => ({
            cnpj: r.cnpj,
            subClassId: r.subClassId,
            date: r.date,
            quotaValue: r.quotaValue,
            netWorth: r.netWorth,
          })),
          skipDuplicates: true,
        });
      });
    }

    // Determine latest cached quota from DB after write
    const latestCached = await prisma.fundQuotaCache.findFirst({
      where: { cnpj: fund.cnpj, subClassId: fund.subClassId },
      orderBy: { date: "desc" },
      select: { date: true, quotaValue: true },
    });

    const nextCoveredFrom =
      range && existingSync
        ? range.minDate < existingSync.coveredFrom
          ? range.minDate
          : existingSync.coveredFrom
        : range?.minDate ?? existingSync?.coveredFrom ?? params.todayISO;
    const nextCoveredTo =
      range && existingSync
        ? range.maxDate > existingSync.coveredTo
          ? range.maxDate
          : existingSync.coveredTo
        : range?.maxDate ?? existingSync?.coveredTo ?? params.todayISO;

    await prisma.fundQuotaSync.upsert({
      where: {
        cnpj_subClassId: {
          cnpj: fund.cnpj,
          subClassId: fund.subClassId,
        },
      },
      update: {
        fundName: existingSync?.fundName ?? fund.fundName ?? null,
        latestDate: latestCached?.date ?? existingSync?.latestDate ?? null,
        latestQuota: latestCached?.quotaValue ?? existingSync?.latestQuota ?? null,
        coveredFrom: nextCoveredFrom,
        coveredTo: nextCoveredTo,
        lastError: refreshedPeriodsCount > 0 ? null : lastError,
        updatedAt: new Date(),
      },
      create: {
        cnpj: fund.cnpj,
        subClassId: fund.subClassId,
        fundName: fund.fundName ?? null,
        latestDate: latestCached?.date ?? null,
        latestQuota: latestCached?.quotaValue ?? null,
        coveredFrom: nextCoveredFrom,
        coveredTo: nextCoveredTo,
        lastError: refreshedPeriodsCount > 0 ? null : lastError,
      },
    });
  }

  return refreshedPeriodsCount;
}

/**
 * Loads daily CVM quotas for all AUTO_CVM pension funds from shared Postgres cache,
 * performing bounded synchronous fetch on cold misses or explicit refresh, and SWR otherwise.
 */
export async function getFundQuotasForPlans(params: {
  targets: readonly FundSyncTarget[];
  todayISO: string;
  forceRefresh?: boolean;
  syncStaleNow?: boolean;
  cacheOnly?: boolean;
  deferBackgroundRefresh?: boolean;
  onBackgroundRefreshComplete?: () => void;
}): Promise<FundQuotasResult> {
  const {
    targets,
    todayISO,
    forceRefresh = false,
    syncStaleNow = false,
    cacheOnly = false,
    deferBackgroundRefresh = false,
    onBackgroundRefreshComplete,
  } = params;

  const funds = collectEligibleFunds(targets);
  if (funds.length === 0) {
    return {
      quotasByFundKey: {},
      syncMetaByFundKey: {},
      refreshedPeriodsCount: 0,
      hasStaleQuotas: false,
      pendingBackfillMonthsCount: 0,
    };
  }

  const uniqueCnpjs = Array.from(new Set(funds.map((f) => f.cnpj)));
  const minEarliestDateISO = funds.reduce<string | null>((min, f) => {
    if (!f.earliestDateISO) return min;
    return !min || f.earliestDateISO < min ? f.earliestDateISO : min;
  }, null);

  const readCacheState = async () => {
    const [syncRows, quotaRows] = await Promise.all([
      prisma.fundQuotaSync.findMany({
        where: { cnpj: { in: uniqueCnpjs } },
      }),
      prisma.fundQuotaCache.findMany({
        where: {
          cnpj: { in: uniqueCnpjs },
          ...(minEarliestDateISO ? { date: { gte: minEarliestDateISO } } : {}),
        },
        select: {
          cnpj: true,
          subClassId: true,
          date: true,
          quotaValue: true,
        },
        orderBy: { date: "asc" },
      }),
    ]);

    const syncRowsByKey = new Map(
      syncRows.map((r) => [
        buildFundKey(r.cnpj, r.subClassId),
        {
          cnpj: r.cnpj,
          subClassId: r.subClassId,
          fundName: r.fundName,
          latestDate: r.latestDate,
          latestQuota: r.latestQuota !== null ? Number(r.latestQuota) : null,
          coveredFrom: r.coveredFrom,
          coveredTo: r.coveredTo,
          lastError: r.lastError,
          updatedAt: r.updatedAt,
        },
      ])
    );

    const quotasByFundKey: Record<string, Record<string, number>> = {};
    const cachedDatesByFundKey = new Map<string, Set<string>>();

    for (const q of quotaRows) {
      const fk = buildFundKey(q.cnpj, q.subClassId);
      if (!quotasByFundKey[fk]) quotasByFundKey[fk] = {};
      quotasByFundKey[fk][q.date] = Number(q.quotaValue);

      let set = cachedDatesByFundKey.get(fk);
      if (!set) {
        set = new Set<string>();
        cachedDatesByFundKey.set(fk, set);
      }
      set.add(q.date);
    }

    return { syncRowsByKey, quotasByFundKey, cachedDatesByFundKey };
  };

  let state = await readCacheState();
  const plan = buildSyncPlan({
    funds,
    syncRowsByKey: state.syncRowsByKey,
    cachedDatesByFundKey: state.cachedDatesByFundKey,
    todayISO,
    forceRefresh,
  });

  let refreshedPeriodsCount = 0;

  if (!cacheOnly && plan.periodsToFetch.length > 0) {
    if (forceRefresh || syncStaleNow || plan.isColdMiss) {
      refreshedPeriodsCount = await persistCvmPeriods({ plan, todayISO });
      if (refreshedPeriodsCount > 0) {
        state = await readCacheState();
      }
    } else if (!deferBackgroundRefresh) {
      scheduleBackgroundWork(async () => {
        const count = await persistCvmPeriods({ plan, todayISO });
        if (count > 0 && onBackgroundRefreshComplete) {
          onBackgroundRefreshComplete();
        }
      });
    }
  }

  const syncMetaByFundKey: Record<string, FundSyncMeta> = {};
  for (const fund of funds) {
    const row = state.syncRowsByKey.get(fund.fundKey);
    syncMetaByFundKey[fund.fundKey] = {
      cnpj: fund.cnpj,
      subClassId: fund.subClassId,
      fundName: row?.fundName ?? fund.fundName ?? null,
      latestDate: row?.latestDate ?? null,
      latestQuota: row?.latestQuota ?? null,
      coveredFrom: row?.coveredFrom ?? null,
      coveredTo: row?.coveredTo ?? null,
      lastError: row?.lastError ?? null,
      updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    };
  }

  const remainingAfterSync = Math.max(
    0,
    plan.totalPendingPeriods - refreshedPeriodsCount
  );

  return {
    quotasByFundKey: state.quotasByFundKey,
    syncMetaByFundKey,
    refreshedPeriodsCount,
    hasStaleQuotas:
      plan.hasStale && refreshedPeriodsCount < plan.totalPendingPeriods,
    pendingBackfillMonthsCount: remainingAfterSync,
  };
}

/**
 * Background SWR helper invoked by pension-loader / evolution-loader outside unstable_cache.
 * Uses `forceRefresh: false, syncStaleNow: true` so fresh funds within the 12h cooldown
 * are skipped instead of re-downloading ~15MB CVM ZIPs.
 */
export async function refreshStaleFundQuotas(params: {
  targets: readonly FundSyncTarget[];
  todayISO: string;
}): Promise<number> {
  const result = await getFundQuotasForPlans({
    targets: params.targets,
    todayISO: params.todayISO,
    forceRefresh: false,
    syncStaleNow: true,
    cacheOnly: false,
    deferBackgroundRefresh: true,
  });
  return result.refreshedPeriodsCount;
}
