import { prisma } from "@/lib/prisma";
import {
  buildPensionMovementEntityLabel,
  ensureAuditBackfill,
  recordAuditEvent,
  toPensionMovementSnapshot,
} from "@/lib/audit-service";
import { scheduleBackgroundWork } from "@/lib/background-work";
import {
  type FundSyncTarget,
  getFundQuotasForPlans,
  refreshStaleFundQuotas,
} from "@/lib/cvm-funds-sync";
import {
  type PensionDailyPoint,
  type PensionDashboardData,
  type PensionHomeSummary,
  type PensionMovementInput,
  type PensionMovementTypeKey,
  type PensionPlanInput,
  type PensionPlanTypeKey,
  type PensionPriceModeKey,
  type PensionRecurrenceModeKey,
  type PensionSharesSourceKey,
  type PensionTaxRegimeKey,
  buildPensionHomeSummary,
  computeDueRecurringPeriods,
  computePensionDashboard,
  getTodayISOBRT,
  normalizeMovementDateISO,
} from "@/lib/domain/pension";
import { getFixedIncomeBenchmarks } from "@/lib/fixed-income-rates";
import {
  invalidateUserEvolutionCache,
  invalidateUserPensionCaches,
  runCachedForUser,
  userPensionTag,
} from "@/lib/server-cache";

export interface LoadedPension {
  data: PensionDashboardData;
  refreshedPeriodsCount: number;
  autoPostedCount: number;
}

interface PensionSnapshotWithHints extends LoadedPension {
  _staleHints?: {
    targets: FundSyncTarget[];
    todayISO: string;
    hasStaleQuotas: boolean;
  };
}

const inFlightPensionBgRefresh = new Set<string>();

const MONTH_SHORT_PT = [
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

function formatPeriodShortPtBR(periodKey: string): string {
  const [y, m] = periodKey.split("-");
  const idx = Math.max(0, Math.min(11, Number(m) - 1));
  return `${MONTH_SHORT_PT[idx]}/${y}`;
}

function mapPlanRow(row: {
  id: string;
  name: string;
  institution: string | null;
  planType: string;
  taxRegime: string;
  isCorporate: boolean;
  employerName: string | null;
  vestingPct: unknown;
  fundCnpj: string | null;
  fundSubClassId: string;
  fundName: string | null;
  priceMode: string;
  manualQuotaPrice: unknown;
  autoContributionEnabled: boolean;
  recurrenceMode: string;
  autoContributionDay: number | null;
  autoEmployeeAmountBRL: unknown;
  autoEmployerAmountBRL: unknown;
  autoContributionStartDate: Date | null;
  isArchived: boolean;
  notes: string | null;
}): PensionPlanInput {
  return {
    id: row.id,
    name: row.name,
    institution: row.institution,
    planType: row.planType as PensionPlanTypeKey,
    taxRegime: row.taxRegime as PensionTaxRegimeKey,
    isCorporate: row.isCorporate,
    employerName: row.employerName,
    vestingPct: row.vestingPct !== null ? Number(row.vestingPct) : null,
    fundCnpj: row.fundCnpj,
    fundSubClassId: row.fundSubClassId,
    fundName: row.fundName,
    priceMode: row.priceMode as PensionPriceModeKey,
    manualQuotaPrice:
      row.manualQuotaPrice !== null ? Number(row.manualQuotaPrice) : null,
    autoContributionEnabled: row.autoContributionEnabled,
    recurrenceMode: row.recurrenceMode as PensionRecurrenceModeKey,
    autoContributionDay: row.autoContributionDay,
    autoEmployeeAmountBRL:
      row.autoEmployeeAmountBRL !== null
        ? Number(row.autoEmployeeAmountBRL)
        : null,
    autoEmployerAmountBRL:
      row.autoEmployerAmountBRL !== null
        ? Number(row.autoEmployerAmountBRL)
        : null,
    autoContributionStartDate: row.autoContributionStartDate
      ? normalizeMovementDateISO(row.autoContributionStartDate)
      : null,
    isArchived: row.isArchived,
    notes: row.notes,
  };
}

function mapMovementRow(row: {
  id: string;
  planId: string;
  date: Date;
  taxDate: Date | null;
  type: string;
  amountBRL: unknown;
  employeeCostBRL: unknown;
  employerCostBRL: unknown;
  shares: unknown;
  quotaPrice: unknown;
  sharesSource: string;
  recurringPeriodKey: string | null;
  notes: string | null;
}): PensionMovementInput {
  return {
    id: row.id,
    planId: row.planId,
    date: normalizeMovementDateISO(row.date),
    taxDate: row.taxDate ? normalizeMovementDateISO(row.taxDate) : null,
    type: row.type as PensionMovementTypeKey,
    amountBRL: Number(row.amountBRL),
    employeeCostBRL:
      row.employeeCostBRL !== null ? Number(row.employeeCostBRL) : null,
    employerCostBRL:
      row.employerCostBRL !== null ? Number(row.employerCostBRL) : null,
    shares: row.shares !== null ? Number(row.shares) : null,
    quotaPrice: row.quotaPrice !== null ? Number(row.quotaPrice) : null,
    sharesSource: row.sharesSource as PensionSharesSourceKey,
    recurringPeriodKey: row.recurringPeriodKey,
    notes: row.notes,
  };
}

/**
 * Idempotently auto-posts due recurring contributions (EMPLOYEE_CONTRIBUTION and
 * optional EMPLOYER_CONTRIBUTION) for active plans configured with recurrenceMode = AUTO_POST.
 * Protected by the unique constraint @@unique([planId, type, recurringPeriodKey]) and audited.
 */
export async function ensureAutoPostedRecurringContributions(
  userId: string,
  todayISO: string = getTodayISOBRT()
): Promise<number> {
  const autoPlans = await prisma.pensionPlan.findMany({
    where: {
      userId,
      isArchived: false,
      autoContributionEnabled: true,
      recurrenceMode: "AUTO_POST",
      autoContributionDay: { not: null },
    },
  });

  if (autoPlans.length === 0) return 0;

  const planIds = autoPlans.map((p) => p.id);
  const existingRecurring = await prisma.pensionMovement.findMany({
    where: {
      userId,
      planId: { in: planIds },
      recurringPeriodKey: { not: null },
    },
  });

  const movsByPlan = new Map<string, PensionMovementInput[]>();
  for (const row of existingRecurring) {
    const mapped = mapMovementRow(row);
    const list = movsByPlan.get(row.planId) ?? [];
    list.push(mapped);
    movsByPlan.set(row.planId, list);
  }

  const dueToCreate = autoPlans.flatMap((planRow) => {
    const plan = mapPlanRow(planRow);
    return computeDueRecurringPeriods(
      plan,
      movsByPlan.get(plan.id) ?? [],
      todayISO
    );
  });

  if (dueToCreate.length === 0) return 0;

  await ensureAuditBackfill(userId);
  let createdCount = 0;

  for (const due of dueToCreate) {
    const periodLabel = formatPeriodShortPtBR(due.periodKey);
    const movementDate = new Date(`${due.dateISO}T12:00:00.000Z`);

    const itemsToInsert: Array<{
      type: "EMPLOYEE_CONTRIBUTION" | "EMPLOYER_CONTRIBUTION";
      amountBRL: number;
      notes: string;
    }> = [];

    if (due.missingEmployee && due.employeeAmountBRL > 0) {
      itemsToInsert.push({
        type: "EMPLOYEE_CONTRIBUTION",
        amountBRL: due.employeeAmountBRL,
        notes: `Aporte mensal automático (folha) — ${periodLabel}`,
      });
    }
    if (due.missingEmployer && due.employerAmountBRL > 0) {
      itemsToInsert.push({
        type: "EMPLOYER_CONTRIBUTION",
        amountBRL: due.employerAmountBRL,
        notes: `Contrapartida automática da empresa — ${periodLabel}`,
      });
    }

    for (const item of itemsToInsert) {
      try {
        await prisma.$transaction(async (tx) => {
          const created = await tx.pensionMovement.create({
            data: {
              userId,
              planId: due.planId,
              date: movementDate,
              taxDate: movementDate,
              type: item.type,
              amountBRL: item.amountBRL,
              shares: null,
              quotaPrice: null,
              sharesSource: "AUTO_CVM",
              recurringPeriodKey: due.periodKey,
              notes: item.notes,
            },
            include: {
              plan: { select: { id: true, name: true } },
            },
          });

          const snap = toPensionMovementSnapshot(created);
          await recordAuditEvent(tx, {
            userId,
            entityType: "PENSION_MOVEMENT",
            entityId: created.id,
            entityLabel: buildPensionMovementEntityLabel(snap),
            action: "CREATE",
            beforeState: null,
            afterState: snap,
          });
        });
        createdCount++;
      } catch (err: unknown) {
        // Ignore P2002 unique violations caused by concurrent requests
        if (
          typeof err === "object" &&
          err !== null &&
          "code" in err &&
          (err as { code?: string }).code === "P2002"
        ) {
          continue;
        }
        throw err;
      }
    }
  }

  if (createdCount > 0) {
    invalidateUserPensionCaches(userId);
  }

  return createdCount;
}

function buildSyncTargets(
  plans: readonly PensionPlanInput[],
  movements: readonly PensionMovementInput[]
): FundSyncTarget[] {
  const movsByPlan = new Map<string, PensionMovementInput[]>();
  for (const m of movements) {
    const arr = movsByPlan.get(m.planId) ?? [];
    arr.push(m);
    movsByPlan.set(m.planId, arr);
  }

  const targets: FundSyncTarget[] = [];
  for (const plan of plans) {
    if (plan.priceMode !== "AUTO_CVM" || !plan.fundCnpj) continue;
    const planMovs = movsByPlan.get(plan.id) ?? [];
    const dates = planMovs.map((m) => m.date).sort();
    const earliestDateISO = dates[0] ?? null;
    const movementMonths = Array.from(
      new Set(planMovs.map((m) => m.date.slice(0, 7)))
    );

    targets.push({
      cnpj: plan.fundCnpj,
      subClassId: plan.fundSubClassId,
      fundName: plan.fundName,
      priceMode: plan.priceMode,
      earliestDateISO,
      movementMonths,
    });
  }
  return targets;
}

async function postDueRecurringContributionsForLoadedData(params: {
  userId: string;
  plans: readonly PensionPlanInput[];
  movements: readonly PensionMovementInput[];
  todayISO: string;
}): Promise<{ createdCount: number; hadP2002Collision: boolean }> {
  const { userId, plans, movements, todayISO } = params;

  const autoPlans = plans.filter(
    (p) =>
      !p.isArchived &&
      p.autoContributionEnabled &&
      p.recurrenceMode === "AUTO_POST" &&
      p.autoContributionDay !== null
  );

  if (autoPlans.length === 0) {
    return { createdCount: 0, hadP2002Collision: false };
  }

  const movsByPlan = new Map<string, PensionMovementInput[]>();
  for (const m of movements) {
    if (!m.recurringPeriodKey) continue;
    const list = movsByPlan.get(m.planId) ?? [];
    list.push(m);
    movsByPlan.set(m.planId, list);
  }

  const dueToCreate = autoPlans.flatMap((plan) =>
    computeDueRecurringPeriods(plan, movsByPlan.get(plan.id) ?? [], todayISO)
  );

  if (dueToCreate.length === 0) {
    return { createdCount: 0, hadP2002Collision: false };
  }

  await ensureAuditBackfill(userId);
  let createdCount = 0;
  let hadP2002Collision = false;

  for (const due of dueToCreate) {
    const periodLabel = formatPeriodShortPtBR(due.periodKey);
    const movementDate = new Date(`${due.dateISO}T12:00:00.000Z`);

    const itemsToInsert: Array<{
      type: "EMPLOYEE_CONTRIBUTION" | "EMPLOYER_CONTRIBUTION";
      amountBRL: number;
      notes: string;
    }> = [];

    if (due.missingEmployee && due.employeeAmountBRL > 0) {
      itemsToInsert.push({
        type: "EMPLOYEE_CONTRIBUTION",
        amountBRL: due.employeeAmountBRL,
        notes: `Aporte mensal automático (folha) — ${periodLabel}`,
      });
    }
    if (due.missingEmployer && due.employerAmountBRL > 0) {
      itemsToInsert.push({
        type: "EMPLOYER_CONTRIBUTION",
        amountBRL: due.employerAmountBRL,
        notes: `Contrapartida automática da empresa — ${periodLabel}`,
      });
    }

    for (const item of itemsToInsert) {
      try {
        await prisma.$transaction(async (tx) => {
          const created = await tx.pensionMovement.create({
            data: {
              userId,
              planId: due.planId,
              date: movementDate,
              taxDate: movementDate,
              type: item.type,
              amountBRL: item.amountBRL,
              shares: null,
              quotaPrice: null,
              sharesSource: "AUTO_CVM",
              recurringPeriodKey: due.periodKey,
              notes: item.notes,
            },
            include: {
              plan: { select: { id: true, name: true } },
            },
          });

          const snap = toPensionMovementSnapshot(created);
          await recordAuditEvent(tx, {
            userId,
            entityType: "PENSION_MOVEMENT",
            entityId: created.id,
            entityLabel: buildPensionMovementEntityLabel(snap),
            action: "CREATE",
            beforeState: null,
            afterState: snap,
          });
        });
        createdCount++;
      } catch (err: unknown) {
        if (
          typeof err === "object" &&
          err !== null &&
          "code" in err &&
          (err as { code?: string }).code === "P2002"
        ) {
          hadP2002Collision = true;
          continue;
        }
        throw err;
      }
    }
  }

  return { createdCount, hadP2002Collision };
}

async function loadPensionInternal(
  userId: string,
  options: {
    forceRefresh?: boolean;
    cacheOnly?: boolean;
    deferBackgroundRefresh?: boolean;
    skipAutoPost?: boolean;
    todayISO?: string;
    onAutoPosted?: () => void;
  } = {}
): Promise<PensionSnapshotWithHints> {
  const {
    forceRefresh = false,
    cacheOnly = false,
    deferBackgroundRefresh = false,
    skipAutoPost = false,
    todayISO = getTodayISOBRT(),
    onAutoPosted,
  } = options;

  const [userRow, planRows, initialMovementRows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { pensionAnnualTaxableIncomeBRL: true },
    }),
    prisma.pensionPlan.findMany({
      where: { userId },
      orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
    }),
    prisma.pensionMovement.findMany({
      where: { userId },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const plans = planRows.map(mapPlanRow);
  let movements = initialMovementRows.map(mapMovementRow);
  let autoPostedCount = 0;

  if (!skipAutoPost) {
    const autoPostResult = await postDueRecurringContributionsForLoadedData({
      userId,
      plans,
      movements,
      todayISO,
    });
    autoPostedCount = autoPostResult.createdCount;
    if (autoPostedCount > 0) {
      onAutoPosted?.();
    }
    // Always re-query movements after inserts or concurrent P2002 collisions so
    // the cached snapshot never contains a pre-insert movement list.
    if (autoPostedCount > 0 || autoPostResult.hadP2002Collision) {
      const freshMovementRows = await prisma.pensionMovement.findMany({
        where: { userId },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      });
      movements = freshMovementRows.map(mapMovementRow);
    }
  }

  const targets = buildSyncTargets(plans, movements);

  const onBgComplete = () => invalidateUserPensionCaches(userId);

  const [quotaResult, benchmarks] = await Promise.all([
    getFundQuotasForPlans({
      targets,
      todayISO,
      forceRefresh,
      cacheOnly,
      deferBackgroundRefresh,
      onBackgroundRefreshComplete: onBgComplete,
    }),
    getFixedIncomeBenchmarks({
      forceRefresh: false,
      deferBackgroundRefresh,
      onBackgroundRefreshComplete: onBgComplete,
    }),
  ]);

  const annualTaxableIncomeBRL =
    userRow?.pensionAnnualTaxableIncomeBRL !== null &&
    userRow?.pensionAnnualTaxableIncomeBRL !== undefined
      ? Number(userRow.pensionAnnualTaxableIncomeBRL)
      : null;

  const data = computePensionDashboard({
    plans,
    movements,
    quotasByFundKey: quotaResult.quotasByFundKey,
    syncMetaByFundKey: quotaResult.syncMetaByFundKey,
    annualTaxableIncomeBRL,
    todayISO,
    ipcaAnnualPct: benchmarks.ipca,
    pendingBackfillMonthsCount: quotaResult.pendingBackfillMonthsCount,
  });

  return {
    data,
    refreshedPeriodsCount: quotaResult.refreshedPeriodsCount,
    autoPostedCount,
    ...(deferBackgroundRefresh
      ? {
          _staleHints: {
            targets,
            todayISO,
            hasStaleQuotas: quotaResult.hasStaleQuotas,
          },
        }
      : {}),
  };
}

function maybeSchedulePensionBgRefresh(
  userId: string,
  hints?: PensionSnapshotWithHints["_staleHints"]
) {
  if (!hints || !hints.hasStaleQuotas || inFlightPensionBgRefresh.has(userId)) {
    return;
  }
  inFlightPensionBgRefresh.add(userId);
  const scheduled = scheduleBackgroundWork(async () => {
    try {
      const count = await refreshStaleFundQuotas({
        targets: hints.targets,
        todayISO: hints.todayISO,
      });
      if (count > 0) {
        invalidateUserPensionCaches(userId);
      }
    } finally {
      inFlightPensionBgRefresh.delete(userId);
    }
  });
  if (!scheduled) {
    inFlightPensionBgRefresh.delete(userId);
  }
}

export async function loadUserPension(
  userId: string,
  options: { forceRefresh?: boolean } = {}
): Promise<LoadedPension> {
  let didAutoPost = false;
  const result = await loadPensionInternal(userId, {
    forceRefresh: options.forceRefresh,
    deferBackgroundRefresh: false,
    onAutoPosted: () => {
      didAutoPost = true;
    },
  });

  if (options.forceRefresh || didAutoPost) {
    invalidateUserPensionCaches(userId);
  }

  return {
    data: result.data,
    refreshedPeriodsCount: result.refreshedPeriodsCount,
    autoPostedCount: result.autoPostedCount,
  };
}

export async function loadCachedUserPension(
  userId: string
): Promise<LoadedPension> {
  const todayISO = getTodayISOBRT();
  let didAutoPostInThisMiss = false;

  const snapshot = await runCachedForUser({
    keyPrefix: `user-pension-v2-${todayISO}`,
    userId,
    tags: [userPensionTag(userId)],
    loader: () =>
      loadPensionInternal(userId, {
        forceRefresh: false,
        deferBackgroundRefresh: true,
        skipAutoPost: false,
        todayISO,
        onAutoPosted: () => {
          didAutoPostInThisMiss = true;
        },
      }),
  });

  if (didAutoPostInThisMiss) {
    scheduleBackgroundWork(async () => {
      invalidateUserEvolutionCache(userId);
    });
  }

  maybeSchedulePensionBgRefresh(userId, snapshot._staleHints);

  return {
    data: snapshot.data,
    refreshedPeriodsCount: snapshot.refreshedPeriodsCount,
    autoPostedCount: snapshot.autoPostedCount,
  };
}

export async function loadCachedUserPensionHomeSummary(
  userId: string
): Promise<PensionHomeSummary> {
  const loaded = await loadCachedUserPension(userId);
  return buildPensionHomeSummary(loaded.data);
}

/**
 * Lightweight evolution feed consumed by evolution-loader.ts so /evolucao can
 * seamlessly toggle Private Pension into the historical evolution and projection views.
 */
export async function loadUserPensionEvolutionSeries(
  userId: string,
  options: {
    forceRefresh?: boolean;
    deferBackgroundRefresh?: boolean;
  } = {}
): Promise<{
  dailySeries: PensionDailyPoint[];
  hasPensionData: boolean;
  staleTargets: FundSyncTarget[];
  hasStaleQuotas: boolean;
  todayISO: string;
}> {
  const todayISO = getTodayISOBRT();
  await ensureAutoPostedRecurringContributions(userId, todayISO);

  const [planRows, movementRows] = await Promise.all([
    prisma.pensionPlan.findMany({
      where: { userId },
      orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
    }),
    prisma.pensionMovement.findMany({
      where: { userId },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  if (planRows.length === 0 || movementRows.length === 0) {
    return {
      dailySeries: [],
      hasPensionData: false,
      staleTargets: [],
      hasStaleQuotas: false,
      todayISO,
    };
  }

  const plans = planRows.map(mapPlanRow);
  const movements = movementRows.map(mapMovementRow);
  const targets = buildSyncTargets(plans, movements);

  const quotaResult = await getFundQuotasForPlans({
    targets,
    todayISO,
    forceRefresh: options.forceRefresh ?? false,
    deferBackgroundRefresh: options.deferBackgroundRefresh ?? false,
    onBackgroundRefreshComplete: () => invalidateUserPensionCaches(userId),
  });

  const dashboard = computePensionDashboard({
    plans,
    movements,
    quotasByFundKey: quotaResult.quotasByFundKey,
    syncMetaByFundKey: quotaResult.syncMetaByFundKey,
    annualTaxableIncomeBRL: null,
    todayISO,
  });

  return {
    dailySeries: dashboard.dailySeries,
    hasPensionData: dashboard.dailySeries.length > 0,
    staleTargets: targets,
    hasStaleQuotas: quotaResult.hasStaleQuotas,
    todayISO,
  };
}
