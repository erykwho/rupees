import { prisma } from "@/lib/prisma";
import {
  type PendingLaunchAssetOption,
  type PendingLaunchSavingsGoalOption,
  type PendingLaunchSavingsVehicleOption,
  type PendingLaunchSourceKey,
  type PendingLaunchesCounts,
  type PendingLaunchesPageData,
  type PendingSavingsModeKey,
  type PendingSavingsMovementDTO,
  type PendingTransactionDTO,
} from "@/lib/domain/pending-launches";
import {
  type AssetClassKey,
  type CurrencyCode,
  type FixedIncomeIndexKey,
  type TransactionTypeKey,
  getYahooSymbol,
} from "@/lib/domain/types";
import {
  DEFAULT_USER_CACHE_TTL_SECONDS,
  runCachedForUser,
  userPendingLaunchesTag,
} from "@/lib/server-cache";

export async function loadUserPendingLaunchesCounts(
  userId: string
): Promise<PendingLaunchesCounts> {
  const [longTerm, savings] = await Promise.all([
    prisma.pendingTransaction.count({ where: { userId } }),
    prisma.pendingSavingsMovement.count({ where: { userId } }),
  ]);

  return {
    total: longTerm + savings,
    longTerm,
    savings,
  };
}

export async function loadCachedUserPendingLaunchesCounts(
  userId: string
): Promise<PendingLaunchesCounts> {
  return runCachedForUser({
    keyPrefix: "user-pending-counts-v1",
    userId,
    tags: [userPendingLaunchesTag(userId)],
    revalidateSeconds: DEFAULT_USER_CACHE_TTL_SECONDS,
    loader: () => loadUserPendingLaunchesCounts(userId),
  });
}

export async function loadUserPendingLaunchesList(
  userId: string,
  options?: { pillar?: "LONG_TERM" | "SAVINGS" }
): Promise<{
  counts: PendingLaunchesCounts;
  longTermItems: PendingTransactionDTO[];
  savingsItems: PendingSavingsMovementDTO[];
}> {
  const includeLongTerm = !options?.pillar || options.pillar === "LONG_TERM";
  const includeSavings = !options?.pillar || options.pillar === "SAVINGS";

  const [pendingTxs, pendingSavings, longTermCount, savingsCount] =
    await Promise.all([
      includeLongTerm
        ? prisma.pendingTransaction.findMany({
            where: { userId },
            include: {
              asset: {
                select: {
                  id: true,
                  ticker: true,
                  assetClass: true,
                  currency: true,
                  sector: true,
                  priceMode: true,
                  manualPrice: true,
                  fixedIncomeIndex: true,
                  fixedIncomeRate: true,
                },
              },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          })
        : Promise.resolve([]),
      includeSavings
        ? prisma.pendingSavingsMovement.findMany({
            where: { userId },
            include: {
              goal: { select: { id: true, name: true } },
              vehicle: { select: { id: true, name: true } },
              destGoal: { select: { id: true, name: true } },
              destVehicle: { select: { id: true, name: true } },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          })
        : Promise.resolve([]),
      includeLongTerm
        ? Promise.resolve<number | null>(null)
        : prisma.pendingTransaction.count({ where: { userId } }),
      includeSavings
        ? Promise.resolve<number | null>(null)
        : prisma.pendingSavingsMovement.count({ where: { userId } }),
    ]);

  // Read cached quotes only (no external network requests) for instant reference in the confirm modal
  const symbolsToLookup = new Set<string>();
  for (const row of pendingTxs) {
    if (row.asset.priceMode === "AUTO_YAHOO") {
      const sym = getYahooSymbol(
        row.asset.ticker,
        row.asset.assetClass as AssetClassKey
      );
      if (sym) symbolsToLookup.add(sym);
    }
  }

  const quoteRows =
    symbolsToLookup.size > 0
      ? await prisma.quoteCache.findMany({
          where: { symbol: { in: Array.from(symbolsToLookup) } },
          select: { symbol: true, price: true, updatedAt: true },
        })
      : [];

  const quoteBySymbol = new Map(
    quoteRows.map((q) => [
      q.symbol,
      { price: Number(q.price), updatedAt: q.updatedAt.toISOString() },
    ])
  );

  const longTermItems: PendingTransactionDTO[] = pendingTxs.map((row) => {
    const assetClass = row.asset.assetClass as AssetClassKey;
    const yahooSymbol =
      row.asset.priceMode === "AUTO_YAHOO"
        ? getYahooSymbol(row.asset.ticker, assetClass)
        : null;
    const cachedQuote = yahooSymbol ? quoteBySymbol.get(yahooSymbol) : null;
    const liveQuotePrice =
      cachedQuote?.price ??
      (row.asset.manualPrice !== null ? Number(row.asset.manualPrice) : null);

    return {
      id: row.id,
      pillar: "LONG_TERM",
      assetId: row.assetId,
      type: row.type as TransactionTypeKey,
      quantity: Number(row.quantity),
      unitPrice: Number(row.unitPrice),
      totalAmount: Number(row.totalAmount),
      fixedIncomeRate:
        row.fixedIncomeRate !== null ? Number(row.fixedIncomeRate) : null,
      scheduledDate: row.scheduledDate
        ? row.scheduledDate.toISOString().slice(0, 10)
        : null,
      source: row.source as PendingLaunchSourceKey,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      asset: {
        id: row.asset.id,
        ticker: row.asset.ticker,
        assetClass,
        currency: row.asset.currency as CurrencyCode,
        sector: row.asset.sector,
        fixedIncomeIndex:
          (row.asset.fixedIncomeIndex as FixedIncomeIndexKey | null) ?? null,
        fixedIncomeRate:
          row.asset.fixedIncomeRate !== null
            ? Number(row.asset.fixedIncomeRate)
            : null,
      },
      liveQuotePrice,
      liveQuoteUpdatedAt: cachedQuote?.updatedAt ?? null,
    };
  });

  const savingsItems: PendingSavingsMovementDTO[] = pendingSavings.map(
    (row) => ({
      id: row.id,
      pillar: "SAVINGS",
      mode: row.mode as PendingSavingsModeKey,
      goalId: row.goalId,
      goalName: row.goal.name,
      vehicleId: row.vehicleId,
      vehicleName: row.vehicle.name,
      destGoalId: row.destGoalId,
      destGoalName: row.destGoal?.name ?? null,
      destVehicleId: row.destVehicleId,
      destVehicleName: row.destVehicle?.name ?? null,
      amount: Number(row.amount),
      scheduledDate: row.scheduledDate
        ? row.scheduledDate.toISOString().slice(0, 10)
        : null,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })
  );

  const resolvedLongTerm = longTermCount ?? longTermItems.length;
  const resolvedSavings = savingsCount ?? savingsItems.length;

  return {
    counts: {
      total: resolvedLongTerm + resolvedSavings,
      longTerm: resolvedLongTerm,
      savings: resolvedSavings,
    },
    longTermItems,
    savingsItems,
  };
}

export async function loadUserPendingLaunchesPageData(
  userId: string
): Promise<PendingLaunchesPageData> {
  const [list, assetRows, goalRows, vehicleRows, lastVehicleRows] =
    await Promise.all([
      loadUserPendingLaunchesList(userId),
      prisma.asset.findMany({
        where: { userId },
        orderBy: [{ ticker: "asc" }],
        select: {
          id: true,
          ticker: true,
          assetClass: true,
          currency: true,
          fixedIncomeIndex: true,
          fixedIncomeRate: true,
        },
      }),
      prisma.savingsGoal.findMany({
        where: { userId },
        orderBy: [
          { isClosed: "asc" },
          { sortOrder: "asc" },
          { isEmergencyReserve: "desc" },
          { name: "asc" },
        ],
        select: {
          id: true,
          name: true,
          isEmergencyReserve: true,
          isClosed: true,
        },
      }),
      prisma.savingsVehicle.findMany({
        where: { userId },
        orderBy: [{ isArchived: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          institution: true,
          isArchived: true,
        },
      }),
      prisma.savingsMovement.findMany({
        where: { userId },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        distinct: ["goalId"],
        select: { goalId: true, vehicleId: true },
      }),
    ]);

  const lastVehicleByGoal = new Map(
    lastVehicleRows.map((row) => [row.goalId, row.vehicleId])
  );

  const assets: PendingLaunchAssetOption[] = assetRows.map((a) => ({
    id: a.id,
    ticker: a.ticker,
    assetClass: a.assetClass as AssetClassKey,
    currency: a.currency as CurrencyCode,
    fixedIncomeIndex:
      (a.fixedIncomeIndex as FixedIncomeIndexKey | null) ?? null,
    fixedIncomeRate:
      a.fixedIncomeRate !== null ? Number(a.fixedIncomeRate) : null,
  }));

  const savingsGoals: PendingLaunchSavingsGoalOption[] = goalRows.map((g) => ({
    id: g.id,
    name: g.name,
    isEmergencyReserve: g.isEmergencyReserve,
    isClosed: g.isClosed,
    lastVehicleId: lastVehicleByGoal.get(g.id) ?? null,
  }));

  const savingsVehicles: PendingLaunchSavingsVehicleOption[] = vehicleRows.map(
    (v) => ({
      id: v.id,
      name: v.name,
      institution: v.institution,
      isArchived: v.isArchived,
    })
  );

  return {
    counts: list.counts,
    longTermItems: list.longTermItems,
    savingsItems: list.savingsItems,
    assets,
    savingsGoals,
    savingsVehicles,
  };
}

export async function loadCachedUserPendingLaunchesPageData(
  userId: string
): Promise<PendingLaunchesPageData> {
  return runCachedForUser({
    keyPrefix: "user-pending-page-v1",
    userId,
    tags: [userPendingLaunchesTag(userId)],
    revalidateSeconds: DEFAULT_USER_CACHE_TTL_SECONDS,
    loader: () => loadUserPendingLaunchesPageData(userId),
  });
}

export async function loadCachedUserPendingLaunchesList(
  userId: string,
  options?: { pillar?: "LONG_TERM" | "SAVINGS" }
): Promise<{
  counts: PendingLaunchesCounts;
  longTermItems: PendingTransactionDTO[];
  savingsItems: PendingSavingsMovementDTO[];
}> {
  const scope = options?.pillar ?? "ALL";
  return runCachedForUser({
    keyPrefix: `user-pending-list-v1-${scope}`,
    userId,
    tags: [userPendingLaunchesTag(userId)],
    revalidateSeconds: DEFAULT_USER_CACHE_TTL_SECONDS,
    loader: () => loadUserPendingLaunchesList(userId, options),
  });
}
